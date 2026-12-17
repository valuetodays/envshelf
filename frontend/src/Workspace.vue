<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton } from 'naive-ui'
import { ChevronDown, ChevronRight, Copy, Eye, EyeOff, Folder as FolderIcon, Plus, RefreshCw, Trash2 } from '@lucide/vue'
import { exportCollection, ExportFailure, request, type ExportProblem } from './api'
import ImportDialog from './ImportDialog.vue'
import ExactText from './ExactText.vue'

interface Item { id: number; name: string; variableCount: number }
interface Folder extends Item { collectionCount: number }
interface Collection extends Item { folderId: number; revision: number }
interface Variable { id: number; key: string; remark: string }
interface Secret { id: number; value: string }
type Mode = 'folder' | 'collection' | 'renameFolder' | 'move' | 'duplicate' | 'deleteFolder'
  | 'deleteCollection' | 'add' | 'edit' | 'editValue' | 'bulk' | 'manual'

const emit = defineEmits<{ expired: [] }>()
const { t, te } = useI18n()
const importing = ref(false)
async function imported(unknown: boolean) {
  importing.value = false
  await load(activeFolder.value?.id, activeCollection.value?.id, !unknown)
  if (unknown) {
    message.value = t('ws.unknown')
  }
}
const folders = ref<Folder[]>([])
const collections = ref<Collection[]>([])
const rows = ref<Variable[]>([])
const activeFolder = ref<Folder>()
const activeCollection = ref<Collection>()
const filter = ref('')
const selected = ref<number[]>([])
const visible = computed(() => rows.value.filter(v => v.key.toLowerCase().includes(filter.value.toLowerCase())))
watch(filter, () => { selected.value = [] })
const shown = ref<Record<number, string>>({})
const heading = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const mode = ref<Mode>()
const name = ref('')
const parent = ref(0)
const remark = ref('')
const draft = ref('')
const row = ref<Variable>()
const pending = ref(false)
const error = ref('')
const exportProblems = ref<ExportProblem[]>([])
const message = ref('')
const destructive = computed(() => ['bulk', 'deleteCollection', 'deleteFolder'].includes(mode.value ?? ''))
let original = ''
let epoch = 0
let alive = true

function clear() {
  epoch++
  shown.value = {}
  draft.value = original = ''
  pending.value = false
  error.value = message.value = ''
  exportProblems.value = []
}
function close() {
  importing.value = false
  clear()
  mode.value = undefined
  dialog.value?.close()
}
onBeforeUnmount(() => {
  alive = false
  close()
  window.removeEventListener('pagehide', close)
})

async function run(task: (current: () => boolean) => Promise<void>) {
  const ticket = ++epoch
  const current = () => alive && ticket === epoch
  pending.value = true
  message.value = error.value = ''
  exportProblems.value = []
  try {
    await task(current)
  } catch (e) {
    const code = e instanceof Error ? 'errors.' + e.message : ''
    if (alive && code === 'errors.invalid_session') {
      close()
      emit('expired')
      return
    }
    if (current()) {
      error.value = t(te(code) ? code : 'errors.internal_error')
      if (e instanceof ExportFailure) {
        exportProblems.value = e.details
      }
    }
  } finally {
    if (current()) {
      pending.value = false
    }
  }
}

async function pages<T>(path: string, current: () => boolean) {
  const all: T[] = []
  while (current()) {
    const batch = await request<T[]>(path + '?limit=200&offset=' + all.length)
    all.push(...batch)
    if (batch.length < 200) {
      break
    }
  }
  return all
}

