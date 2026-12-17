<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NTag } from 'naive-ui'
import { request } from './api'

interface Entry {
  id: string
  occurredAt: number
  actorType: string
  actorId: string | null
  actorName: string
  action: string
  targetType: string
  targetId: string | null
  affected: number | null
  outcome: string
  sourceIp: string | null
  metadata: Record<string, unknown> | null
}
interface Page {
  items: Entry[]
  more: boolean
}

const emit = defineEmits<{ expired: [] }>()
const { t, te } = useI18n()
const blank = () => ({ from: '', until: '', actorType: '', actorName: '', actorId: '', action: '', outcome: '' })
const draft = ref(blank())
const applied = ref(blank())
const actors = ['user', 'access_token', 'system', 'operator', 'anonymous', 'unknown']
const actions = ['initialize', 'recover', 'login', 'logout', 'create', 'rename', 'edit', 'move', 'copy', 'delete', 'enable', 'disable', 'rename_and_enable', 'rename_and_disable', 'change_username', 'change_password', 'reset_password', 'reset', 'bulk_delete', 'fetch_reveal', 'fetch_copy', 'fetch_edit', 'reveal_all', 'operation_failed', 'database.restore', 'collection.import', 'collection.export', 'access_token.create', 'access_token.update', 'access_token.revoke', 'access_token.delete', 'security.ip_whitelist.update', 'security.ip_whitelist.recover']
const busy = ref(false)
const error = ref('')
const result = ref<Page>()
const offset = ref(0)
const size = 50

function label(value: string) {
  return te('activity.' + value) ? t('activity.' + value) : value
}
function formatTime(value: number) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return t('activity.unknown')
  }
  return date.toISOString().replace('T', ' ').replace('Z', ' UTC')
}
function actionLabel(action: string) {
  const key = 'activity.actions.' + action.replaceAll('.', '_')
  return te(key) ? t(key) : action
}
async function load(next: number, filters = applied.value) {
  if (busy.value) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    const query = new URLSearchParams({ limit: String(size), offset: String(next) })
    for (const key of ['actorType', 'actorName', 'actorId', 'action', 'outcome'] as const) {
      if (filters[key]) {
        query.set(key, filters[key])
      }
    }
    if (filters.from) {
      query.set('from', String(Date.parse(filters.from + 'T00:00:00Z')))
    }
    if (filters.until) {
      query.set('until', String(Date.parse(filters.until + 'T00:00:00Z') + 86400000))
    }
    const page = await request<Page>('activity?' + query.toString())
    result.value = page
    applied.value = { ...filters }
    offset.value = next
  } catch (cause) {
    const code = cause instanceof Error ? cause.message : 'internal_error'
    if (code === 'invalid_session') {
      emit('expired')
    } else {
      const key = 'errors.' + code
      error.value = t(te(key) ? key : 'errors.internal_error')
    }
  } finally {
    busy.value = false
  }
}
function reset() {
  draft.value = blank()
  void load(0, draft.value)
}
onMounted(() => load(0))
</script>

