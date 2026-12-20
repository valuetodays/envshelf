<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { darkTheme, NButton, NConfigProvider, NTag, type GlobalThemeOverrides } from 'naive-ui'
import { Check, Circle, ExternalLink, Layers, LogOut, Moon, Plus, RefreshCw, Server, ShieldCheck, Sun } from '@lucide/vue'
import { accents, useTheme, type Accent } from './theme'
import Workspace from './Workspace.vue'
import AccessTokens from './AccessTokens.vue'
import SecuritySettings from './SecuritySettings.vue'
import ActivityLog from './ActivityLog.vue'
import version from '../../backend/internal/webui/version.txt?raw'
import { request, type User } from './api'

type Page = 'overview' | 'settings'
type SettingsPage = 'users' | 'tokens' | 'security' | 'activity' | 'account'
type Action = 'create' | 'rename' | 'reset' | 'enable' | 'disable' | 'remove' | 'changeName' | 'changePassword'
const { t, te } = useI18n()
const { theme, toggleTheme, accent, palette, selectAccent } = useTheme()
const repositoryUrl = 'https://github.com/valuetodays/envshelf'
const themeOverrides = computed<GlobalThemeOverrides>(() => ({
  common: {
    primaryColor: palette.value.primary,
    primaryColorHover: palette.value.hover,
    primaryColorPressed: palette.value.pressed,
    primaryColorSuppl: palette.value.primary,
    borderRadius: '6px', fontSize: '14px', heightMedium: '32px', heightSmall: '28px',
  },
  Button: {
    textColorPrimary: palette.value.on,
    textColorHoverPrimary: palette.value.on,
    textColorPressedPrimary: palette.value.on,
    textColorFocusPrimary: palette.value.on,
  },
}))
const status = ref<'checking' | 'online' | 'offline'>('checking')
const colors = { checking: 'default', online: 'success', offline: 'error' } as const
const page = ref<Page>('overview')
const settingsPage = ref<SettingsPage>('users')
const settingsTabs = [
  { id: 'users', label: 'users' },
  { id: 'tokens', label: 'tokens.title' },
  { id: 'security', label: 'security.title' },
  { id: 'activity', label: 'activity.title' },
  { id: 'account', label: 'account' },
] as const
const me = ref<User>()
const users = ref<User[]>([])
const busy = ref(false)
const starting = ref(true)
const message = ref('')
const error = ref('')
const dialog = ref<HTMLDialogElement>()
const editing = ref(false)
const action = ref<Action>('create')
const target = ref<User>()
const username = ref('')
const password = ref('')
const current = ref('')
const setsPassword = computed(() => ['create', 'reset', 'changePassword'].includes(action.value))
const encoder = new TextEncoder()
const controls = /\p{Cc}/u
const rules = computed(() => {
  const value = password.value
  const length = [...value].length
  return {
    password_length: length >= 12 && length <= 72,
    password_bytes: encoder.encode(value).length <= 72,
    password_upper: /[A-Z]/.test(value),
    password_lower: /[a-z]/.test(value),
    password_digit: /[0-9]/.test(value),
    password_control: !controls.test(value),
    password_blank: /[^\p{White_Space}]/u.test(value),
  }
})
const hasSymbol = computed(() => /[\p{P}\p{S}]/u.test(password.value))

function checkPaste(event: ClipboardEvent) {
  // Single-line password fields silently discard pasted CR/LF.
  if (controls.test(event.clipboardData?.getData('text/plain') ?? '')) {
    event.preventDefault()
    error.value = t('errors.password_control')
  } else {
    error.value = ''
  }
}