function load(folderId = 0, collectionId = 0, saved = false) {
  close()
  selected.value = []
  filter.value = ''
  rows.value = []
  activeCollection.value = activeFolder.value = undefined
  collections.value = []
  return run(async current => {
    const loadedFolders = await pages<Folder>('folders', current)
    const folder = loadedFolders.find(f => f.id === folderId)
    const list = folder ? await pages<Collection>('folders/' + folder.id + '/collections', current) : []
    const collection = list.find(c => c.id === collectionId)
    const variables = collection && current() ? await request<Variable[]>('collections/' + collection.id + '/variables') : []
    if (current()) {
      folders.value = loadedFolders
      activeFolder.value = folder
      collections.value = list
      activeCollection.value = collection
      rows.value = variables
      if (saved) {
        message.value = t('saved')
        await nextTick()
        if (current()) {
          heading.value?.focus()
        }
      }
    }
  })
}
onMounted(() => {
  window.addEventListener('pagehide', close)
  load()
})

async function open(action: Mode, v?: Variable, text = '') {
  clear()
  row.value = v
  mode.value = action
  parent.value = activeFolder.value?.id ?? 0
  name.value = action === 'renameFolder' ? activeFolder.value!.name : action === 'move' ? activeCollection.value!.name : v?.key ?? ''
  remark.value = v?.remark ?? ''
  draft.value = original = text
  const ticket = epoch
  await nextTick()
  if (alive && ticket === epoch) {
    dialog.value?.showModal()
    dialog.value?.querySelector<HTMLElement>('input, textarea, select, button')?.focus()
  }
}

function rejectLines(e: ClipboardEvent) {
  if (/[\r\n]/.test(e.clipboardData?.getData("text/plain") ?? "")) {
    e.preventDefault()
    error.value = t("ws.invalidPaste")
  }
}

function save() {
  if (pending.value) {
    return
  }
  run(async current => {
    let f = activeFolder.value?.id
    let c = activeCollection.value?.id
    const folder = 'folders/' + f
    const collection = 'collections/' + c
    const variable = 'variables/' + row.value?.id
    const title = { name: name.value }
    const target = { ...title, folderId: parent.value }
    const metadata = { key: name.value, remark: remark.value }
    switch (mode.value) {
      case 'folder':
        f = (await request<Folder>('folders', 'POST', title)).id
        c = undefined
        break
      case 'renameFolder':
        await request(folder, 'PATCH', title)
        break
      case 'deleteFolder':
        await request(folder, 'DELETE', { collectionCount: activeFolder.value!.collectionCount, variableCount: activeFolder.value!.variableCount })
        break
      case 'collection':
        c = (await request<Collection>(folder + '/collections', 'POST', title)).id
        break
      case 'duplicate':
        c = (await request<Collection>(collection + '/copy', 'POST', target)).id
        f = target.folderId
        break
      case 'move':
        await request(collection, 'PATCH', target)
        f = target.folderId
        break
      case 'deleteCollection':
        await request(collection, 'DELETE', { variableCount: activeCollection.value!.variableCount })
        break
      case 'add':
        await request(collection + '/variables', 'POST', { ...metadata, value: draft.value })
        break
      case 'edit':
        await request(variable, 'PATCH', metadata)
        break
      case 'editValue':
        if (draft.value === original) {
          close()
          return
        }
        await request(variable, 'PATCH', { value: draft.value })
        break
      case 'bulk':
        await request(collection + '/variables/bulk-delete', 'POST', { ids: selected.value })
        break
      default:
        return
    }
    if (current()) {
      await load(f, c, true)
    }
  })
}

async function copy(text: string, current: () => boolean) {
  try {
    await navigator.clipboard.writeText(text)
    if (current()) {
      message.value = t('ws.copied')
    }
  } catch {
    if (current()) {
      await open('manual', undefined, text)
    }
  }
}

function fetchValue(v: Variable, purpose: 'reveal' | 'copy' | 'edit') {
  run(async current => {
    const result = await request<Secret>('variables/' + v.id + '/reveal', 'POST', { purpose })
    if (!current()) {
      return
    }
    if (purpose === 'copy') {
      await copy(result.value, current)
    } else if (purpose === 'edit') {
      await open('editValue', v, result.value)
    } else {
      shown.value[v.id] = result.value
    }
  })
}