<template>
  <section class="activity-log" :aria-busy="busy">
    <div class="row">
      <h2>{{ t('activity.title') }}</h2>
      <NButton :disabled="busy" @click="load(0)">{{ t('activity.refresh') }}</NButton>
    </div>
    <p>{{ t('activity.description') }}</p>
    <form @submit.prevent="load(0, draft)">
      <div class="activity-filters">
        <label>{{ t('activity.from') }}<input v-model="draft.from" type="date" :disabled="busy" /></label>
        <label>{{ t('activity.until') }}<input v-model="draft.until" type="date" :disabled="busy" /></label>
        <label>{{ t('activity.actorType') }}
          <select v-model="draft.actorType" :aria-label="t('activity.actorType')" :disabled="busy">
            <option value="">{{ t('activity.all') }}</option>
            <option v-for="kind in actors" :key="kind" :value="kind">{{ label(kind) }}</option>
          </select>
        </label>
        <label>{{ t('activity.actorName') }}<input v-model="draft.actorName" maxlength="128" :disabled="busy" /></label>
        <label>{{ t('activity.actorId') }}<input v-model="draft.actorId" inputmode="numeric" pattern="[1-9][0-9]*" maxlength="19" :disabled="busy" /></label>
        <label>{{ t('activity.action') }}
          <input v-model="draft.action" list="activity-actions" maxlength="64" pattern="[a-z][a-z0-9_.]*" :disabled="busy" />
          <datalist id="activity-actions"><option v-for="action in actions" :key="action" :value="action" /></datalist>
        </label>
        <label>{{ t('activity.outcome') }}
          <select v-model="draft.outcome" :aria-label="t('activity.outcome')" :disabled="busy">
            <option value="">{{ t('activity.all') }}</option>
            <option value="success">{{ label('success') }}</option>
            <option value="failure">{{ label('failure') }}</option>
          </select>
        </label>
      </div>
      <div class="actions">
        <NButton :disabled="busy" @click="reset">{{ t('activity.clear') }}</NButton>
        <NButton attr-type="submit" type="primary" :loading="busy">{{ t('activity.filter') }}</NButton>
      </div>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">{{ t('loading') }}</p>
    <p v-if="result && !result.items.length && !busy" role="status">{{ t('activity.empty') }}</p>
    <div v-if="result?.items.length" class="activity-scroll">
      <table>
        <thead><tr>
          <th v-for="column in ['time', 'actor', 'action', 'target', 'source', 'outcome', 'details']" :key="column" scope="col">{{ t('activity.' + column) }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="entry in result.items" :key="entry.id">
            <td>{{ formatTime(entry.occurredAt) }}</td>
            <td>{{ entry.actorName }}<br /><small>{{ label(entry.actorType) }} {{ entry.actorId ? '#' + entry.actorId : '' }}</small></td>
            <td :title="entry.action">{{ actionLabel(entry.action) }}</td>
            <td>{{ label(entry.targetType) }} {{ entry.targetId ? '#' + entry.targetId : '' }}</td>
            <td>{{ entry.sourceIp ?? t('activity.unavailable') }}</td>
            <td><NTag :type="entry.outcome === 'success' ? 'success' : 'error'">{{ label(entry.outcome) }}</NTag></td>
            <td><details><summary>{{ t('activity.details') }}</summary>
              <div>{{ t('activity.affected') }}: {{ entry.affected ?? t('activity.unavailable') }}</div>
              <div v-for="(value, key) in entry.metadata ?? {}" :key="key">{{ key }}: {{ value }}</div>
            </details></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="result" class="actions">
      <NButton :disabled="busy || offset === 0" @click="load(Math.max(0, offset - size))">{{ t('activity.previous') }}</NButton>
      <span>{{ t('activity.page', { page: offset / size + 1 }) }}</span>
      <NButton :disabled="busy || !result.more || offset >= 1000000" @click="load(offset + size)">{{ t('activity.next') }}</NButton>
    </div>
  </section>
</template>

<style scoped>
.activity-log { display: block; margin-top: 24px; min-width: 0; max-width: 100%; padding: 16px; box-sizing: border-box; }
.activity-log p { margin-block: 8px; }
.activity-log form { margin-block: 12px; }
.activity-log label, .activity-log input, .activity-log select { min-width: 0; max-width: 100%; box-sizing: border-box; }
.activity-filters { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
.activity-filters select { border: 1px solid var(--control-border); border-radius: 6px; padding: 10px; background: var(--surface); font: inherit; }
.activity-scroll { overflow-x: auto; max-width: 100%; margin: 18px 0; }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { text-align: left; vertical-align: top; padding: 9px 8px; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
th { white-space: nowrap; }
summary { cursor: pointer; }
small { color: var(--muted); }
</style>
