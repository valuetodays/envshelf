<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NButton, NTag } from 'naive-ui'
import { Layers, RefreshCw, Server } from '@lucide/vue'
import version from '../../backend/internal/webui/version.txt?raw'

const { t } = useI18n()
const status = ref<'checking' | 'online' | 'offline'>('checking')
const colors = { checking: 'default', online: 'success', offline: 'error' } as const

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

onMounted(check)
</script>

<template>
  <main>
    <header>
      <span class="logo"><Layers :size="32" aria-hidden="true" /></span>
      <span>{{ t('version', { version: version.trim() }) }}</span>
    </header>
    <h1>{{ t('name') }}</h1>
    <p>{{ t('description') }}</p>
    <section>
      <Server :size="18" aria-hidden="true" />
      <strong>{{ t('backend') }}</strong>
      <span role="status">
        <NTag round :bordered="false" :type="colors[status]">{{ t(status) }}</NTag>
      </span>
      <NButton quaternary circle :aria-label="t('retry')" :title="t('retry')"
        :disabled="status === 'checking'" @click="check">
        <RefreshCw :size="16" aria-hidden="true" />
      </NButton>
    </section>
    <footer>{{ t('development') }}</footer>
  </main>
</template>

<style>
body {
  margin: 0;
  min-height: 100svh;
  display: grid;
  place-items: center;
  color: #192f2b;
  background: radial-gradient(ellipse at top, #e0f3ec, #f6f8f7 66%);
  font: 16px/1.55 system-ui, sans-serif;
}
main {
  box-sizing: border-box;
  width: min(480px, 92vw);
  padding: clamp(18px, 6vw, 42px);
  border-radius: 20px;
  border: 1px solid #dbe8e3;
  box-shadow: 0 18px 54px #10332c0d;
  background: white;
}
header, section, .logo { display: flex; align-items: center; }
header, footer { font-size: 14px; color: #586b68; }
header { justify-content: space-between; }
.logo { padding: 12px; border-radius: 16px; color: white; background: #166556; }
h1 { margin: 20px 0 6px; font-size: 40px; line-height: 1.2; letter-spacing: -1.6px; }
p { margin: 0; color: #526562; }
section {
  margin: 28px 0 18px;
  gap: 8px;
  font-size: 14px;
  padding: 12px;
  background: #f5f8f7;
  border-radius: 12px;
  flex-wrap: wrap;
}
strong { margin-right: auto; font-weight: 600; }
</style>