function hide(id: number) {
  epoch++
  pending.value = false
  delete shown.value[id]
}
function exportAll(action: 'download' | 'copy') {
  const id = activeCollection.value?.id
  if (id === undefined || pending.value) {
    return
  }
  run(async current => {
    const bytes = await exportCollection(id)
    if (!current()) {
      return
    }
    if (action === 'copy') {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      await copy(text, current)
      if (current()) {
        message.value = t('ws.exportCopied')
      }
      return
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'collection-' + id + '.env'
    document.body.appendChild(link)
    try {
      link.click()
      message.value = t('ws.exportDownloaded')
    } finally {
      link.remove()
      // Let the browser consume the URL before revoking it.
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
    }
  })
}
function revealAll() {
  run(async current => {
    const values = await request<Secret[]>('collections/' + activeCollection.value!.id + '/reveal', 'POST')
    if (current()) {
      shown.value = Object.fromEntries(values.map(v => [v.id, v.value]))
    }
  })
}
</script>

<template>
  <div class="workspace">
    <aside>
      <div class="row">
        <strong v-if="activeCollection">{{ t('ws.library') }}</strong>
        <strong v-else ref="heading" tabindex="-1">{{ t('ws.library') }}</strong>
        <button :aria-label="t('ws.refresh')" @click="load(activeFolder?.id, activeCollection?.id)"><RefreshCw /></button>
      </div>
      <button class="new" @click="open('folder')"><Plus />{{ t('ws.folder') }}</button>
      <p v-if="!pending && !folders.length">{{ t('ws.start') }}</p>
      <div v-for="f in folders" :key="f.id">
        <button class="branch" :aria-expanded="activeFolder?.id === f.id" @click="load(activeFolder?.id === f.id ? 0 : f.id)">
          <ChevronDown v-if="activeFolder?.id === f.id" /><ChevronRight v-else /><FolderIcon />{{ f.name }}
        </button>
        <div v-if="activeFolder?.id === f.id" class="children">
          <div class="actions">
            <button @click="open('renameFolder')">{{ t('rename') }}</button>
            <button class="danger" :aria-label="t('ws.deleteFolder')" @click="open('deleteFolder')"><Trash2 /></button>
          </div>
          <button v-for="c in collections" :key="c.id" class="branch" :aria-current="activeCollection?.id === c.id"
            @click="load(f.id, c.id)">{{ c.name }} <small>{{ c.variableCount }}</small></button>
          <p v-if="!collections.length">{{ t('ws.none') }}</p>
          <button class="new" @click="open('collection')"><Plus />{{ t('ws.collection') }}</button>
        </div>
      </div>
    </aside>
    <div class="content">
      <p v-if="pending && !mode" role="status">{{ t('loading') }}</p>
      <p v-if="error && !mode" role="alert">{{ error }}</p>
      <ul v-if="exportProblems.length && !mode" :aria-label="t('ws.exportDiagnostics')">
        <li v-for="(problem, index) in exportProblems" :key="index">
          <code v-if="problem.key">{{ problem.key }}: </code>{{ problem.code }}
        </li>
      </ul>
      <p v-if="message" class="notice" role="status">{{ message }}</p>
      <p v-if="!activeCollection && !pending">{{ t('ws.choose') }}</p>
      <template v-if="activeCollection">
        <small>{{ activeFolder?.name }} / {{ activeCollection.name }} · {{ t('ws.revision', { n: activeCollection.revision }) }}</small>
        <div class="row">
          <h2 ref="heading" tabindex="-1">{{ activeCollection.name }}</h2>
          <div class="actions">
            <ImportDialog v-if="importing" :key="activeCollection.id" :target="activeCollection"
              @close="importing = false" @refresh="imported" @expired="emit('expired')" />
            <button :disabled="pending" @click="clear(); importing = true">{{ t('ws.import') }}</button>
            <button @click="open('move')">{{ t('ws.move') }}</button>
            <button @click="open('duplicate')">{{ t('ws.duplicate') }}</button>
            <button class="danger" :aria-label="t('ws.deleteCollection')" @click="open('deleteCollection')"><Trash2 /></button>
          </div>
        </div>
        <p>{{ t('ws.warning') }}</p>
        <div class="row tools">
          <input v-model="filter" type="search" :aria-label="t('ws.search')" :placeholder="t('ws.search')" />
          <NButton type="primary" @click="open('add')"><Plus />{{ t('ws.add') }}</NButton>
        </div>
        <div class="actions">
          <button :disabled="pending" @click="exportAll('download')">{{ t('ws.download') }}</button>
          <button :disabled="pending" @click="exportAll('copy')">{{ t('ws.copyAll') }}</button>
          <button :disabled="!rows.length" @click="revealAll">{{ t('ws.revealAll') }}</button>
          <button @click="clear">{{ t('ws.hideAll') }}</button>
          <button class="danger" :disabled="!selected.length" @click="open('bulk')">{{ t('ws.bulk') }}</button>
          <small>{{ t('ws.selected', { n: selected.length }) }}</small>
        </div>
        <p v-if="!visible.length" class="tools">{{ t(rows.length ? 'ws.noMatch' : 'ws.empty') }}</p>
        <div v-else class="scroll">
          <table>
            <thead><tr>
              <th><input type="checkbox" :aria-label="t('ws.select')" :checked="selected.length === visible.length"
                :indeterminate="selected.length > 0 && selected.length < visible.length"
                @change="selected = selected.length === visible.length ? [] : visible.map(v => v.id)" /></th>
              <th>{{ t('ws.key') }}</th><th>{{ t('ws.value') }}</th><th>{{ t('ws.remark') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="v in visible" :key="v.id">
                <td><input v-model="selected" type="checkbox" :value="v.id" :aria-label="v.key" /></td>
                <td>
                  <code>{{ v.key }}</code>
                  <button class="clip" :aria-label="t('ws.copyKey')" @click="run(current => copy(v.key, current))"><Copy /></button>
                  <div><button @click="open('edit', v)">{{ t('ws.edit') }}</button></div>
                </td>
                <td>
                  <code>{{ shown[v.id] === undefined ? '••••••••' : shown[v.id] || t('ws.emptyValue') }}</code>
                  <div>
                    <button v-if="shown[v.id] === undefined" :aria-label="t('ws.reveal')" @click="fetchValue(v, 'reveal')"><Eye /></button>
                    <button v-else :aria-label="t('ws.hide')" @click="hide(v.id)"><EyeOff /></button>
                    <button class="clip" :aria-label="t('ws.copyValue')" @click="fetchValue(v, 'copy')"><Copy /></button>
                    <button @click="fetchValue(v, 'edit')">{{ t('ws.editValue') }}</button>
                  </div>
                </td>
                <td class="remark">{{ v.remark }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
    <dialog ref="dialog" aria-labelledby="workspace-title" @cancel.prevent="close">
      <form v-if="mode" autocomplete="off" @submit.prevent="save">
        <h2 id="workspace-title">{{ t('ws.' + mode) }}</h2>
        <template v-if="mode === 'manual'">
          <p>{{ t('ws.manualHint') }}</p>
          <textarea readonly :value="draft" :aria-label="t('ws.manual')" spellcheck="false" @focus="($event.target as HTMLTextAreaElement).select()" />
        </template>
        <template v-else-if="mode === 'bulk'">
          <p>{{ t('ws.confirmRows', { n: selected.length, name: activeCollection?.name }) }}</p>
          <p>{{ rows.filter(v => selected.includes(v.id)).map(v => v.key).join(', ') }}</p>
        </template>
        <p v-else-if="destructive">{{ t('ws.confirm', {
          name: mode === 'deleteFolder' ? activeFolder?.name : activeCollection?.name,
          collections: mode === 'deleteFolder' ? activeFolder?.collectionCount : 1,
          variables: mode === 'deleteFolder' ? activeFolder?.variableCount : activeCollection?.variableCount,
        }) }}</p>
        <template v-else-if="mode === 'edit' || mode === 'add' || mode === 'editValue'">
          <small>{{ t('ws.warning') }}</small>
          <label v-if="mode !== 'editValue'">{{ t('ws.key') }}
            <input v-model="name" required pattern="[A-Za-z_][A-Za-z0-9_]{0,127}" @paste="rejectLines" />
            <small>{{ t('ws.keyHint') }}</small>
          </label>
          <strong v-else>{{ row?.key }}</strong>
          <label v-if="mode !== 'edit'">{{ t('ws.value') }}<ExactText v-model="draft" /></label>
          <label v-if="mode !== 'editValue'">{{ t('ws.remark') }}<ExactText v-model="remark" /></label>
          <small>{{ t('ws.lines') }}</small>
        </template>
        <template v-else>
          <label v-if="mode === 'move' || mode === 'duplicate'">{{ t('ws.target') }}
            <select v-model="parent"><option v-for="f in folders" :key="f.id" :value="f.id">{{ f.name }}</option></select>
          </label>
          <label>{{ t('ws.title') }}<input v-model="name" required @paste="rejectLines" /></label>
          <small>{{ t('ws.nameHint') }}</small>
        </template>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions">
          <NButton attr-type="button" @click="close">{{ t('cancel') }}</NButton>
          <NButton v-if="mode !== 'manual'" attr-type="submit" :loading="pending" :type="destructive ? 'error' : 'primary'">
            {{ t(destructive ? 'remove' : 'ws.save') }}
          </NButton>
        </div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.workspace { flex: 1; min-height: 0; display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 0; font-size: 14px; }
aside { background: var(--panel); padding: 12px; border-right: 1px solid var(--border); min-width: 0; min-height: 0; overflow: auto; }
.content { padding: 16px; overflow: auto; min-height: 0; }
button:not(.n-button) { display: inline-flex; align-items: center; gap: 5px; border: none; border-radius: 6px; padding: 5px; background: transparent; color: var(--accent); font: inherit; cursor: pointer; text-align: left; }
button:not(.n-button):is(:hover, :focus-visible, [aria-current=true]) { background: var(--hover); }
button:not(.n-button):disabled { opacity: .45; cursor: default; }
button.danger:not(.n-button) { color: var(--danger); }
button.branch { width: 100%; overflow-wrap: anywhere; }
.branch svg { flex: none; }
.branch small { margin-left: auto; }
.children { padding-left: 16px; border-left: 1px solid var(--border); margin-left: 12px; }
.content, form, label { min-width: 0; }
.tools { margin: 12px 0 6px; }
.row input { flex: 1 1 160px; }
.scroll { overflow: auto; margin-top: 10px; }
table { width: 100%; min-width: 520px; border-collapse: collapse; text-align: left; table-layout: fixed; }
th, td { padding: 10px 6px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { background: var(--panel); }
th:first-child { width: 28px; }
th:nth-child(3) { width: 36%; }
code, .remark { white-space: pre-wrap; }
 :deep(textarea), select { box-sizing: border-box; width: 100%; font: inherit; padding: 10px; border: 1px solid var(--control-border); border-radius: 6px; }
textarea, :deep(textarea) { min-height: 90px; resize: vertical; }
@media (hover: hover) {
  tr:not(:hover):not(:focus-within) .clip { opacity: 0; }
}
@media (max-width: 800px) {
  .workspace { display: block; flex: none; }
  aside { max-height: 35vh; overflow: auto; border-right: 0; border-bottom: 1px solid var(--border); }
  .content { padding: 12px; overflow: visible; }
}
</style>
