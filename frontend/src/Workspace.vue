<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton } from 'naive-ui'
import { Copy, Download, Ellipsis, Eye, EyeOff, FileText, Layers, Maximize2, Pencil, Plus, RefreshCw, Trash2, Upload } from '@lucide/vue'
import { writeClipboard } from './clipboard'
import { exportCollection, ExportFailure, request, type ExportProblem } from './api'
import ImportDialog from './ImportDialog.vue'
import ExactText from './ExactText.vue'

interface Item { id: number; name: string; variableCount: number }
interface Folder extends Item { collectionCount: number }
interface Collection extends Item { folderId: number; revision: number }
interface Variable { id: number; key: string; remark: string }
interface Secret { id: number; value: string }
interface ComparisonRow { key: string; ids: number[]; missing: boolean; different: boolean }
type Mode = 'folder' | 'collection' | 'renameFolder' | 'move' | 'duplicate' | 'deleteFolder'
  | 'view' | 'deleteCollection' | 'add' | 'edit' | 'editValue' | 'bulk' | 'exportDownload' | 'exportCopy'

const props = defineProps<{ userId: number }>()
const selectionKey = 'envshelf.selection.' + props.userId
const emit = defineEmits<{ expired: [] }>()
const { t, te } = useI18n()
const importing = ref(false)
const menu = ref<'folder' | 'collection'>()
function toggleMenu(next: 'folder' | 'collection') {
  menu.value = menu.value === next ? undefined : next
}
function dismissMenu() {
  menu.value = undefined
}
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
const projectFilter = ref('')
const visibleFolders = computed(() => folders.value.filter(f => f.name.toLowerCase().includes(projectFilter.value.trim().toLowerCase())))
const sidebarWidth = ref(240)
function resize(width: number) {
  sidebarWidth.value = Math.round(Math.min(420, Math.max(180, Math.min(window.innerWidth - 360, width))))
}
function resizeKey(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    resize(sidebarWidth.value + (event.key === 'ArrowLeft' ? -16 : 16))
  }
}
function resizePointer(event: PointerEvent) {
  if (event.button !== 0) {
    return
  }
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  event.preventDefault()
}
function resizeMove(event: PointerEvent) {
  const target = event.currentTarget as HTMLElement
  if (target.hasPointerCapture(event.pointerId)) {
    resize(event.clientX - (target.parentElement?.getBoundingClientRect().left ?? 0))
  }
}
function remembered(): [number, number] {
  try {
    const ids = JSON.parse(sessionStorage.getItem(selectionKey) ?? '[]')
    if (Array.isArray(ids) && ids.length === 2 && ids.every(id => Number.isSafeInteger(id) && id >= 0)) {
      return [ids[0], ids[1]]
    }
  } catch {
    // Browser storage is optional.
  }
  return [0, 0]
}
function remember(folder: Folder | undefined, collection: Collection | undefined) {
  try {
    if (folder) {
      sessionStorage.setItem(selectionKey, JSON.stringify([folder.id, collection?.id ?? 0]))
    } else {
      sessionStorage.removeItem(selectionKey)
    }
  } catch {
    // Navigation remains available when storage is blocked.
  }
}
function sortEnvironments(items: Collection[]) {
  const order = ['dev', 'test', 'prod']
  const rank = (name: string) => {
    const index = order.indexOf(name.toLowerCase())
    return index === -1 ? order.length : index
  }
  return [...items].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'en') || a.id - b.id)
}
const comparing = ref(false)
const compareIds = ref<number[]>([])
const comparison = ref<ComparisonRow[]>()
const differencesOnly = ref(false)
const compareEnvironments = computed(() => compareIds.value.flatMap(id => collections.value.filter(c => c.id === id)))
const visibleComparison = computed(() => (comparison.value ?? []).filter(r =>
  r.key.toLowerCase().includes(filter.value.toLowerCase()) && (!differencesOnly.value || r.missing || r.different)))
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
const confirmingExport = computed(() => mode.value === 'exportDownload' || mode.value === 'exportCopy')
const destructive = computed(() => ['bulk', 'deleteCollection', 'deleteFolder'].includes(mode.value ?? ''))
let original = ''
let epoch = 0
let alive = true

