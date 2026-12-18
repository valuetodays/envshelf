<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ExactText from './ExactText.vue'

const totalKinds = ['beforeCount', 'afterCount'] as const
const changeKinds = ['added', 'updated', 'deleted', 'unchanged', 'skipped', 'retained'] as const

interface Preview {
  collectionId: number
  revision: number
  previewToken: string
  hasChanges: boolean
  summary: Record<typeof changeKinds[number] | typeof totalKinds[number], number>
  items: { key: string; action: string }[]
}
interface Detail { line: number; code: string; key?: string; firstDefinedLine?: number }
const props = defineProps<{ target: { id: number; name: string; revision: number } }>()
const emit = defineEmits<{ close: []; expired: []; refresh: [unknown: boolean] }>()
const { t, te } = useI18n()
const dialog = ref<HTMLDialogElement>()
const mode = ref('merge_overwrite')
const content = ref('')
const plan = ref<Preview>()
const confirmed = ref(false)
const busy = ref('')
const error = ref('')
const details = ref<Detail[]>([])
let generation = 0
let controller: AbortController | undefined

function invalidate() {
  generation++
  controller?.abort()
  controller = undefined
  plan.value = undefined
  confirmed.value = false
  busy.value = error.value = ''
  details.value = []
}
watch([content, mode], invalidate, { flush: 'sync' })
function clear() {
  invalidate()
  content.value = ''
  dialog.value?.close()
}
function close() {
  const pending = busy.value === 'apply'
  clear()
  if (pending) {
    emit('refresh', true)
  } else {
    emit('close')
  }
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.querySelector('textarea')?.focus()
  window.addEventListener('pagehide', close)
})
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', close)
  clear()
})

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  content.value = ''
  invalidate()
  const ticket = generation
  if (!file || file.size > 8388608) {
    error.value = t('ws.fileError')
    return
  }
  busy.value = 'file'
  try {
    const bytes = await file.arrayBuffer()
    if (ticket === generation) {
      content.value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    }
  } catch {
    if (ticket === generation) {
      error.value = t('ws.fileError')
    }
  } finally {
    if (ticket === generation) {
      busy.value = ''
    }
  }
}

async function submit(apply: boolean) {
  if (busy.value || (apply && (!plan.value?.hasChanges || (mode.value === 'replace_all' && !confirmed.value)))) {
    return
  }
  const previewToken = apply ? plan.value?.previewToken : undefined
  invalidate()
  const ticket = generation
  const id = props.target.id
  if (![id, props.target.revision].every(Number.isSafeInteger)) {
    error.value = t('ws.unsafe')
    return
  }
  busy.value = apply ? 'apply' : 'preview'
  controller = new AbortController()
  try {
    const response = await fetch('/api/v1/collections/' + id + '/import/' + busy.value, {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: mode.value, content: content.value, previewToken }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(110000)]),
    })
    const data = await response.json()
    if (ticket !== generation) {
      return
    }
    if (response.status === 401) {
      clear()
      emit('expired')
    } else if (!response.ok) {
      if (apply && response.status >= 500 && response.status !== 503) {
        throw new Error()
      }
      const key = 'ws.' + data.code
      error.value = t(te(key) ? key : 'errors.internal_error')
      details.value = data.details ?? []
      if (data.truncated || data.incomplete) {
        error.value += ' ' + t('ws.partial')
      }
    } else if (data.collectionId !== id || !(apply ? [data.revisionBefore, data.revisionAfter] : [data.revision]).every(Number.isSafeInteger)) {
      if (apply) {
        throw new Error()
      }
      error.value = t('ws.unsafe')
    } else if (apply) {
      clear()
      emit('refresh', false)
    } else {
      plan.value = data
    }
  } catch {
    if (ticket === generation) {
      if (apply) {
        clear()
        emit('refresh', true)
      } else {
        error.value = t('errors.internal_error')
      }
    }
  } finally {
    if (ticket === generation) {
      busy.value = ''
    }
  }
}
</script>

