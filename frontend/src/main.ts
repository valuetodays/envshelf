import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import App from './App.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: {
    en: {
      name: 'EnvShelf',
      description: 'A self-hosted environment variable manager for developers and small teams.',
      development: 'Under development',
      backend: 'Backend',
      checking: 'Checking…',
      online: 'Connected',
      offline: 'Unavailable',
      retry: 'Check again',
      version: 'Version {version}',
    },
  },
})

document.title = i18n.global.t('name')
createApp(App).use(i18n).mount('#app')