function clear() {
  dismissMenu()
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

function selectEnvironment(target: Collection) {
  if (!pending.value && !comparing.value && activeCollection.value?.id === target.id) {
    // Preserve the masking/reset behavior of reselecting the current tab.
    close()
    selected.value = []
    filter.value = ''
    return
  }
  return load(target.folderId, target.id, false, 'project')
}

function selectProject(folderId: number) {
  if (activeFolder.value?.id === folderId && collections.value.length) {
    return selectEnvironment(collections.value[0])
  }
  return load(folderId, 'first')
}

function load(folderId = 0, collectionId: number | 'first' = 0, saved = false, scope: 'all' | 'project' = 'all'): Promise<void> {
  const reuseProject = scope === 'project' && activeFolder.value?.id === folderId
  close()
  comparing.value = false
  compareIds.value = []
  comparison.value = undefined
  differencesOnly.value = false
  selected.value = []
  filter.value = ''
  rows.value = []
  activeCollection.value = activeFolder.value = undefined
  collections.value = []
  return run(async current => {
    const loadedFolders = reuseProject ? folders.value : await pages<Folder>('folders', current)
    const folder = loadedFolders.find(f => f.id === folderId)
    // The collection list supplies revisions and counts. Never guess them
    // from a local write or fetch variables before verifying membership.
    let list: Collection[] = []
    let collection: Collection | undefined
    let variables: Variable[] = []
    try {
      if (folder) {
        list = sortEnvironments(await pages<Collection>('folders/' + folder.id + '/collections', current))
      }
      collection = list.find(c => c.folderId === folderId && (collectionId === 'first' || c.id === collectionId))
      if (reuseProject && current() && !collection) {
        return load(folderId, 0)
      }
      if (collection && current()) {
        variables = await request<Variable[]>('collections/' + collection.id + '/variables')
      }
    } catch (problem) {
      if ((reuseProject || collectionId === 'first') && current() && problem instanceof Error && problem.message === 'not_found') {
        // A concurrent removal can invalidate either read. Reconcile once,
        // without selecting a replacement or repeating the original mutation.
        return load(folderId, 0)
      }
      throw problem
    }
    if (current()) {
      if (reuseProject && folder) {
        folder.collectionCount = list.length
        folder.variableCount = list.reduce((total, item) => total + item.variableCount, 0)
      }
      folders.value = loadedFolders
      activeFolder.value = folder
      collections.value = list
      activeCollection.value = collection
      remember(folder, collection)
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
function startComparison() {
  const first = activeCollection.value?.id ?? collections.value[0]?.id
  const second = collections.value.find(c => c.id !== first)?.id
  if (first === undefined || second === undefined) {
    return
  }
  clear()
  activeCollection.value = undefined
  rows.value = []
  selected.value = []
  filter.value = ''
  comparing.value = true
  differencesOnly.value = false
  compareIds.value = [first, second]
  refreshComparison()
}

function changeComparison(index: number, event: Event) {
  const id = Number((event.target as HTMLSelectElement).value)
  if (!collections.value.some(c => c.id === id) || compareIds.value[1 - index] === id) {
    return
  }
  compareIds.value = compareIds.value.map((value, i) => i === index ? id : value)
  refreshComparison()
}

function refreshComparison() {
  clear()
  comparison.value = undefined
  const folder = activeFolder.value
  const ids = compareEnvironments.value.map(c => c.id)
  if (!folder || ids.length !== 2) {
    return
  }
  run(async current => {
    const result = await request<ComparisonRow[]>('folders/' + folder.id + '/compare', 'POST', { ids })
    if (current()) {
      if (result.some(r => r.ids.length !== ids.length || r.ids.some(id => !Number.isSafeInteger(id) || id < 0))) {
        throw new Error('internal_error')
      }
      comparison.value = result
    }
  })
}

onMounted(() => {
  window.addEventListener('pagehide', close)
  load(...remembered())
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
  if (mode.value === 'view') {
    close()
    return
  }
  if (pending.value) {
    return
  }
  if (mode.value === 'exportDownload' || mode.value === 'exportCopy') {
    const action = mode.value === 'exportDownload' ? 'download' : 'copy'
    close()
    exportAll(action)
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
    const variableWrite = ['add', 'edit', 'editValue', 'bulk'].includes(mode.value ?? '')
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
      await load(f, c, true, variableWrite ? 'project' : 'all')
    }
  })
}

async function copy(text: string, current: () => boolean, success = 'ws.copied') {
  if (!current()) {
    return
  }
  try {
    await writeClipboard(text)
    if (current()) {
      message.value = t(success)
    }
  } catch {
    if (current()) {
      error.value = t('ws.copyFailed')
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
      await copy(text, current, 'ws.exportCopied')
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
  <div class="workspace" :style="{ '--sidebar-width': sidebarWidth + 'px' }" @keydown.esc="dismissMenu">
    <aside>
      <div class="row project-heading">
        <strong v-if="activeCollection">{{ t('ws.library') }}</strong>
        <strong v-else ref="heading" tabindex="-1">{{ t('ws.library') }}</strong>
        <div class="project-heading-actions">
          <button type="button" class="icon-action" :aria-label="t('ws.folder')" :title="t('ws.folder')" @click="open('folder')"><Plus aria-hidden="true" /></button>
          <button type="button" class="icon-action" :aria-label="t('ws.refresh')" :title="t('ws.refresh')" @click="load(activeFolder?.id, activeCollection?.id)"><RefreshCw aria-hidden="true" /></button>
        </div>
      </div>
      <input v-if="folders.length" v-model="projectFilter" class="project-search" type="search" :placeholder="t('ws.searchProjects')" :aria-label="t('ws.searchProjects')" />
      <p v-if="!pending && !folders.length">{{ t('ws.start') }}</p>
      <p v-else-if="!visibleFolders.length && !pending">{{ t('ws.noProjects') }}</p>
      <div v-for="f in visibleFolders" :key="f.id">
        <div class="tree-row" :class="{ selected: activeFolder?.id === f.id }">
          <button class="branch" :aria-current="activeFolder?.id === f.id" @click="selectProject(f.id)">
            <Layers class="project-icon" aria-hidden="true" /><span :title="f.name">{{ f.name }}</span>
          </button>
          <button v-if="activeFolder?.id === f.id" class="icon-action" :aria-label="t('ws.folderActions')"
            :aria-expanded="menu === 'folder'" :title="t('ws.folderActions')" @click="toggleMenu('folder')"><Ellipsis /></button>
        </div>
        <div v-if="activeFolder?.id === f.id && menu === 'folder'" class="context-actions">
          <button @click="open('renameFolder')"><Pencil />{{ t('rename') }}</button>
          <button class="danger" @click="open('deleteFolder')"><Trash2 />{{ t('ws.deleteFolder') }}</button>
        </div>
      </div>
    </aside>
    <div class="sidebar-resizer" role="separator" tabindex="0" aria-orientation="vertical"
      :aria-label="t('ws.resizeProjects')" :aria-valuemin="180" :aria-valuemax="420" :aria-valuenow="sidebarWidth"
      @keydown="resizeKey" @pointerdown="resizePointer" @pointermove="resizeMove"></div>
    <div class="content">
      <div v-if="(pending || error) && !mode || message" class="feedback">
        <p v-if="pending && !mode" role="status">{{ t('loading') }}</p>
        <p v-else-if="message" class="notice" role="status">{{ message }}</p>
        <p v-else-if="error && !mode" role="alert">{{ error }}</p>
      </div>
      <div v-if="exportProblems.length && !mode" class="export-diagnostics" role="region" :aria-label="t('ws.exportDiagnostics')">
        <h3>{{ t('ws.exportDiagnostics') }}</h3>
        <ul tabindex="0">
          <li v-for="(problem, index) in exportProblems" :key="index">
            <code v-if="problem.key">{{ problem.key }}: </code><span>{{ problem.code }}</span>
          </li>
        </ul>
      </div>
      <section v-if="activeFolder" class="project-header">
        <h2>{{ activeFolder.name }}</h2>
        <nav class="environment-nav" :aria-label="t('ws.environments')">
          <button v-for="c in collections" :key="c.id" class="environment-tab"
            :aria-current="activeCollection?.id === c.id"
            @click="selectEnvironment(c)"><FileText /><span :title="c.name">{{ c.name }}</span><small>{{ c.variableCount }}</small></button>
          <button class="new" @click="open('collection')"><Plus />{{ t('ws.collection') }}</button>
          <button v-if="collections.length > 1" class="compare-entry" :title="t('ws.compareHint')" :aria-current="comparing" @click="startComparison">{{ t('ws.compare') }}</button>
        </nav>
        <p v-if="!collections.length">{{ t('ws.none') }}</p>
      </section>
      <section v-if="comparing" class="comparison">
        <div class="comparison-options">
          <select v-for="(id, index) in compareIds" :key="index" :value="id"
            :aria-label="t(index === 0 ? 'ws.compareLeft' : 'ws.compareRight')" @change="changeComparison(index, $event)">
            <option v-for="c in collections" :key="c.id" :value="c.id" :disabled="compareIds[1 - index] === c.id">{{ c.name }}</option>
          </select>
          <button :aria-label="t('ws.refreshComparison')" :title="t('ws.refreshComparison')" @click="refreshComparison"><RefreshCw /></button>
        </div>
        <div class="row tools">
          <input v-model="filter" type="search" :aria-label="t('ws.search')" :placeholder="t('ws.search')" />
          <label class="compare-toggle"><input v-model="differencesOnly" type="checkbox" />{{ t('ws.differencesOnly') }}</label>
          <button @click="clear">{{ t('ws.hideAll') }}</button>
        </div>
        <p v-if="comparison && !visibleComparison.length">{{ t('ws.noMatch') }}</p>
        <div v-if="visibleComparison.length" class="scroll comparison-scroll">
          <table class="data-table compare-table" :style="{ minWidth: (320 + compareEnvironments.length * 160) + 'px' }">
            <thead><tr><th scope="col">{{ t('ws.key') }}</th><th scope="col" v-for="c in compareEnvironments" :key="c.id">{{ c.name }}</th><th scope="col">{{ t('ws.difference') }}</th></tr></thead>
            <tbody>
              <tr v-for="r in visibleComparison" :key="r.key">
                <td><code>{{ r.key }}</code></td>
                <td v-for="(id, index) in r.ids" :key="index">
                  <span v-if="!id" class="missing-value">{{ t('ws.missing') }}</span>
                  <div v-else class="variable-cell">
                    <code>{{ shown[id] === undefined ? '••••••••' : shown[id] || t('ws.emptyValue') }}</code>
                    <div class="cell-actions">
                      <button class="icon-action" :aria-label="t(shown[id] === undefined ? 'ws.revealIn' : 'ws.hideIn', { key: r.key, environment: compareEnvironments[index]?.name })"
                        :title="t(shown[id] === undefined ? 'ws.reveal' : 'ws.hide')"
                        @click="shown[id] === undefined ? fetchValue({ id, key: r.key, remark: '' }, 'reveal') : hide(id)">
                        <Eye v-if="shown[id] === undefined" /><EyeOff v-else />
                      </button>
                      <button class="icon-action" :aria-label="t('ws.copyIn', { key: r.key, environment: compareEnvironments[index]?.name })"
                        :title="t('ws.copyIn', { key: r.key, environment: compareEnvironments[index]?.name })"
                        @click="fetchValue({ id, key: r.key, remark: '' }, 'copy')"><Copy /></button>
                      <button class="icon-action" :aria-label="t('ws.viewIn', { key: r.key, environment: compareEnvironments[index]?.name })" :title="t('ws.viewValue')"
                        :disabled="shown[id] === undefined" @click="open('view', { id, key: r.key, remark: '' }, shown[id])"><Maximize2 /></button>
                    </div>
                  </div>
                </td>
                <td :class="{ 'different-value': r.missing || r.different }">
                  {{ t(r.missing && r.different ? 'ws.missingAndDifferent' : r.missing ? 'ws.missing' : r.different ? 'ws.different' : 'ws.same') }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p v-else-if="!activeCollection && !pending && folders.length && (!activeFolder || collections.length)">{{ t(activeFolder ? 'ws.chooseEnvironment' : 'ws.choose') }}</p>
      <template v-if="activeCollection">
        <small>{{ activeFolder?.name }} / {{ activeCollection.name }} · {{ t('ws.revision', { n: activeCollection.revision }) }}</small>
        <div class="row">
          <h2 ref="heading" tabindex="-1">{{ activeCollection.name }}</h2>
          <div class="actions">
            <ImportDialog v-if="importing" :key="activeCollection.id" :target="activeCollection"
              @close="importing = false" @refresh="imported" @expired="emit('expired')" />
            <button class="transfer-action" :disabled="pending" @click="clear(); importing = true"><Upload />{{ t('ws.import') }}</button>
            <button class="icon-action" :aria-label="t('ws.collectionActions')" :title="t('ws.collectionActions')"
              :aria-expanded="menu === 'collection'" @click="toggleMenu('collection')"><Ellipsis /></button>
          </div>
        </div>
        <div v-if="menu === 'collection'" class="context-actions collection-actions">
          <button @click="open('move')"><Pencil />{{ t('ws.move') }}</button>
          <button @click="open('duplicate')"><Copy />{{ t('ws.duplicate') }}</button>
          <button class="danger" @click="open('deleteCollection')"><Trash2 />{{ t('ws.deleteCollection') }}</button>
        </div>
        <p>{{ t('ws.warning') }}</p>
        <div class="row tools">
          <input v-model="filter" type="search" :aria-label="t('ws.search')" :placeholder="t('ws.search')" />
          <NButton type="primary" @click="open('add')"><Plus />{{ t('ws.add') }}</NButton>
        </div>
        <div class="actions">
          <div class="transfer-actions" role="group" :aria-label="t('ws.exportActions')">
            <button class="transfer-action" :disabled="pending" @click="open('exportDownload')"><Download />{{ t('ws.download') }}</button>
            <button class="transfer-action" :disabled="pending" @click="open('exportCopy')"><Copy />{{ t('ws.copyAll') }}</button>
          </div>
          <button :disabled="!rows.length" @click="revealAll">{{ t('ws.revealAll') }}</button>
          <button @click="clear">{{ t('ws.hideAll') }}</button>
          <button class="danger" :disabled="!selected.length" @click="open('bulk')">{{ t('ws.bulk') }}</button>
          <small>{{ t('ws.selected', { n: selected.length }) }}</small>
        </div>
        <p v-if="!visible.length" class="tools">{{ t(rows.length ? 'ws.noMatch' : 'ws.empty') }}</p>
        <div v-else class="scroll">
          <table class="data-table">
            <thead><tr>
              <th scope="col"><input type="checkbox" :aria-label="t('ws.select')" :checked="selected.length === visible.length"
                :indeterminate="selected.length > 0 && selected.length < visible.length"
                @change="selected = selected.length === visible.length ? [] : visible.map(v => v.id)" /></th>
              <th scope="col">{{ t('ws.key') }}</th><th scope="col">{{ t('ws.value') }}</th><th scope="col">{{ t('ws.remark') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="v in visible" :key="v.id">
                <td><input v-model="selected" type="checkbox" :value="v.id" :aria-label="v.key" /></td>
                <td>
                  <div class="variable-cell">
                    <code :title="v.key">{{ v.key }}</code>
                    <div class="cell-actions">
                      <button class="icon-action" :aria-label="t('ws.copyKey')" :title="t('ws.copyKey')" @click="run(current => copy(v.key, current))"><Copy /></button>
                      <button class="icon-action" :aria-label="t('ws.edit')" :title="t('ws.edit')" @click="open('edit', v)"><Pencil /></button>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="variable-cell">
                    <code>{{ shown[v.id] === undefined ? '••••••••' : shown[v.id] || t('ws.emptyValue') }}</code>
                    <div class="cell-actions">
                      <button class="icon-action" :aria-label="t(shown[v.id] === undefined ? 'ws.reveal' : 'ws.hide')"
                        :title="t(shown[v.id] === undefined ? 'ws.reveal' : 'ws.hide')"
                        @click="shown[v.id] === undefined ? fetchValue(v, 'reveal') : hide(v.id)">
                        <Eye v-if="shown[v.id] === undefined" /><EyeOff v-else />
                      </button>
                      <button class="icon-action" :aria-label="t('ws.copyValue')" :title="t('ws.copyValue')" @click="fetchValue(v, 'copy')"><Copy /></button>
                      <button class="icon-action" :aria-label="t('ws.editValue')" :title="t('ws.editValue')" @click="fetchValue(v, 'edit')"><Pencil /></button>
                      <button class="icon-action" :aria-label="t('ws.viewValue')" :title="t('ws.viewValue')" :disabled="shown[v.id] === undefined" @click="open('view', v, shown[v.id])"><Maximize2 /></button>
                    </div>
                  </div>
                </td>
                <td><div class="remark" :title="v.remark">{{ v.remark }}</div></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
    <dialog ref="dialog" aria-labelledby="workspace-title" @cancel.prevent="close">
      <form v-if="mode" autocomplete="off" @submit.prevent="save">
        <h2 id="workspace-title">{{ t('ws.' + mode) }}</h2>
        <template v-if="mode === 'view'">
          <strong>{{ row?.key }}</strong>
          <pre class="full-value" tabindex="0">{{ draft || t('ws.emptyValue') }}</pre>
        </template>
        <p v-else-if="confirmingExport">{{ t(mode === 'exportDownload' ? 'ws.confirmDownload' : 'ws.confirmCopy', { project: activeFolder?.name, environment: activeCollection?.name }) }}</p>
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
          <NButton v-if="mode !== 'view'" attr-type="button" @click="close">{{ t('cancel') }}</NButton>
          <NButton attr-type="submit" :loading="pending" :type="destructive ? 'error' : 'primary'">
            {{ t(destructive ? 'remove' : mode === 'view' ? 'ws.closeView' : mode === 'exportCopy' ? 'ws.copyAll' : mode === 'exportDownload' ? 'ws.downloadConfirm' : 'ws.save') }}
          </NButton>
        </div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.workspace { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--sidebar-width, 240px) 6px minmax(0, 1fr); gap: 0; font-size: 14px; }
aside { background: var(--panel); padding: 12px; border-right: 1px solid var(--border); min-width: 0; min-height: 0; overflow: auto; }
.content { padding: 16px; overflow: auto; min-height: 0; }
button:not(.n-button) { display: inline-flex; align-items: center; gap: 5px; border: none; border-radius: 6px; padding: 5px; background: transparent; color: var(--accent); font: inherit; cursor: pointer; text-align: left; }
button:not(.n-button):is(:hover, :focus-visible, [aria-current=true]) { background: var(--hover); }
button:not(.n-button):disabled { opacity: .45; cursor: default; }
button.danger:not(.n-button) { color: var(--danger); }
button.branch { width: 100%; min-width: 0; height: 30px; }
.branch svg { flex: none; }
.branch svg.project-icon { width: 14px; height: 14px; }
.project-heading { flex-wrap: nowrap; margin-bottom: 4px; }
.project-heading-actions { display: flex; flex: none; align-items: center; gap: 4px; }
.branch span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.branch small { margin-left: auto; flex: none; }
.sidebar-resizer { cursor: col-resize; touch-action: none; background: var(--panel); border-right: 1px solid var(--border); }
.sidebar-resizer:is(:hover, :focus-visible) { background: var(--hover); outline: 2px solid var(--focus); outline-offset: -2px; }
.project-search { width: 100%; margin-bottom: 6px; }
.tree-row.selected { background: var(--hover); border-radius: 6px; }
.tree-row { display: flex; align-items: center; min-width: 0; }
.tree-row .branch { flex: 1; }
.project-header { border-bottom: 1px solid var(--border); margin-bottom: 12px; padding-bottom: 8px; }
.environment-nav { gap: 4px; }
.compare-entry { margin-left: auto; }
.comparison-options select { max-width: 240px; width: auto; min-width: 112px; }
.compare-toggle, .tools > button { flex: none; white-space: nowrap; }
.environment-nav button[aria-current=false] { font-weight: 400; }
.environment-nav button { min-height: 32px; box-shadow: none; }
.environment-tab { max-width: 230px; }
.environment-tab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comparison-options { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-block: 12px; }
.comparison-options label, .compare-toggle { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; }
.compare-table th:nth-child(n) { width: auto; }
.compare-table th:first-child { width: 180px; }
.compare-table th:last-child { width: 140px; }
.compare-table td:first-child code { display: block; overflow-wrap: anywhere; }
.compare-table td { overflow-wrap: anywhere; }
.different-value { color: var(--warning); font-weight: 600; }
.missing-value { color: var(--muted); font-style: italic; }
.context-actions { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); }
.collection-actions { justify-content: flex-end; margin-block: 4px; }
.feedback { position: fixed; z-index: 3; bottom: 42px; right: 16px; max-width: min(460px, calc(100vw - 32px)); pointer-events: none; background: var(--surface); border-radius: 6px; box-shadow: var(--shadow); }
.feedback p { margin: 0; padding: 3px 6px; line-height: 20px; }
.transfer-actions { display: flex; flex-wrap: wrap; gap: 4px; }
button.transfer-action:not(.n-button) { min-height: 30px; padding: 4px 8px; border: 1px solid var(--border); background: var(--surface); }
button.transfer-action:not(.n-button):enabled:is(:hover, :focus-visible) { background: var(--hover); }
.export-diagnostics { margin-block: 4px 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel); padding: 8px 10px; }
.export-diagnostics h3 { margin: 0 0 6px; font-size: 14px; font-weight: 650; }
.export-diagnostics ul { list-style: none; padding: 0; margin: 0; max-height: 180px; overflow: auto; }
.export-diagnostics ul:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.export-diagnostics li { padding: 4px 0; overflow-wrap: anywhere; }
.export-diagnostics li + li { border-top: 1px solid var(--border); }
.export-diagnostics li span { color: var(--danger); font-family: ui-monospace, monospace; }
button.icon-action:not(.n-button) { width: 28px; height: 28px; padding: 0; flex: 0 0 28px; justify-content: center; }
.content, form, label { min-width: 0; }
.tools { margin: 12px 0 6px; }
.row input { flex: 1 1 160px; }
.scroll { overflow: auto; margin-top: 10px; max-height: max(180px, calc(100dvh - 280px)); }
.full-value { margin: 0; padding: 8px; max-height: 55vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--panel); }
table { min-width: 620px; table-layout: fixed; --table-cell-padding: 3px 6px; }
th, td { height: 36px; }
th { position: sticky; top: 0; z-index: 1; }
th:first-child { width: 32px; }
th:nth-child(2) { width: 32%; }
th:nth-child(3) { width: 40%; }
.variable-cell { height: 28px; min-width: 0; display: flex; align-items: center; gap: 4px; }
.variable-cell code, .remark { min-width: 0; overflow: hidden; white-space: pre; text-overflow: ellipsis; }
.variable-cell code { flex: 1 1 0; display: block; font: 13px/20px ui-monospace, monospace; }
.cell-actions { display: flex; flex: none; gap: 2px; }
.remark { line-height: 20px; }
td:first-child input, th:first-child input { display: block; margin: 0 auto; }
tbody tr:focus-within, tbody tr:hover { background: var(--panel); }
 :deep(textarea), select { box-sizing: border-box; width: 100%; font: inherit; padding: 10px; border: 1px solid var(--control-border); border-radius: 6px; }
textarea, :deep(textarea) { min-height: 90px; resize: vertical; }
@media (max-width: 800px) {
  .workspace { display: block; flex: none; }
  .sidebar-resizer { display: none; }
  .scroll { max-height: 60vh; }
  .feedback { bottom: 68px; }
  aside { max-height: 35vh; overflow: auto; border-right: 0; border-bottom: 1px solid var(--border); }
  .content { padding: 12px; overflow: visible; }
}
</style>
