<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatUtc } from './time'
import { NButton, NTag } from 'naive-ui'
import { X } from '@lucide/vue'
import { request } from './api'
import { writeClipboard } from './clipboard'

type Status = 'active' | 'expired' | 'revoked'
type IPWhitelist = { enabled: boolean; entries: string[] }
type TokenMetadata = {
  id: number
  name: string
  status: Status
  revision: number
  collectionCount: number
  createdAt: string
  updatedAt: string
  expiresAt: string | null
  revokedAt: string | null
  ipWhitelistEnabled: boolean
}
type TokenDetail = TokenMetadata & { collectionIds: number[]; ipWhitelist: IPWhitelist }
type CreatedToken = TokenMetadata & { token: string }
type Folder = { id: number; name: string }
type Collection = { id: number; folderId: number; name: string }
type Group = { folder: Folder; collections: Collection[] }

const emit = defineEmits<{ expired: [] }>()
const { t, te } = useI18n()
const pageSize = 100
const items = ref<TokenMetadata[]>([])
const groups = ref<Group[]>([])
const filter = ref<'all' | Status>('all')
const offset = ref(0)
const busy = ref(false)
const loading = ref(false)
const resourceLoading = ref(false)
const error = ref('')
const editorDialog = ref<HTMLDialogElement>()
const detailDialog = ref<HTMLDialogElement>()
const secretDialog = ref<HTMLDialogElement>()
const mode = ref<'create' | 'edit'>('create')
const editToken = ref<TokenDetail>()
const detail = ref<TokenDetail>()
const editorName = ref('')
const expiryChoice = ref('90')
const customExpiry = ref('')
const selectedIds = ref<number[]>([])
const ipEnabled = ref(false)
const ipEntries = ref('')
const policyEntries = computed(() => ipEntries.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean))
const policyLocked = computed(() => busy.value || (mode.value === 'edit' && editToken.value?.status !== 'active'))
const secret = ref('')
const copyState = ref<'idle' | 'success' | 'failure'>('idle')
const commandCopy = ref<'idle' | 'success' | 'failure'>('idle')
let secretCopySequence = 0
let commandCopySequence = 0
const listSequence = ref(0)
const resourceSequence = ref(0)
const origin = window.location.origin
const hasPrevious = computed(() => offset.value > 0)
const hasNext = ref(false)
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'

function safePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function safeNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validateMetadata(value: TokenMetadata): TokenMetadata {
  if (!safePositive(value.id) || !safePositive(value.revision) || !safeNonNegative(value.collectionCount)) {
    throw new Error('unsafe_integer')
  }
  if (!['active', 'expired', 'revoked'].includes(value.status) || typeof value.ipWhitelistEnabled !== 'boolean') {
    throw new Error('internal_error')
  }
  return value
}

function validateDetail(value: TokenDetail): TokenDetail {
  validateMetadata(value)
  if (!Array.isArray(value.collectionIds) || value.collectionIds.some(id => !safePositive(id))) {
    throw new Error('unsafe_integer')
  }
  if (!value.ipWhitelist || value.ipWhitelist.enabled !== value.ipWhitelistEnabled ||
      !Array.isArray(value.ipWhitelist.entries) || value.ipWhitelist.entries.some(entry => typeof entry !== 'string')) {
    throw new Error('internal_error')
  }
  return value
}

function report(problem: unknown) {
  const code = problem instanceof Error ? problem.message : 'internal_error'
  if (code === 'invalid_session') {
    clearSecret()
    emit('expired')
    return
  }
  if (code === 'conflict') {
    error.value = t('errors.token_conflict')
    return
  }
  const key = 'errors.' + code
  error.value = t(te(key) ? key : 'errors.internal_error')
}

