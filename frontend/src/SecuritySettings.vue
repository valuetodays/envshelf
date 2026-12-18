<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NTag } from 'naive-ui'
import { request } from './api'

interface Policy {
  enabled: boolean
  entries: string[]
  revision: number
  currentClientIp: string
}

const emit = defineEmits<{ expired: [] }>()
const { t, te } = useI18n()
const state = ref<Policy>()
const enabled = ref(false)
const entries = ref<string[]>([])
const busy = ref(false)
const error = ref('')
const message = ref('')
const allWarning = computed(() => entries.value.some((entry) => /\/0$/.test(entry.trim()) || /^::ffff:.*\/96$/i.test(entry.trim())))

function apply(policy: Policy) {
  if (!Number.isSafeInteger(policy.revision) || policy.revision < 1) {
    throw new Error('unsafe_integer')
  }
  state.value = policy
  enabled.value = policy.enabled
  entries.value = [...policy.entries]
}

function report(cause: unknown) {
  const code = cause instanceof Error ? cause.message : 'internal_error'
  if (code === 'invalid_session') {
    emit('expired')
    return
  }
  const key = 'errors.' + code
  error.value = t(te(key) ? key : 'errors.internal_error')
}

async function load() {
  if (busy.value) {
    return
  }
  busy.value = true
  message.value = error.value = ''
  try {
    apply(await request<Policy>('settings/security/ip-whitelist'))
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}

function add() {
  if (entries.value.length < 1000) {
    entries.value.push('')
  }
}

async function save() {
  if (!state.value || busy.value) {
    return
  }
  busy.value = true
  message.value = error.value = ''
  try {
    apply(await request<Policy>('settings/security/ip-whitelist', 'PUT', {
      enabled: enabled.value,
      entries: [...entries.value],
      revision: state.value.revision,
    }))
    message.value = t('security.saved')
  } catch (cause) {
    if (cause instanceof Error && cause.message === 'revision_conflict') {
      try {
        apply(await request<Policy>('settings/security/ip-whitelist'))
        error.value = t('security.conflict')
      } catch (refreshError) {
        report(refreshError)
      }
    } else if (cause instanceof Error && cause.message === 'invalid_input') {
      error.value = t('security.invalid')
    } else {
      report(cause)
    }
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="security-settings" :aria-busy="busy">
    <div class="row">
      <h2>{{ t('security.title') }}</h2>
      <NButton :disabled="busy" @click="load">{{ t('security.refresh') }}</NButton>
    </div>
    <p>{{ t('security.description') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <p v-if="busy && !state" role="status">{{ t('loading') }}</p>
    <form v-if="state" @submit.prevent="save">
      <div class="row">
        <span>{{ t('security.currentIp') }} <code>{{ state.currentClientIp }}</code></span>
        <NTag :type="state.enabled ? 'success' : 'default'">{{ t(state.enabled ? 'active' : 'disabled') }}</NTag>
      </div>
      <label class="security-toggle">
        <input v-model="enabled" type="checkbox" :disabled="busy" />
        {{ t('security.enable') }}
      </label>
      <p>{{ t('security.healthWarning') }}</p>
      <div v-for="(_, index) in entries" :key="index" class="row security-rule">
        <label>
          {{ t('security.rule', { index: index + 1 }) }}
          <input v-model="entries[index]" :disabled="busy" maxlength="128" required autocomplete="off" placeholder="192.0.2.1/32" />
        </label>
        <NButton :disabled="busy" :aria-label="t('security.removeRule', { index: index + 1 })" @click="entries.splice(index, 1)">
          {{ t('remove') }}
        </NButton>
      </div>
      <p v-if="allWarning" role="alert">{{ t('security.allowAll') }}</p>
      <div class="actions">
        <NButton :disabled="busy || entries.length >= 1000" @click="add">{{ t('security.addRule') }}</NButton>
        <NButton attr-type="submit" type="primary" :loading="busy">{{ t('security.save') }}</NButton>
      </div>
    </form>
  </div>
</template>

<style scoped>
.security-settings { max-width: 760px; }
.security-toggle { display: flex; flex-direction: row; align-items: center; gap: 8px; }
.security-toggle input { width: auto; }
.security-rule label { flex: 1; }
</style>
