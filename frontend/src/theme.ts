import { computed, onMounted, onUnmounted, ref } from 'vue'

export type Theme = 'light' | 'dark'
export const THEME_KEY = 'envshelf.theme'
export const ACCENT_KEY = 'envshelf.accent'
export const accents = ['emerald', 'blue', 'lavender', 'amber', 'slate', 'rose'] as const
export type Accent = typeof accents[number]
type Palette = { primary: string; hover: string; pressed: string; tint: string; on: string }
const palettes: Record<Accent, Record<Theme, Palette>> = {
  emerald: {
    light: { primary: '#306F60', hover: '#2B6B5C', pressed: '#24594D', tint: '#E5F1EC', on: '#FFFFFF' },
    dark: { primary: '#83BAAA', hover: '#9BCBBD', pressed: '#73A99A', tint: '#243C35', on: '#182B25' },
  },
  blue: {
    light: { primary: '#466F98', hover: '#395E84', pressed: '#304F70', tint: '#E8EFF6', on: '#FFFFFF' },
    dark: { primary: '#91B2D5', hover: '#A6C4E1', pressed: '#7D9FC3', tint: '#2A3748', on: '#15283B' },
  },
  lavender: {
    light: { primary: '#756094', hover: '#654F85', pressed: '#54416F', tint: '#EFEAF6', on: '#FFFFFF' },
    dark: { primary: '#B7A4D7', hover: '#C9B9E4', pressed: '#A695C6', tint: '#392F48', on: '#2D223C' },
  },
  amber: {
    light: { primary: '#8B5937', hover: '#815333', pressed: '#6D452A', tint: '#F5ECE3', on: '#FFFFFF' },
    dark: { primary: '#D4AB85', hover: '#E4C09D', pressed: '#C29A75', tint: '#45382D', on: '#352419' },
  },
  slate: {
    light: { primary: '#586879', hover: '#536171', pressed: '#455361', tint: '#E9EDF0', on: '#FFFFFF' },
    dark: { primary: '#A2B1C0', hover: '#B9C5D0', pressed: '#91A0AF', tint: '#303840', on: '#222D38' },
  },
  rose: {
    light: { primary: '#8E5369', hover: '#804B60', pressed: '#6C3E51', tint: '#F5E9EE', on: '#FFFFFF' },
    dark: { primary: '#D1A0B2', hover: '#E2B6C5', pressed: '#BD90A1', tint: '#45303A', on: '#35212B' },
  },
}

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
  const accent = ref<Accent>('emerald')
  try {
    const stored = window.localStorage.getItem(ACCENT_KEY)
    if (accents.includes(stored as Accent)) {
      accent.value = stored as Accent
    }
  } catch {
    // Keep the default.
  }
  const theme = ref<Theme>(explicit ?? (media.matches ? 'dark' : 'light'))

  const palette = computed(() => palettes[accent.value][theme.value])
  function apply(next: Theme) {
    theme.value = next
    const root = document.documentElement
    root.dataset.theme = next
    root.dataset.accent = accent.value
    const colors = palette.value
    for (const [key, value] of Object.entries({
      accent: colors.primary, primary: colors.primary, 'on-primary': colors.on,
      hover: colors.tint, focus: colors.primary,
    })) {
      root.style.setProperty('--' + key, value)
    }
  }

  function selectAccent(next: Accent) {
    accent.value = next
    apply(theme.value)
    try {
      window.localStorage.setItem(ACCENT_KEY, next)
    } catch {
      // In-memory selection remains usable.
    }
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
  return { theme, toggleTheme, accent, palette, selectAccent }
}