async function refresh(nextOffset = offset.value) {
  const sequence = ++listSequence.value
  loading.value = true
  error.value = ''
  try {
    const query = new URLSearchParams({ limit: String(pageSize + 1), offset: String(nextOffset) })
    if (filter.value !== 'all') {
      query.set('status', filter.value)
    }
    const response = await request<TokenMetadata[]>('tokens?' + query.toString())
    if (sequence !== listSequence.value) {
      return
    }
    items.value = response.slice(0, pageSize).map(validateMetadata)
    hasNext.value = response.length > pageSize
    offset.value = nextOffset
  } catch (problem) {
    if (sequence === listSequence.value) {
      report(problem)
    }
  } finally {
    if (sequence === listSequence.value) {
      loading.value = false
    }
  }
}

let resourcesPromise: Promise<boolean> | undefined

async function fetchPages<T>(path: string): Promise<T[]> {
  const result: T[] = []
  let nextOffset = 0
  while (true) {
    const page = await request<T[]>(path + '?limit=200&offset=' + nextOffset)
    result.push(...page)
    if (page.length < 200) {
      return result
    }
    nextOffset += 200
  }
}

// Only grant dialogs need project names. Share an in-flight load, but
// revalidate on each later opening so moved or renamed grants stay current.
function loadResources(): Promise<boolean> {
  if (resourcesPromise) {
    return resourcesPromise
  }
  const sequence = ++resourceSequence.value
  resourceLoading.value = true
  error.value = ''
  const work = (async () => {
    try {
      const folders = await fetchPages<Folder>('folders')
      for (const folder of folders) {
        if (!safePositive(folder.id)) {
          throw new Error('unsafe_integer')
        }
      }
      const next = await Promise.all(folders.map(async folder => {
        const collections = await fetchPages<Collection>('folders/' + folder.id + '/collections')
        for (const collection of collections) {
          if (!safePositive(collection.id) || collection.folderId !== folder.id) {
            throw new Error('unsafe_integer')
          }
        }
        return { folder, collections }
      }))
      if (sequence === resourceSequence.value) {
        groups.value = next
        return true
      }
    } catch (problem) {
      if (sequence === resourceSequence.value) {
        report(problem)
      }
    } finally {
      if (sequence === resourceSequence.value) {
        resourceLoading.value = false
      }
    }
    return false
  })()
  resourcesPromise = work
  void work.finally(() => {
    if (resourcesPromise === work) {
      resourcesPromise = undefined
    }
  })
  return work
}

function clearEditor() {
  editorDialog.value?.close()
  editorName.value = ''
  customExpiry.value = ''
  selectedIds.value = []
  ipEnabled.value = false
  ipEntries.value = ''
  editToken.value = undefined
  error.value = ''
}

function clearSecret() {
  secretCopySequence++
  secret.value = ''
  copyState.value = 'idle'
  secretDialog.value?.close()
}

function clearDetail() {
  commandCopySequence++
  commandCopy.value = 'idle'
  detailDialog.value?.close()
  detail.value = undefined
}

function selectSecret(event: FocusEvent) {
  const target = event.target
  if (target instanceof HTMLTextAreaElement) {
    target.select()
  }
}

function localDateTime(value: string): string {
  const date = new Date(value)
  const pad = (number: number) => String(number).padStart(2, '0')
  return String(date.getFullYear()) + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) +
    '.' + String(date.getMilliseconds()).padStart(3, '0')
}

function expiryValue(): string | null {
  if (expiryChoice.value === 'never') {
    return null
  }
  let date: Date
  if (expiryChoice.value === 'custom') {
    date = new Date(customExpiry.value)
  } else {
    date = new Date(Date.now() + Number(expiryChoice.value) * 24 * 60 * 60 * 1000)
  }
  if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
    throw new Error('invalid_input')
  }
  return date.toISOString()
}

async function openCreate() {
  if (busy.value || resourceLoading.value || !await loadResources()) {
    return
  }
  mode.value = 'create'
  editToken.value = undefined
  editorName.value = ''
  expiryChoice.value = '90'
  customExpiry.value = ''
  selectedIds.value = []
  ipEnabled.value = false
  ipEntries.value = ''
  error.value = ''
  editorDialog.value?.showModal()
}

