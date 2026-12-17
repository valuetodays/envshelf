<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ExactText from './ExactText.vue'

interface Preview {
  collectionId: number
  revision: number
  previewToken: string
  hasChanges: boolean
  summary: Record<string, number>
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
  <dialog ref="dialog" aria-labelledby="import-title" @cancel.prevent="close">
    <form @submit.prevent="submit(false)">
      <h2 id="import-title">{{ t('ws.import') }} · {{ target.name }}</h2>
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
      <button type="submit" :disabled="!!busy">{{ t('ws.preview') }}</button>
      <p v-if="error" role="alert">{{ error }}</p>
      <ol v-if="details.length">
        <li v-for="(d,i) in details" :key="i">{{ t('ws.line', { n: d.line }) }} {{ d.code }} {{ d.key }}
          <span v-if="d.firstDefinedLine">{{ t('ws.firstLine', { n: d.firstDefinedLine }) }}</span>
        </li>
      </ol>
      <section v-if="plan" aria-live="polite">
        <strong>{{ t('ws.revision', { n: plan.revision }) }}</strong>
        <div class="counts"><span v-for="(n,key) in plan.summary" :key="key">{{ t('ws.' + key) }} {{ n }}</span></div>
        <div class="changes"><table>
          <thead><tr><th>{{ t('ws.key') }}</th><th>{{ t('ws.action') }}</th></tr></thead>
          <tbody><tr v-for="item in plan.items" :key="item.key"><td>{{ item.key }}</td><td>{{ t('ws.' + item.action) }}</td></tr></tbody>
        </table></div>
        <p v-if="!plan.hasChanges">{{ t('ws.noChanges') }}</p>
        <label v-else-if="mode === 'replace_all'" class="danger">
          <input v-model="confirmed" type="checkbox" />{{ t('ws.confirmReplace', { n: plan.summary.deleted }) }}
        </label>
        <button type="button" :disabled="!plan.hasChanges || (mode === 'replace_all' && !confirmed)" @click="submit(true)">{{ t('ws.apply') }}</button>
      </section>
      <button type="button" @click="close">{{ t('cancel') }}</button>
    </form>
  </dialog>
</template>

<style scoped>
form, label, fieldset, section { min-width: 0 }
fieldset { margin: 0; border: 0; padding: 0 }
h2 { overflow-wrap: anywhere }
select, button { padding: .6rem; font: inherit; border-radius: 6px; border: 1px solid var(--control-border); background: var(--surface) }
button:enabled { color: var(--accent); cursor: pointer }
section button:enabled { background: var(--primary); color: var(--on-primary) }
.danger { display: flex; align-items: center; margin-bottom: 1rem; color: var(--danger) }
table { table-layout: fixed; width: 100%; text-align: left; border-collapse: collapse }
th, td { padding: .45rem; border-bottom: 1px solid var(--border) }
th { background: var(--panel) }
.counts { display: grid; grid-template-columns: repeat(2, 1fr); gap: .4rem; margin: 1rem 0 }
.changes { max-height: 24vh; overflow: auto; margin-bottom: 1rem }
td { overflow-wrap: anywhere }
dialog { max-height: 90dvh; overflow: auto }
</style>