async function check() {
  status.value = 'checking'
  try {
    const response = await fetch('/healthz', {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    status.value = response.ok && (await response.json()).status === 'ok' ? 'online' : 'offline'
  } catch {
    status.value = 'offline'
  }
}

function close() {
  dialog.value?.close()
  editing.value = false
  target.value = undefined
  username.value = password.value = current.value = error.value = ''
}

function expired() {
  signedOut()
  error.value = t('errors.invalid_session')
}

function signedOut() {
  close()
  try {
    if (me.value) {
      sessionStorage.removeItem('envshelf.selection.' + me.value.id)
    }
  } catch {
    // Browser storage may be unavailable.
  }
  me.value = undefined
  users.value = []
  page.value = 'overview'
  settingsPage.value = 'users'
}

async function run(task: () => Promise<void>) {
  if (busy.value) {
    return
  }
  busy.value = true
  error.value = message.value = ''
  try {
    await task()
  } catch (e) {
    let key = e instanceof Error ? 'errors.' + e.message : ''
    if (key === 'errors.invalid_credentials' && editing.value) {
      key = 'errors.current_password'
    }
    if (key === 'errors.invalid_session') {
      signedOut()
      if (starting.value) {
        return
      }
    }
    error.value = t(te(key) ? key : 'errors.internal_error')
  } finally {
    password.value = current.value = ''
    busy.value = starting.value = false
  }
}

function login() {
  run(async () => {
    me.value = await request<User>('auth/login', 'POST', { username: username.value, password: password.value })
    username.value = ''
  })
}

function logout() {
  run(async () => {
    await request('auth/logout', 'POST')
    signedOut()
  })
}

async function list() {
  users.value = []
  users.value = await request<User[]>('users')
}

function navigate(next: Page) {
  run(async () => {
    page.value = next
    if (next === 'settings') {
      settingsPage.value = 'users'
      await list()
    } else {
      me.value = await request<User>('auth/me')
    }
  })
}

function navigateSettings(next: SettingsPage) {
  if (next === settingsPage.value) {
    return
  }
  run(async () => {
    settingsPage.value = next
    if (next === 'users') {
      await list()
    } else {
      me.value = await request<User>('auth/me')
    }
  })
}

async function edit(next: Action, user?: User) {
  error.value = message.value = ''
  editing.value = true
  action.value = next
  target.value = user
  username.value = next === 'rename' ? user!.username : ''
  await nextTick()
  dialog.value?.showModal()
}

function save() {
  if (setsPassword.value) {
    const failed = Object.entries(rules.value).find(([, met]) => !met)
    if (failed) {
      error.value = t('errors.' + failed[0])
      return
    }
  }
  run(async () => {
    const name = username.value
    const secret = password.value
    const currentPassword = current.value
    const path = 'users/' + target.value?.id
    switch (action.value) {
      case 'changeName':
        await request('auth/username', 'PUT', { currentPassword, username: name })
        me.value!.username = name
        break
      case 'changePassword':
        await request('auth/password', 'PUT', { currentPassword, password: secret })
        signedOut()
        message.value = t('changed')
        return
      case 'create':
        await request('users', 'POST', { username: name, password: secret })
        break
      case 'reset':
        await request(path + '/reset-password', 'POST', { password: secret })
        break
      case 'remove':
        await request(path, 'DELETE')
        break
      case 'rename':
        await request(path, 'PATCH', { username: name })
        break
      case 'enable':
      case 'disable':
        await request(path, 'PATCH', { enabled: action.value === 'enable' })
        break
    }
    close()
    if (page.value === 'settings' && settingsPage.value === 'users') {
      await list()
    }
    message.value = t('saved')
  })
}

onMounted(() => {
  check()
  run(async () => {
    me.value = await request<User>('auth/me')
  })
})
</script>

<template>
  <NConfigProvider :theme="theme === 'dark' ? darkTheme : null" :theme-overrides="themeOverrides">
  <main :class="me ? ['app-shell', { 'workspace-shell': page === 'overview', 'settings-shell': page === 'settings' }] : 'compact'" :aria-busy="busy">
    <header class="app-header">
      <div class="brand"><span class="logo"><Layers :size="20" /></span>{{ t('name') }}</div>
      <nav v-if="me" :aria-label="t('navigation')">
        <button v-for="tab in (['overview', 'settings'] as const)" :key="tab"
          :aria-current="tab === page ? 'page' : undefined" :disabled="busy" @click="navigate(tab)">
          {{ t(tab) }}
        </button>
      </nav>
      <div class="header-actions">
        <span v-if="me" class="signed-in-user" data-testid="signed-in-user">{{ me.username }}</span>
        <select class="accent-select" :aria-label="t('theme.accent')" :title="t('theme.accent')" :value="accent"
          @change="selectAccent(($event.target as HTMLSelectElement).value as Accent)">
          <option v-for="item in accents" :key="item" :value="item">{{ t('theme.' + item) }}</option>
        </select>
        <NButton quaternary circle :aria-label="t(theme === 'dark' ? 'theme.light' : 'theme.dark')"
          :title="t(theme === 'dark' ? 'theme.light' : 'theme.dark')" @click="toggleTheme">
          <Sun v-if="theme === 'dark'" /><Moon v-else />
        </NButton>
        <NButton v-if="me" quaternary :disabled="busy" @click="logout">
          <LogOut :size="16" />{{ t('logout') }}
        </NButton>
      </div>
    </header>
    <div class="app-content">
    <p v-if="starting" role="status">{{ t('loading') }}</p>
    <template v-else>
      <p v-if="message" role="status" class="notice">{{ message }}</p>
      <p v-if="error && !editing" role="alert">{{ error }}</p>
      <form v-if="!me" @submit.prevent="login">
        <h1>{{ t('login') }}</h1>
        <label>{{ t('username') }}<input v-model="username" autocomplete="username" required maxlength="32" /></label>
        <label>{{ t('password') }}<input v-model="password" type="password" required autocomplete="current-password" @paste="checkPaste" @input="error = ''" /></label>
        <NButton attr-type="submit" type="primary" size="large" :loading="busy">{{ t('login') }}</NButton>
      </form>
      <template v-else-if="page === 'overview'">
        <h1 class="sr-only">{{ t('overview') }}</h1>
        <Workspace v-if="!busy" :user-id="me.id" @expired="expired" />
      </template>
      <div v-else class="settings-layout">
        <nav class="settings-nav" :aria-label="t('settingsNavigation')">
          <button v-for="tab in settingsTabs" :key="tab.id"
            :aria-current="tab.id === settingsPage ? 'page' : undefined" :disabled="busy"
            @click="navigateSettings(tab.id)">{{ t(tab.label) }}</button>
        </nav>
        <section class="settings-content" :data-settings-page="settingsPage">
          <div v-if="settingsPage === 'users'" class="users-settings">
            <div class="row">
              <h1>{{ t('users') }}</h1>
              <NButton type="primary" :disabled="busy" @click="edit('create')"><Plus />{{ t('create') }}</NButton>
            </div>
            <p v-if="busy && !users.length" role="status">{{ t('loading') }}</p>
            <p v-else-if="!users.length && !error">{{ t('empty') }}</p>
            <div v-if="users.length" class="data-table-scroll settings-table-scroll" tabindex="0" role="region" :aria-label="t('users')">
              <table class="data-table users-table">
                <thead><tr>
                  <th scope="col">{{ t('username') }}</th>
                  <th scope="col">{{ t('table.status') }}</th>
                  <th scope="col">{{ t('table.protection') }}</th>
                  <th scope="col" class="table-actions">{{ t('table.actions') }}</th>
                </tr></thead>
                <tbody>
                  <tr v-for="u in users" :key="u.id">
                    <td><strong>{{ u.username }}</strong><small v-if="u.id === me.id" class="user-self">{{ t('self') }}</small></td>
                    <td><NTag size="small" :type="u.enabled ? 'success' : 'default'">{{ t(u.enabled ? 'active' : 'disabled') }}</NTag></td>
                    <td><span v-if="u.id === 1" class="user-protection"><ShieldCheck />{{ t('protected') }}</span><span v-else>{{ t('activity.unavailable') }}</span></td>
                    <td class="table-actions">
                      <div v-if="u.id !== 1 && u.id !== me.id" class="actions">
                        <NButton v-for="item in (['rename','reset', u.enabled ? 'disable' : 'enable','remove'] as const)"
                          :key="item" :disabled="busy" :type="item === 'remove' ? 'error' : 'default'"
                          size="small" @click="edit(item, u)">{{ t(item) }}</NButton>
                      </div>
                      <span v-else>{{ t('activity.unavailable') }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <p v-else-if="busy" role="status">{{ t('loading') }}</p>
          <div v-else-if="settingsPage === 'account'" class="account-settings">
            <h1>{{ t('account') }}</h1>
            <p>{{ me.username }}</p>
            <div class="actions">
              <NButton :disabled="busy" @click="edit('changeName')">{{ t('changeName') }}</NButton>
              <NButton :disabled="busy" @click="edit('changePassword')">{{ t('changePassword') }}</NButton>
            </div>
          </div>
          <AccessTokens v-else-if="settingsPage === 'tokens'" @expired="expired" />
          <SecuritySettings v-else-if="settingsPage === 'security'" @expired="expired" />
          <ActivityLog v-else-if="settingsPage === 'activity'" @expired="expired" />
        </section>
      </div>
    </template>
    </div>
    <footer class="app-footer">
      <div class="connection">
        <Server /><span>{{ t('backend') }}</span>
        <span role="status"><NTag size="small" :bordered="false" :type="colors[status]">{{ t(status) }}</NTag></span>
        <NButton size="tiny" quaternary circle :aria-label="t('retry')" :title="t('retry')" :disabled="status === 'checking'" @click="check"><RefreshCw /></NButton>
      </div>
      <div class="footer-meta">
        <a :href="repositoryUrl" :title="repositoryUrl" target="_blank" rel="noopener noreferrer"><ExternalLink />{{ t('github') }}</a>
        <span>{{ t('version', { version: version.trim() }) }}</span>
      </div>
    </footer>
  </main>
  <dialog ref="dialog" aria-labelledby="edit-title" @cancel.prevent="!busy && close()">
    <form v-if="editing" @submit.prevent="save">
      <h2 id="edit-title">{{ t(action) }}</h2>
      <p v-if="target">{{ t('forUser', { name: target.username }) }}</p>
      <p v-if="action === 'remove'">{{ t('confirmDelete') }}</p>
      <p v-if="action === 'disable'">{{ t('confirmDisable') }}</p>
      <label v-if="action === 'changeName'">
        {{ t('currentUsername') }}<input :value="me?.username" readonly autocomplete="username" />
      </label>
      <p v-if="['changeName','changePassword'].includes(action)">
        <label>{{ t('currentPassword') }}<input v-model="current" type="password" required autocomplete="current-password" @paste="checkPaste" @input="error = ''" /></label>
      </p>
      <label v-if="['create','rename','changeName'].includes(action)">
        {{ t('newUsername') }}<input v-model="username" required autocomplete="off" @input="error = ''" />
        <small>{{ t('nameHint') }}</small>
      </label>
      <div v-if="setsPassword">
        <label>
          {{ t('newPassword') }}
          <input v-model="password" type="password" required autocomplete="new-password"
            aria-describedby="password-rules" @paste="checkPaste" @input="error = ''" />
        </label>
        <div id="password-rules" aria-live="polite">
          <strong>{{ t('required') }}</strong>
          <ul>
            <li v-for="(met, key) in rules" :key="key" :class="{ met }">
              <component :is="met ? Check : Circle" role="img" :aria-label="t(met ? 'met' : 'unmet')" />
              {{ t('errors.' + key) }}
            </li>
          </ul>
          <strong>{{ t('recommended') }}</strong>
          <div :class="{ met: hasSymbol }">
            <component :is="hasSymbol ? Check : Circle" role="img" :aria-label="t(hasSymbol ? 'met' : 'unmet')" />
            {{ t('special') }}
          </div>
        </div>
      </div>
      <p v-if="['reset','changePassword'].includes(action)">{{ t('signOutWarning') }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <NButton :disabled="busy" @click="close">{{ t('cancel') }}</NButton>
        <NButton attr-type="submit" :loading="busy" :type="['remove','disable'].includes(action) ? 'error' : 'primary'">
          {{ t(action) }}
        </NButton>
      </div>
    </form>
  </dialog>
  </NConfigProvider>
</template>