async function openDetail(id: number) {
  commandCopySequence++
  commandCopy.value = 'idle'
  busy.value = true
  error.value = ''
  try {
    const value = validateDetail(await request<TokenDetail>('tokens/' + id))
    if (detailDialog.value && value.collectionIds.length && !await loadResources()) {
      // Preserve the ability to revoke when grant names are unavailable.
      // Display only the IDs from this detail response, never old names.
      groups.value = []
    }
    if (!detailDialog.value) {
      return
    }
    detail.value = value
    detailDialog.value?.showModal()
  } catch (problem) {
    report(problem)
  } finally {
    busy.value = false
  }
}

async function openEdit() {
  if (!detail.value || busy.value) {
    return
  }
  busy.value = true
  try {
    if (!await loadResources() || !detail.value) {
      return
    }
  } finally {
    busy.value = false
  }
  mode.value = 'edit'
  editToken.value = detail.value
  editorName.value = detail.value.name
  selectedIds.value = [...detail.value.collectionIds]
  ipEnabled.value = detail.value.ipWhitelist.enabled
  ipEntries.value = detail.value.ipWhitelist.entries.join('\n')
  if (detail.value.expiresAt === null) {
    expiryChoice.value = 'never'
    customExpiry.value = ''
  } else {
    expiryChoice.value = 'custom'
    customExpiry.value = localDateTime(detail.value.expiresAt)
  }
  clearDetail()
  editorDialog.value?.showModal()
}

async function save() {
  if (busy.value) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (selectedIds.value.length > 1000) {
      throw new Error('limit_exceeded')
    }
    const policy = { enabled: ipEnabled.value, entries: policyEntries.value }
    if (mode.value === 'create' || editToken.value?.status === 'active') {
      if (policy.entries.length > 1000) {
        throw new Error('limit_exceeded')
      }
      if ((policy.enabled && policy.entries.length === 0) || policy.entries.some(entry => entry.length > 128)) {
        throw new Error('invalid_input')
      }
    }
    if (mode.value === 'create') {
      const created = await request<CreatedToken>('tokens', 'POST', {
        name: editorName.value,
        expiresAt: expiryValue(),
        collectionIds: [...selectedIds.value].sort((a, b) => a - b),
        ipWhitelist: policy,
      })
      validateMetadata(created)
      if (typeof created.token !== 'string' || !/^esat_[A-Za-z0-9_-]{43}$/.test(created.token)) {
        throw new Error('internal_error')
      }
      clearEditor()
      secret.value = created.token
      copyState.value = 'idle'
      secretDialog.value?.showModal()
      await refresh(0)
    } else if (editToken.value) {
      const body: Record<string, unknown> = { revision: editToken.value.revision }
      if (editorName.value !== editToken.value.name) {
        body.name = editorName.value
      }
      if (editToken.value.status === 'active') {
        const beforePolicy = editToken.value.ipWhitelist
        if (policy.enabled !== beforePolicy.enabled || policy.entries.length !== beforePolicy.entries.length ||
            policy.entries.some((entry, index) => entry !== beforePolicy.entries[index])) {
          body.ipWhitelist = policy
        }
        const nextExpiry = expiryValue()
        if (nextExpiry !== editToken.value.expiresAt) {
          body.expiresAt = nextExpiry
        }
        const nextIds = [...selectedIds.value].sort((a, b) => a - b)
        const before = [...editToken.value.collectionIds].sort((a, b) => a - b)
        if (nextIds.length !== before.length || nextIds.some((id, index) => id !== before[index])) {
          body.collectionIds = nextIds
        }
      }
      if (Object.keys(body).length > 1) {
        await request<TokenMetadata>('tokens/' + editToken.value.id, 'PATCH', body)
      }
      const id = editToken.value.id
      clearEditor()
      await refresh(offset.value)
      await openDetail(id)
    }
  } catch (problem) {
    const conflictId = problem instanceof Error && problem.message === 'conflict' ? editToken.value?.id : undefined
    report(problem)
    if (conflictId !== undefined) {
      clearEditor()
      await refresh(offset.value)
      try {
        detail.value = validateDetail(await request<TokenDetail>('tokens/' + conflictId))
        detailDialog.value?.showModal()
      } catch (refreshProblem) {
        report(refreshProblem)
      }
      error.value = t('errors.token_conflict')
    }
  } finally {
    busy.value = false
  }
}

