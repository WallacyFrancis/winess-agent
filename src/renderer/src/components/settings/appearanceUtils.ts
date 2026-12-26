import type {
  AppearanceAccent,
  AppearanceCodeFont,
  AppearanceSettings,
  AppearanceTheme
} from '../../types'
import { resolveTheme } from '../../../../shared/settings'

export { resolveTheme }

export interface AccentCssVars {
  '--accent': string
  '--accent-text': string
  '--accent-soft': string
}

export const APPEARANCE_THEME_OPTIONS: ReadonlyArray<{
  value: AppearanceTheme
  label: string
}> = [
  { value: 'dark', label: 'Escuro' },
  { value: 'light', label: 'Claro' },
  { value: 'system', label: 'Sistema' }
]

export const APPEARANCE_ACCENT_OPTIONS: ReadonlyArray<{
  id: AppearanceAccent
  label: string
}> = [
  { id: 'indigo', label: 'Índigo' },
  { id: 'violet', label: 'Violeta' },
  { id: 'blue', label: 'Azul' },
  { id: 'green', label: 'Verde' },
  { id: 'amber', label: 'Âmbar' },
  { id: 'pink', label: 'Rosa' }
]

const ACCENT_PALETTE: Record<AppearanceAccent, { dark: AccentCssVars; light: AccentCssVars }> = {
  indigo: {
    dark: {
      '--accent': '#6366f1',
      '--accent-text': '#a5b4fc',
      '--accent-soft': 'rgba(99, 102, 241, 0.14)'
    },
    light: {
      '--accent': '#4f46e5',
      '--accent-text': '#4f46e5',
      '--accent-soft': 'rgba(79, 70, 229, 0.09)'
    }
  },
  violet: {
    dark: {
      '--accent': '#8b5cf6',
      '--accent-text': '#c4b5fd',
      '--accent-soft': 'rgba(139, 92, 246, 0.14)'
    },
    light: {
      '--accent': '#7c3aed',
      '--accent-text': '#7c3aed',
      '--accent-soft': 'rgba(124, 58, 237, 0.09)'
    }
  },
  blue: {
    dark: {
      '--accent': '#3b82f6',
      '--accent-text': '#93c5fd',
      '--accent-soft': 'rgba(59, 130, 246, 0.14)'
    },
    light: {
      '--accent': '#2563eb',
      '--accent-text': '#2563eb',
      '--accent-soft': 'rgba(37, 99, 235, 0.09)'
    }
  },
  green: {
    dark: {
      '--accent': '#22c55e',
      '--accent-text': '#86efac',
      '--accent-soft': 'rgba(34, 197, 94, 0.14)'
    },
    light: {
      '--accent': '#16a34a',
      '--accent-text': '#16a34a',
      '--accent-soft': 'rgba(22, 163, 74, 0.09)'
    }
  },
  amber: {
    dark: {
      '--accent': '#f59e0b',
      '--accent-text': '#fcd34d',
      '--accent-soft': 'rgba(245, 158, 11, 0.14)'
    },
    light: {
      '--accent': '#d97706',
      '--accent-text': '#d97706',
      '--accent-soft': 'rgba(217, 119, 6, 0.09)'
    }
  },
  pink: {
    dark: {
      '--accent': '#ec4899',
      '--accent-text': '#f9a8d4',
      '--accent-soft': 'rgba(236, 72, 153, 0.14)'
    },
    light: {
      '--accent': '#db2777',
      '--accent-text': '#db2777',
      '--accent-soft': 'rgba(219, 39, 119, 0.09)'
    }
  }
}

export function accentVars(
  accent: AppearanceAccent,
  resolvedTheme: 'dark' | 'light'
): AccentCssVars {
  const palette = ACCENT_PALETTE[accent] ?? ACCENT_PALETTE.indigo
  return { ...palette[resolvedTheme] }
}

export function getCodeFontFamily(codeFont: AppearanceCodeFont): string {
  if (codeFont === 'system-mono') {
    return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
  }
  return '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
}

export function applyAppearance(
  root: HTMLElement,
  settings: AppearanceSettings,
  prefersDark?: boolean
): 'dark' | 'light' {
  const resolvedPrefersDark =
    prefersDark ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true)

  const resolvedTheme = resolveTheme(settings.theme, resolvedPrefersDark)
  root.dataset.theme = resolvedTheme
  if (root.ownerDocument?.body) {
    root.ownerDocument.body.dataset.theme = resolvedTheme
  }

  const vars = accentVars(settings.accent, resolvedTheme)
  for (const [prop, value] of Object.entries(vars)) {
    root.style.setProperty(prop, value)
  }

  root.style.setProperty('--code-font', getCodeFontFamily(settings.codeFont))
  root.style.setProperty('--code-font-size', `${settings.codeFontSize}px`)

  root.dataset.density = settings.density
  if (settings.density === 'compact') {
    root.style.setProperty('--row-h', '26px')
    root.style.setProperty('--row-gap', '1px')
  } else {
    root.style.setProperty('--row-h', '30px')
    root.style.setProperty('--row-gap', '2px')
  }

  if (settings.reduceMotion) {
    root.dataset.reduceMotion = 'true'
  } else {
    delete root.dataset.reduceMotion
  }

  return resolvedTheme
}