<template>
  <dialog ref="dialog" class="import-dialog" aria-labelledby="import-title" aria-describedby="import-target" @cancel.prevent="close">
    <form @submit.prevent="submit(false)">
      <header class="import-header">
        <h2 id="import-title">{{ t('ws.import') }}</h2>
        <p id="import-target">{{ target.name }} · {{ t('ws.revision', { n: target.revision }) }}</p>
      </header>
      <div class="import-body">
        <div class="import-source">
          <label>{{ t('ws.mode') }}
            <select v-model="mode" :disabled="busy === 'apply'">
              <option v-for="m in ['merge_overwrite', 'merge_skip', 'replace_all']" :key="m" :value="m">{{ t('ws.' + m) }}</option>
            </select>
          </label>
          <label>{{ t('ws.file') }}<input type="file" :disabled="busy === 'apply'" @change="readFile" /></label>
          <fieldset :disabled="busy === 'apply'">
            <label>{{ t('ws.paste') }}<ExactText v-model="content" /></label>
            <small>{{ t('ws.lines') }}</small>
          </fieldset>
        </div>
        <div class="import-result">
          <h3>{{ t('ws.preview') }}</h3>
          <p v-if="busy" role="status">{{ t('loading') }}</p>
          <p v-if="error" role="alert">{{ error }}</p>
          <div v-if="details.length" class="result-scroll" tabindex="0" :aria-label="t('ws.importDiagnostics')" role="region">
            <table class="diagnostics">
              <thead><tr><th scope="col">{{ t('ws.lineHeading') }}</th><th scope="col">{{ t('ws.diagnostic') }}</th><th scope="col">{{ t('ws.key') }}</th></tr></thead>
              <tbody><tr v-for="(d,i) in details" :key="i">
                <td>{{ d.line }}</td>
                <td><code>{{ d.code }}</code><small v-if="d.firstDefinedLine">{{ t('ws.firstLine', { n: d.firstDefinedLine }) }}</small></td>
                <td><code>{{ d.key ?? '—' }}</code></td>
              </tr></tbody>
            </table>
          </div>
          <section v-if="plan" aria-live="polite" class="import-plan">
            <div class="plan-heading">
              <strong>{{ t('ws.revision', { n: plan.revision }) }}</strong>
              <small>{{ t('ws.' + mode) }}</small>
            </div>
            <dl class="counts totals">
              <div v-for="key in totalKinds" :key="key" :data-count="key">
                <dt>{{ t('ws.' + key) }}</dt><dd>{{ plan.summary[key] }}</dd>
              </div>
            </dl>
            <dl class="counts">
              <div v-for="key in changeKinds" :key="key" :data-count="key" :class="{ danger: key === 'deleted' && plan.summary[key] > 0 }">
                <dt>{{ t('ws.' + key) }}</dt><dd>{{ plan.summary[key] }}</dd>
              </div>
            </dl>
            <div class="result-scroll" tabindex="0" role="region" :aria-label="t('ws.previewChanges')"><table>
              <thead><tr><th scope="col">{{ t('ws.key') }}</th><th scope="col">{{ t('ws.action') }}</th></tr></thead>
              <tbody><tr v-for="item in plan.items" :key="item.key">
                <td><code>{{ item.key }}</code></td><td :class="{ danger: item.action === 'deleted' }">{{ t('ws.' + item.action) }}</td>
              </tr></tbody>
            </table></div>
            <p v-if="!plan.hasChanges">{{ t('ws.noChanges') }}</p>
            <label v-else-if="mode === 'replace_all'" class="confirm danger">
              <input v-model="confirmed" type="checkbox" />{{ t('ws.confirmReplace', { n: plan.summary.deleted }) }}
            </label>
          </section>
          <p v-else-if="!error && !busy">{{ t('ws.previewHint') }}</p>
        </div>
      </div>
      <footer class="import-footer">
        <button type="button" @click="close">{{ t('cancel') }}</button>
        <button type="submit" :disabled="!!busy">{{ t('ws.preview') }}</button>
        <button v-if="plan" class="apply" type="button" :disabled="!plan.hasChanges || (mode === 'replace_all' && !confirmed)" @click="submit(true)">{{ t('ws.apply') }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.import-dialog { width: min(940px, 94vw); max-height: 90dvh; padding: 0; overflow: hidden }
form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(90dvh - 2px); gap: 0 }
form, label, fieldset, section, .import-body, .import-source, .import-result { min-width: 0 }
.import-header, .import-footer { padding: 12px 16px; background: var(--surface) }
.import-header { border-bottom: 1px solid var(--border) }
.import-header p { font-size: 12px; margin-top: 4px; overflow-wrap: anywhere }
.import-footer { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; border-top: 1px solid var(--border) }
.import-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; padding: 16px; overflow: auto; min-height: 0 }
.import-source, .import-result { display: flex; flex-direction: column; gap: 10px }
.import-result { border-left: 1px solid var(--border); padding-left: 16px }
h3 { font-size: 15px; margin: 0; font-weight: 650 }
fieldset { margin: 0; border: 0; padding: 0 }
.import-source :deep(textarea) { font: 13px/1.45 ui-monospace, monospace; min-height: 200px; width: 100%; resize: vertical }
fieldset small { display: block; margin-top: 6px }
select, button { padding: 6px 10px; min-height: 32px; font: inherit; border-radius: 6px; border: 1px solid var(--control-border); background: var(--surface); color: var(--text) }
button:enabled { cursor: pointer; color: var(--accent) }
button:enabled:hover { background: var(--hover) }
button:disabled { opacity: .55 }
button.apply:enabled { background: var(--primary); color: var(--on-primary); border-color: var(--primary) }
.danger { color: var(--danger) }
.confirm { display: flex; align-items: flex-start; gap: 8px; padding: 8px; background: var(--danger-bg); border-radius: 6px }
.confirm input { flex: none; margin-top: 4px }
.import-plan { display: grid; gap: 8px }
.plan-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px }
.counts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0 }
.counts.totals { grid-template-columns: repeat(2, minmax(0, 1fr)) }
.counts div { border: 1px solid var(--border); background: var(--panel); padding: 6px 8px; border-radius: 6px }
.counts .danger { background: var(--danger-bg) }
dt { font-size: 12px; overflow-wrap: anywhere }
dd { margin: 0; font-size: 18px; line-height: 1.2; font-weight: 650; font-variant-numeric: tabular-nums }
.result-scroll { max-height: 26dvh; overflow: auto; min-width: 0; border: 1px solid var(--border); border-radius: 6px }
.result-scroll:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }
table { table-layout: fixed; width: 100%; text-align: left; border-collapse: collapse; font-size: 13px }
th, td { padding: 5px 8px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; vertical-align: top }
th { background: var(--panel); position: sticky; top: 0 }
td code { font: 12px/1.4 ui-monospace, monospace }
td small { display: block; margin-top: 3px }
th:last-child { width: 32% }
.diagnostics th:first-child { width: 15% }
.diagnostics th:last-child { width: 35% }
@media (max-width: 730px) {
  .import-body { grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 12px }
  .import-result { padding: 12px 0 0; border-left: 0; border-top: 1px solid var(--border) }
  .import-header, .import-footer { padding: 10px 12px }
  .import-source :deep(textarea) { min-height: 140px }
}
</style>
