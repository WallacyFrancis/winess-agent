import { SettingsSectionId } from '../../types'
import { isValidElectronAccelerator } from '../../../../shared/settings'

export interface SettingsNavItem {
  id: SettingsSectionId
  label: string
}

export interface SettingsNavGroup {
  id: 'app' | 'agents' | 'system'
  label: string
  items: SettingsNavItem[]
}

export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  {
    id: 'app',
    label: 'App',
    items: [
      { id: 'general', label: 'Geral' },
      { id: 'appearance', label: 'Aparência' }
    ]
  },
  {
    id: 'agents',
    label: 'Agentes',
    items: [
      { id: 'models', label: 'Modelos e provedores' },
      { id: 'permissions', label: 'Permissões' },
      { id: 'vault', label: 'Cofre' },
      { id: 'chat', label: 'Chat' }
    ]
  },
  {
    id: 'system',
    label: 'Sistema',
    items: [
      { id: 'notifications', label: 'Notificações' },
      { id: 'shortcuts', label: 'Atalhos' },
      { id: 'privacy', label: 'Dados e privacidade' },
      { id: 'about', label: 'Sobre' }
    ]
  }
]

export const SETTINGS_SECTION_LABELS: Record<SettingsSectionId, string> = {
  general: 'Geral',
  appearance: 'Aparência',
  models: 'Modelos e provedores',
  permissions: 'Permissões',
  vault: 'Cofre',
  chat: 'Chat',
  notifications: 'Notificações',
  shortcuts: 'Atalhos',
  privacy: 'Dados e privacidade',
  about: 'Sobre'
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function filterSettingsNav(
  query: string,
  groups: readonly SettingsNavGroup[] = SETTINGS_NAV_GROUPS
): SettingsNavGroup[] {
  const normalizedQuery = normalizeSearchText(query)
  if (!normalizedQuery) {
    return groups.map((group) => ({ ...group, items: [...group.items] }))
  }

  const filtered: SettingsNavGroup[] = []
  for (const group of groups) {
    const matchingItems = group.items.filter((item) =>
      normalizeSearchText(item.label).includes(normalizedQuery)
    )
    if (matchingItems.length > 0) {
      filtered.push({
        ...group,
        items: matchingItems
      })
    }
  }
  return filtered
}

export function formatHomePath(targetPath: string, homeDir: string): string {
  if (!targetPath) return ''
  if (!homeDir) return targetPath

  const trimmedHome =
    homeDir.length > 1 ? homeDir.replace(/[/\\]+$/, '') : homeDir

  if (targetPath === trimmedHome) {
    return '~'
  }

  if (
    targetPath.startsWith(`${trimmedHome}/`) ||
    targetPath.startsWith(`${trimmedHome}\\`)
  ) {
    return `~${targetPath.slice(trimmedHome.length)}`
  }

  return targetPath
}

function detectIsMac(platform?: string): boolean {
  if (typeof platform === 'string' && platform.length > 0) {
    return platform === 'darwin' || /mac/i.test(platform)
  }
  if (typeof navigator !== 'undefined') {
    const navPlatform = navigator.platform || navigator.userAgent || ''
    return /mac/i.test(navPlatform)
  }
  return false
}

export function acceleratorToKeys(accelerator: string, platform?: string): string[] {
  if (!accelerator || typeof accelerator !== 'string') return []
  const isMac = detectIsMac(platform)

  const parts = accelerator
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

  return parts.map((token) => {
    const lower = token.toLowerCase()
    switch (lower) {
      case 'commandorcontrol':
      case 'cmdorctrl':
        return isMac ? '⌘' : 'Ctrl'
      case 'command':
      case 'cmd':
        return isMac ? '⌘' : 'Super'
      case 'control':
      case 'ctrl':
        return 'Ctrl'
      case 'super':
      case 'meta':
        return isMac ? '⌘' : 'Super'
      case 'alt':
      case 'option':
        return isMac ? '⌥' : 'Alt'
      case 'altgr':
        return 'AltGr'
      case 'shift':
        return 'Shift'
      case 'space':
        return 'Space'
      case 'plus':
        return '+'
      case 'return':
      case 'enter':
        return 'Enter'
      case 'up':
        return '↑'
      case 'down':
        return '↓'
      case 'left':
        return '←'
      case 'right':
        return '→'
      case 'tab':
        return 'Tab'
      case 'backspace':
        return 'Backspace'
      case 'delete':
        return 'Delete'
      case 'insert':
        return 'Insert'
      case 'home':
        return 'Home'
      case 'end':
        return 'End'
      case 'pageup':
        return 'PageUp'
      case 'pagedown':
        return 'PageDown'
      default:
        if (/^f([1-9]|1\d|2[0-4])$/i.test(token)) {
          return token.toUpperCase()
        }
        if (/^[a-z]$/i.test(token)) {
          return token.toUpperCase()
        }
        return token
    }
  })
}

export interface KeyEventLike {
  key: string
  code?: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

const MODIFIER_ONLY_KEYS: ReadonlySet<string> = new Set([
  'control',
  'shift',
  'alt',
  'meta',
  'altgraph',
  'super',
  'os',
  'capslock',
  'numlock',
  'scrolllock'
])

const IGNORED_KEYS: ReadonlySet<string> = new Set([
  'escape',
  'esc',
  'dead',
  'unidentified',
  'process'
])

function resolveMainKeyFromEvent(e: KeyEventLike): string | null {
  const code = e.code || ''
  if (code) {
    const keyLetterMatch = /^Key([A-Z])$/.exec(code)
    if (keyLetterMatch) return keyLetterMatch[1]

    const digitMatch = /^Digit([0-9])$/.exec(code)
    if (digitMatch) return digitMatch[1]

    if (code === 'Space') return 'Space'
    if (code === 'NumpadAdd') return 'Plus'

    if (/^F([1-9]|1\d|2[0-4])$/.test(code)) {
      return code
    }
  }

  const key = e.key || ''
  if (!key) return null

  const lower = key.toLowerCase()
  if (key === ' ' || lower === 'space' || lower === 'spacebar') return 'Space'
  if (key === '+') return 'Plus'
  if (lower === 'arrowup' || lower === 'up') return 'Up'
  if (lower === 'arrowdown' || lower === 'down') return 'Down'
  if (lower === 'arrowleft' || lower === 'left') return 'Left'
  if (lower === 'arrowright' || lower === 'right') return 'Right'
  if (lower === 'enter' || lower === 'return') return 'Return'
  if (lower === 'tab') return 'Tab'
  if (lower === 'backspace') return 'Backspace'
  if (lower === 'delete') return 'Delete'
  if (lower === 'insert') return 'Insert'
  if (lower === 'home') return 'Home'
  if (lower === 'end') return 'End'
  if (lower === 'pageup') return 'PageUp'
  if (lower === 'pagedown') return 'PageDown'

  if (/^f([1-9]|1\d|2[0-4])$/i.test(key)) {
    return key.toUpperCase()
  }

  if (/^[a-z]$/i.test(key)) {
    return key.toUpperCase()
  }

  if (/^[0-9]$/.test(key)) {
    return key
  }

  if (key.length === 1) {
    const charCode = key.charCodeAt(0)
    if (charCode >= 33 && charCode <= 126 && key !== '+') {
      return key
    }
  }

  return null
}

export function keyEventToAccelerator(e: KeyEventLike, platform?: string): string | null {
  const key = e.key || ''
  const lowerKey = key.toLowerCase()

  if (!key || MODIFIER_ONLY_KEYS.has(lowerKey) || IGNORED_KEYS.has(lowerKey)) {
    return null
  }

  const hasModifier = Boolean(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)
  if (!hasModifier) {
    return null
  }

  const mainKey = resolveMainKeyFromEvent(e)
  if (!mainKey) {
    return null
  }

  const isMac = detectIsMac(platform)
  const modifiers: string[] = []

  if (isMac) {
    if (e.metaKey) modifiers.push('CommandOrControl')
    if (e.ctrlKey) modifiers.push('Control')
  } else {
    if (e.ctrlKey) modifiers.push('CommandOrControl')
    if (e.metaKey) modifiers.push('Super')
  }

  if (e.altKey) modifiers.push('Alt')
  if (e.shiftKey) modifiers.push('Shift')

  if (modifiers.length === 0) {
    return null
  }

  const accelerator = [...modifiers, mainKey].join('+')
  return isValidElectronAccelerator(accelerator) ? accelerator : null
}