async function revokeToken() {
  if (!detail.value || busy.value) {
    return
  }
  if (!window.confirm(t('tokens.confirmRevoke', { name: detail.value.name }))) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    const updated = await request<TokenMetadata>('tokens/' + detail.value.id + '/revoke', 'POST', {
      revision: detail.value.revision,
    })
    validateMetadata(updated)
    detail.value = { ...detail.value, ...updated }
    await refresh(offset.value)
  } catch (problem) {
    const conflictId = problem instanceof Error && problem.message === 'conflict' ? detail.value?.id : undefined
    report(problem)
    if (conflictId !== undefined) {
      await refresh(offset.value)
      try {
        detail.value = validateDetail(await request<TokenDetail>('tokens/' + conflictId))
      } catch (refreshProblem) {
        report(refreshProblem)
      }
      error.value = t('errors.token_conflict')
    }
  } finally {
    busy.value = false
  }
}

async function deleteToken() {
  if (!detail.value || busy.value) {
    return
  }
  if (!window.confirm(t('tokens.confirmDelete', { name: detail.value.name }))) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    await request<void>('tokens/' + detail.value.id, 'DELETE', { revision: detail.value.revision })
    clearDetail()
    await refresh(offset.value)
  } catch (problem) {
    const conflictId = problem instanceof Error && problem.message === 'conflict' ? detail.value?.id : undefined
    report(problem)
    if (conflictId !== undefined) {
      await refresh(offset.value)
      try {
        detail.value = validateDetail(await request<TokenDetail>('tokens/' + conflictId))
      } catch (refreshProblem) {
        report(refreshProblem)
      }
      error.value = t('errors.token_conflict')
    }
  } finally {
    busy.value = false
  }
}

async function copySecret() {
  if (!secret.value || !secretDialog.value?.open) {
    return
  }
  const sequence = ++secretCopySequence
  copyState.value = 'idle'
  try {
    await writeClipboard(secret.value)
    if (sequence === secretCopySequence && secretDialog.value?.open) {
      copyState.value = 'success'
    }
  } catch {
    if (sequence === secretCopySequence && secretDialog.value?.open) {
      copyState.value = 'failure'
    }
  }
}

async function copyCommand(id: number) {
  if (!detail.value?.collectionIds.includes(id) || !detailDialog.value?.open) {
    return
  }
  const sequence = ++commandCopySequence
  commandCopy.value = 'idle'
  try {
    await writeClipboard(exportCommand(id))
    if (sequence === commandCopySequence && detailDialog.value?.open) {
      commandCopy.value = 'success'
    }
  } catch {
    if (sequence === commandCopySequence && detailDialog.value?.open) {
      commandCopy.value = 'failure'
    }
  }
}

function exportCommand(id: number): string {
  return '(\n  set -e\n  umask 077\n  TMP_FILE=$(mktemp .env.tmp.XXXXXX)\n' +
    '  trap \'rm -f -- "$TMP_FILE"\' EXIT\n' +
    '  curl --fail --silent --show-error --output "$TMP_FILE" --header "Authorization: Bearer $ENV_TOKEN" "' +
    origin + '/api/v1/collections/' + id + '/export"\n' +
    '  mv -f -- "$TMP_FILE" .env\n)'
}

