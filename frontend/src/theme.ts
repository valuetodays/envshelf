import { onMounted, onUnmounted, ref } from 'vue'

export type Theme = 'light' | 'dark'
export const THEME_KEY = 'envshelf.theme'

export function useTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  let explicit: Theme | undefined
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark') {
      explicit = stored
    }
  } catch {
    // Browser storage may be unavailable. Theme still works in memory.
  }
  const theme = ref<Theme>(explicit ?? (media.matches ? 'dark' : 'light'))

  function apply(next: Theme) {
    theme.value = next
    document.documentElement.dataset.theme = next
  }

  function systemChanged() {
    if (explicit === undefined) {
      apply(media.matches ? 'dark' : 'light')
    }
  }

  function toggleTheme() {
    explicit = theme.value === 'dark' ? 'light' : 'dark'
    apply(explicit)
    try {
      window.localStorage.setItem(THEME_KEY, explicit)
    } catch {
      // Retain the explicit in-memory choice for this page.
    }
  }

  apply(theme.value)
  onMounted(() => {
    media.addEventListener('change', systemChanged)
    systemChanged()
  })
  onUnmounted(() => media.removeEventListener('change', systemChanged))
  return { theme, toggleTheme }
}