function collectionName(id: number): string {
  for (const group of groups.value) {
    const collection = group.collections.find(item => item.id === id)
    if (collection) {
      return group.folder.name + ' / ' + collection.name
    }
  }
  return '#' + id
}

function statusType(status: Status): 'success' | 'warning' | 'default' {
  if (status === 'active') {
    return 'success'
  }
  if (status === 'expired') {
    return 'warning'
  }
  return 'default'
}

function displayTime(value: string | null): string {
  return value === null ? t('tokens.never') : formatUtc(value, t('activity.unknown'))
}

onMounted(() => {
  void refresh(0)
})

onBeforeUnmount(() => {
  listSequence.value++
  resourceSequence.value++
  clearSecret()
  editorDialog.value?.close()
  clearDetail()
})
</script>

<template>
  <div class="token-management" :aria-busy="busy || loading || resourceLoading">
    <div class="row">
      <div>
        <h2>{{ t('tokens.title') }}</h2>
        <p>{{ t('tokens.description') }}</p>
      </div>
      <NButton type="primary" :disabled="busy || resourceLoading" @click="openCreate">{{ t('tokens.create') }}</NButton>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="token-toolbar">
      <label>
        {{ t('tokens.filter') }}
        <select v-model="filter" :disabled="busy || loading" @change="refresh(0)">
          <option value="all">{{ t('tokens.all') }}</option>
          <option value="active">{{ t('tokens.active') }}</option>
          <option value="expired">{{ t('tokens.expired') }}</option>
          <option value="revoked">{{ t('tokens.revoked') }}</option>
        </select>
      </label>
      <span v-if="loading" role="status">{{ t('loading') }}</span>
    </div>
    <p v-if="!loading && !items.length">{{ t('tokens.empty') }}</p>
    <div v-if="items.length" class="data-table-scroll settings-table-scroll" tabindex="0" role="region" :aria-label="t('tokens.title')">
      <table class="data-table tokens-table">
        <thead><tr>
          <th scope="col">{{ t('table.name') }}</th>
          <th scope="col">{{ t('table.status') }}</th>
          <th scope="col" class="table-number">{{ t('table.environments') }}</th>
          <th scope="col" class="table-number">{{ t('tokens.revisionLabel') }}</th>
          <th scope="col">{{ t('table.expiresUtc') }}</th>
          <th scope="col">{{ t('table.ipWhitelist') }}</th>
          <th scope="col" class="table-actions">{{ t('table.actions') }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="item in items" :key="item.id">
            <td><strong>{{ item.name }}</strong></td>
            <td><NTag size="small" :type="statusType(item.status)">{{ t('tokens.' + item.status) }}</NTag></td>
            <td class="table-number">{{ item.collectionCount }}</td>
            <td class="table-number">{{ item.revision }}</td>
            <td class="table-time">{{ displayTime(item.expiresAt).replace(/\.\d{3} UTC$/, '') }}</td>
            <td>{{ t(item.ipWhitelistEnabled ? 'active' : 'disabled') }}</td>
            <td class="table-actions"><NButton size="small" :disabled="busy || resourceLoading" @click="openDetail(item.id)">{{ t('tokens.view') }}</NButton></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="token-pagination">
      <NButton size="small" :disabled="busy || loading || !hasPrevious" @click="refresh(Math.max(0, offset - pageSize))">{{ t('tokens.previous') }}</NButton>
      <span>{{ t('tokens.page', { page: Math.floor(offset / pageSize) + 1 }) }}</span>
      <NButton size="small" :disabled="busy || loading || !hasNext" @click="refresh(offset + pageSize)">{{ t('tokens.next') }}</NButton>
    </div>
  </div>

  <dialog ref="editorDialog" data-testid="token-editor-dialog" class="token-dialog" @cancel.prevent="!busy && clearEditor()">
    <form @submit.prevent="save">
      <h2>{{ mode === 'create' ? t('tokens.createTitle') : t('tokens.editTitle') }}</h2>
      <label>
        {{ t('tokens.name') }}
        <input v-model="editorName" required maxlength="512" autocomplete="off" />
      </label>
      <fieldset>
        <legend>{{ t('tokens.expiry') }}</legend>
        <select v-model="expiryChoice" :aria-label="t('tokens.expiry')" :disabled="mode === 'edit' && editToken?.status !== 'active'">
          <option value="7">{{ t('tokens.days', { count: 7 }) }}</option>
          <option value="30">{{ t('tokens.days', { count: 30 }) }}</option>
          <option value="90">{{ t('tokens.days', { count: 90 }) }}</option>
          <option value="365">{{ t('tokens.days', { count: 365 }) }}</option>
          <option value="custom">{{ t('tokens.custom') }}</option>
          <option value="never">{{ t('tokens.never') }}</option>
        </select>
        <label v-if="expiryChoice === 'custom'">
          {{ t('tokens.customExpiry') }}
          <input v-model="customExpiry" type="datetime-local" step="0.001" :aria-label="t('tokens.customExpiry')" :disabled="mode === 'edit' && editToken?.status !== 'active'" />
          <small>{{ t('tokens.timeZone', { zone: timeZone }) }}</small>
        </label>
      </fieldset>
      <fieldset>
        <legend>{{ t('tokens.grants') }}</legend>
        <p v-if="selectedIds.length === 0" class="token-warning">{{ t('tokens.zeroGrantWarning') }}</p>
        <p v-if="mode === 'edit' && editToken?.status !== 'active'">{{ t('tokens.inactiveGrantWarning') }}</p>
        <div v-if="resourceLoading" role="status">{{ t('loading') }}</div>
        <div v-for="group in groups" :key="group.folder.id" class="token-folder">
          <strong>{{ group.folder.name }}</strong>
          <label v-for="collection in group.collections" :key="collection.id" class="token-checkbox">
            <input v-model="selectedIds" type="checkbox" :value="collection.id"
              :disabled="mode === 'edit' && editToken?.status !== 'active'" />
            {{ collection.name }}
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>{{ t('tokens.ipWhitelist') }}</legend>
        <label class="token-checkbox">
          <input v-model="ipEnabled" type="checkbox" :disabled="policyLocked" />
          {{ t('tokens.ipEnable') }}
        </label>
        <p>{{ t('tokens.ipNote') }}</p>
        <label>
          {{ t('tokens.ipEntries') }}
          <textarea v-model="ipEntries" rows="4" maxlength="129000" :disabled="policyLocked"
            :placeholder="t('tokens.ipPlaceholder')" />
        </label>
        <p v-if="ipEnabled && policyEntries.length === 0" class="token-warning">{{ t('tokens.ipEmpty') }}</p>
        <p v-if="ipEnabled && policyEntries.some(entry => entry.endsWith('/0'))" class="token-warning">{{ t('tokens.ipBroad') }}</p>
      </fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <NButton :disabled="busy" @click="clearEditor">{{ t('cancel') }}</NButton>
        <NButton attr-type="submit" type="primary" :loading="busy">{{ mode === 'create' ? t('tokens.create') : t('tokens.save') }}</NButton>
      </div>
    </form>
  </dialog>

  <dialog ref="detailDialog" data-testid="token-detail-dialog" class="token-dialog" aria-labelledby="token-detail-title" @cancel.prevent="!busy && clearDetail()">
    <template v-if="detail">
      <div class="token-detail-header">
        <div class="token-detail-title">
          <h2 id="token-detail-title">{{ detail.name }}</h2>
          <NTag :type="statusType(detail.status)">{{ t('tokens.' + detail.status) }}</NTag>
        </div>
        <NButton quaternary circle :disabled="busy" :aria-label="t('tokens.closeDetail')" :title="t('tokens.closeDetail')" @click="clearDetail"><X /></NButton>
      </div>
      <dl class="token-metadata">
        <dt>{{ t('tokens.id') }}</dt><dd>{{ detail.id }}</dd>
        <dt>{{ t('tokens.revisionLabel') }}</dt><dd>{{ detail.revision }}</dd>
        <dt>{{ t('tokens.created') }}</dt><dd>{{ displayTime(detail.createdAt) }}</dd>
        <dt>{{ t('tokens.updated') }}</dt><dd>{{ displayTime(detail.updatedAt) }}</dd>
        <dt>{{ t('tokens.expires') }}</dt><dd>{{ displayTime(detail.expiresAt) }}</dd>
        <dt>{{ t('tokens.revokedAt') }}</dt><dd>{{ detail.revokedAt === null ? t('tokens.notRevoked') : displayTime(detail.revokedAt) }}</dd>
        <dt>{{ t('tokens.grants') }}</dt><dd>{{ detail.collectionCount }}</dd>
      </dl>
      <h3>{{ t('tokens.ipWhitelist') }}</h3>
      <p>{{ t(detail.ipWhitelist.enabled ? 'tokens.ipEnabled' : 'tokens.ipDisabled') }}</p>
      <ul v-if="detail.ipWhitelist.entries.length">
        <li v-for="entry in detail.ipWhitelist.entries" :key="entry"><code>{{ entry }}</code></li>
      </ul>
      <h3>{{ t('tokens.authorizedCollections') }}</h3>
      <p v-if="!detail.collectionIds.length">{{ t('tokens.noGrants') }}</p>
      <ul v-else>
        <li v-for="id in detail.collectionIds" :key="id">{{ collectionName(id) }}</li>
      </ul>
      <div v-if="detail.collectionIds.length" class="token-commands">
        <h3>{{ t('tokens.futureCommands') }}</h3>
        <p>{{ t('tokens.futureCommandNote') }}</p>
        <div v-for="id in detail.collectionIds" :key="id" class="token-command">
          <small>{{ collectionName(id) }}</small>
          <pre>{{ exportCommand(id) }}</pre>
          <NButton size="tiny" :disabled="busy" @click="copyCommand(id)">{{ t('tokens.copyCommand') }}</NButton>
        </div>
        <small v-if="commandCopy === 'success'" role="status">{{ t('tokens.copied') }}</small>
        <small v-if="commandCopy === 'failure'" role="alert">{{ t('tokens.copyFailed') }}</small>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <NButton :disabled="busy" @click="clearDetail">{{ t('cancel') }}</NButton>
        <NButton :disabled="busy || resourceLoading" @click="openEdit">{{ t('tokens.edit') }}</NButton>
        <NButton v-if="detail.status !== 'revoked'" type="warning" :disabled="busy" @click="revokeToken">{{ t('tokens.revoke') }}</NButton>
        <NButton v-if="detail.status !== 'active'" type="error" :disabled="busy" @click="deleteToken">{{ t('tokens.delete') }}</NButton>
      </div>
    </template>
  </dialog>

  <dialog ref="secretDialog" data-testid="token-secret-dialog" class="token-dialog" @cancel.prevent="clearSecret()">
    <h2>{{ t('tokens.secretTitle') }}</h2>
    <p>{{ t('tokens.secretWarning') }}</p>
    <textarea :value="secret" readonly rows="3" aria-label="One-time access token" @focus="selectSecret" />
    <p v-if="copyState === 'success'" role="status" class="notice">{{ t('tokens.copied') }}</p>
    <p v-if="copyState === 'failure'" role="alert">{{ t('tokens.copyFailed') }}</p>
    <div class="actions">
      <NButton type="primary" @click="copySecret">{{ t('tokens.copy') }}</NButton>
      <NButton @click="clearSecret">{{ t('tokens.closeSecret') }}</NButton>
    </div>
  </dialog>
</template>
