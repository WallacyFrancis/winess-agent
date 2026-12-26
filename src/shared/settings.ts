import {
  AgentId,
  AgentPermissionsOverride,
  AgentProfile,
  EffectivePermissions,
  PermissionAction,
  PermissionActionId,
  PermissionActionsMap,
  PermissionLevel,
  PermissionPresetLevel,
  PermissionsSettings,
  PermissionsSettingsUpdatePatch,
  AppearanceAccent,
  AppearanceCodeFont,
  AppearanceCodeFontSize,
  AppearanceDensity,
  AppearanceFontSize,
  AppearanceSettings,
  AppearanceTheme,
  GeneralSettings,
  ModelsSettings,
  ModelsSettingsUpdatePatch,
  ChatSendKey,
  ChatContextMessagesCount,
  ChatSettings,
  ChatSettingsUpdatePatch,
  NotificationChatMinDurationSec,
  NotificationPauseMode,
  NotificationRoutineFilter,
  NotificationToastDuration,
  NotificationsSettings,
  NotificationsSettingsUpdatePatch,
  ShortcutActionId,
  ShortcutOverrideValue,
  ShortcutsSettings,
  ShortcutsSettingsUpdatePatch
} from '../renderer/src/types'
import {
  ActiveAgentId,
  buildNormalizedPriorityOrder,
  DEFAULT_AGENT_PRIORITY,
  isActiveAgentId,
  isRetiredProvider,
  RETIRED_KIMIKA_ERROR_MESSAGE
} from './agents'
import { formatVaultRef, parseVaultRef } from './vault'

export const DEFAULT_GLOBAL_SHORTCUT = 'CommandOrControl+Shift+Space'

export const GENERAL_SETTINGS_KEYS = [
  'language',
  'defaultProjectsDir',
  'openAtLogin',
  'startMinimized',
  'closeToTray',
  'globalShortcut',
  'onOpen',
  'confirmQuitWithRunningAgents'
] as const

export type GeneralSettingsKey = (typeof GENERAL_SETTINGS_KEYS)[number]

const GENERAL_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(GENERAL_SETTINGS_KEYS)

const FORBIDDEN_OBJECT_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype'
])

const VALID_ACCELERATOR_MODIFIERS: ReadonlySet<string> = new Set([
  'command',
  'cmd',
  'control',
  'ctrl',
  'commandorcontrol',
  'cmdorctrl',
  'alt',
  'option',
  'altgr',
  'shift',
  'super',
  'meta'
])

const VALID_ACCELERATOR_NAMED_KEYS: ReadonlySet<string> = new Set([
  'plus',
  'space',
  'tab',
  'capslock',
  'numlock',
  'scrolllock',
  'backspace',
  'delete',
  'insert',
  'return',
  'enter',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  'escape',
  'esc',
  'volumeup',
  'volumedown',
  'volumemute',
  'medianexttrack',
  'mediaprevioustrack',
  'mediastop',
  'mediaplaypause',
  'printscreen',
  'num0',
  'num1',
  'num2',
  'num3',
  'num4',
  'num5',
  'num6',
  'num7',
  'num8',
  'num9',
  'numdec',
  'numadd',
  'numsub',
  'nummult',
  'numdiv'
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isValidAcceleratorMainKey(token: string): boolean {
  if (!token || /\s/.test(token)) return false
  const lower = token.toLowerCase()
  if (VALID_ACCELERATOR_MODIFIERS.has(lower)) return false
  if (VALID_ACCELERATOR_NAMED_KEYS.has(lower)) return true
  if (/^f([1-9]|1\d|2[0-4])$/i.test(token)) return true
  // Single printable ASCII character (excluding '+' which must be 'Plus' and whitespace)
  if (token.length === 1) {
    const code = token.charCodeAt(0)
    return code >= 33 && code <= 126 && token !== '+'
  }
  return false
}

export function isValidElectronAccelerator(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed !== value) return false

  const parts = trimmed.split('+')
  if (parts.length < 2) return false
  if (parts.some((p) => p.length === 0)) return false

  const modifiers = parts.slice(0, -1)
  const mainKey = parts[parts.length - 1]

  const seenModifiers = new Set<string>()
  for (const mod of modifiers) {
    const lower = mod.toLowerCase()
    if (!VALID_ACCELERATOR_MODIFIERS.has(lower)) {
      return false
    }
    if (seenModifiers.has(lower)) {
      return false
    }
    seenModifiers.add(lower)
  }

  return isValidAcceleratorMainKey(mainKey)
}

export function normalizeGeneralSettingsWithFallback(
  raw: unknown,
  fallbackProjectsDir: string
): GeneralSettings {
  const safeFallbackDir =
    typeof fallbackProjectsDir === 'string' && fallbackProjectsDir.trim().length > 0
      ? fallbackProjectsDir.trim()
      : ''

  if (!isPlainObject(raw)) {
    return {
      language: 'pt-BR',
      defaultProjectsDir: safeFallbackDir,
      openAtLogin: true,
      startMinimized: false,
      closeToTray: true,
      globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
      onOpen: 'resume',
      confirmQuitWithRunningAgents: true
    }
  }

  const language: 'pt-BR' = raw.language === 'pt-BR' ? 'pt-BR' : 'pt-BR'

  const defaultProjectsDir =
    typeof raw.defaultProjectsDir === 'string' && raw.defaultProjectsDir.trim().length > 0
      ? raw.defaultProjectsDir.trim()
      : safeFallbackDir

  const openAtLogin = typeof raw.openAtLogin === 'boolean' ? raw.openAtLogin : true
  const startMinimized = typeof raw.startMinimized === 'boolean' ? raw.startMinimized : false
  const closeToTray = typeof raw.closeToTray === 'boolean' ? raw.closeToTray : true

  const globalShortcut = isValidElectronAccelerator(raw.globalShortcut)
    ? raw.globalShortcut
    : DEFAULT_GLOBAL_SHORTCUT

  const onOpen: 'resume' | 'new-chat' =
    raw.onOpen === 'resume' || raw.onOpen === 'new-chat' ? raw.onOpen : 'resume'

  const confirmQuitWithRunningAgents =
    typeof raw.confirmQuitWithRunningAgents === 'boolean'
      ? raw.confirmQuitWithRunningAgents
      : true

  return {
    language,
    defaultProjectsDir,
    openAtLogin,
    startMinimized,
    closeToTray,
    globalShortcut,
    onOpen,
    confirmQuitWithRunningAgents
  }
}

export function areGeneralSettingsEqual(raw: unknown, normalized: GeneralSettings): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== GENERAL_SETTINGS_KEYS.length) return false
  for (const key of GENERAL_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
    if (raw[key] !== normalized[key]) return false
  }
  return true
}

export interface ValidateGeneralSettingsPatchOptions {
  forbidProjectsDir?: boolean
}

export function validateGeneralSettingsPatch(
  patch: unknown,
  options?: ValidateGeneralSettingsPatchOptions
): Partial<GeneralSettings> {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid settings patch: expected a plain object.')
  }

  const result: Partial<GeneralSettings> = {}
  const keys = Object.keys(patch)

  for (const key of keys) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !GENERAL_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown setting key: "${key}".`)
    }

    if (options?.forbidProjectsDir && key === 'defaultProjectsDir') {
      throw new Error(
        'Cannot update "defaultProjectsDir" directly; use the native directory picker.'
      )
    }

    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for setting "${key}": value cannot be undefined.`)
    }

    switch (key as GeneralSettingsKey) {
      case 'language':
        if (value !== 'pt-BR') {
          throw new Error('Invalid value for "language": only "pt-BR" is supported.')
        }
        result.language = value
        break

      case 'defaultProjectsDir':
        if (typeof value !== 'string' || value.trim().length === 0) {
          throw new Error('Invalid value for "defaultProjectsDir": expected a non-empty string.')
        }
        result.defaultProjectsDir = value.trim()
        break

      case 'openAtLogin':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "openAtLogin": expected a boolean.')
        }
        result.openAtLogin = value
        break

      case 'startMinimized':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "startMinimized": expected a boolean.')
        }
        result.startMinimized = value
        break

      case 'closeToTray':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "closeToTray": expected a boolean.')
        }
        result.closeToTray = value
        break

      case 'globalShortcut':
        if (!isValidElectronAccelerator(value)) {
          throw new Error(
            'Invalid value for "globalShortcut": expected a valid Electron accelerator with at least one modifier.'
          )
        }
        result.globalShortcut = value
        break

      case 'onOpen':
        if (value !== 'resume' && value !== 'new-chat') {
          throw new Error('Invalid value for "onOpen": expected "resume" or "new-chat".')
        }
        result.onOpen = value
        break

      case 'confirmQuitWithRunningAgents':
        if (typeof value !== 'boolean') {
          throw new Error(
            'Invalid value for "confirmQuitWithRunningAgents": expected a boolean.'
          )
        }
        result.confirmQuitWithRunningAgents = value
        break
    }
  }

  return result
}


// ---------------------------------------------------------------------------
// Appearance Settings
// ---------------------------------------------------------------------------

export const APPEARANCE_SETTINGS_KEYS = [
  'theme',
  'accent',
  'fontSize',
  'codeFont',
  'codeFontSize',
  'density',
  'reduceMotion',
  'startSidebarCollapsed'
] as const

export type AppearanceSettingsKey = (typeof APPEARANCE_SETTINGS_KEYS)[number]

const APPEARANCE_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(APPEARANCE_SETTINGS_KEYS)

const VALID_APPEARANCE_THEMES: ReadonlySet<string> = new Set<AppearanceTheme>([
  'dark',
  'light',
  'system'
])

const VALID_APPEARANCE_ACCENTS: ReadonlySet<string> = new Set<AppearanceAccent>([
  'indigo',
  'violet',
  'blue',
  'green',
  'amber',
  'pink'
])

const VALID_APPEARANCE_FONT_SIZES: ReadonlySet<string> = new Set<AppearanceFontSize>([
  'small',
  'default',
  'large'
])

const VALID_APPEARANCE_CODE_FONTS: ReadonlySet<string> = new Set<AppearanceCodeFont>([
  'jetbrains-mono',
  'system-mono'
])

const VALID_APPEARANCE_CODE_FONT_SIZES: ReadonlySet<number> = new Set<AppearanceCodeFontSize>([
  12,
  13,
  14
])

const VALID_APPEARANCE_DENSITIES: ReadonlySet<string> = new Set<AppearanceDensity>([
  'comfortable',
  'compact'
])

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  theme: 'dark',
  accent: 'indigo',
  fontSize: 'default',
  codeFont: 'jetbrains-mono',
  codeFontSize: 13,
  density: 'comfortable',
  reduceMotion: false,
  startSidebarCollapsed: false
}

export const APPEARANCE_ZOOM_FACTORS: Record<AppearanceFontSize, number> = {
  small: 0.92,
  default: 1,
  large: 1.08
}

export const WINDOW_BACKGROUND_COLORS: Record<'dark' | 'light', string> = {
  dark: '#0c0c0e',
  light: '#ffffff'
}

export function isAppearanceAccent(value: unknown): value is AppearanceAccent {
  return typeof value === 'string' && VALID_APPEARANCE_ACCENTS.has(value)
}

export function resolveTheme(theme: AppearanceTheme, prefersDark: boolean): 'dark' | 'light' {
  if (theme === 'dark') return 'dark'
  if (theme === 'light') return 'light'
  return prefersDark ? 'dark' : 'light'
}

export function getZoomFactorForFontSize(fontSize: AppearanceFontSize): number {
  return APPEARANCE_ZOOM_FACTORS[fontSize] ?? 1
}

export function getWindowBackgroundColor(resolvedTheme: 'dark' | 'light'): string {
  return WINDOW_BACKGROUND_COLORS[resolvedTheme]
}

export function normalizeAppearanceSettings(raw: unknown): AppearanceSettings {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_APPEARANCE_SETTINGS }
  }

  const theme: AppearanceTheme =
    typeof raw.theme === 'string' && VALID_APPEARANCE_THEMES.has(raw.theme)
      ? (raw.theme as AppearanceTheme)
      : DEFAULT_APPEARANCE_SETTINGS.theme

  const accent: AppearanceAccent = isAppearanceAccent(raw.accent)
    ? raw.accent
    : DEFAULT_APPEARANCE_SETTINGS.accent

  const fontSize: AppearanceFontSize =
    typeof raw.fontSize === 'string' && VALID_APPEARANCE_FONT_SIZES.has(raw.fontSize)
      ? (raw.fontSize as AppearanceFontSize)
      : DEFAULT_APPEARANCE_SETTINGS.fontSize

  const codeFont: AppearanceCodeFont =
    typeof raw.codeFont === 'string' && VALID_APPEARANCE_CODE_FONTS.has(raw.codeFont)
      ? (raw.codeFont as AppearanceCodeFont)
      : DEFAULT_APPEARANCE_SETTINGS.codeFont

  const codeFontSize: AppearanceCodeFontSize =
    typeof raw.codeFontSize === 'number' && VALID_APPEARANCE_CODE_FONT_SIZES.has(raw.codeFontSize)
      ? (raw.codeFontSize as AppearanceCodeFontSize)
      : DEFAULT_APPEARANCE_SETTINGS.codeFontSize

  const density: AppearanceDensity =
    typeof raw.density === 'string' && VALID_APPEARANCE_DENSITIES.has(raw.density)
      ? (raw.density as AppearanceDensity)
      : DEFAULT_APPEARANCE_SETTINGS.density

  const reduceMotion =
    typeof raw.reduceMotion === 'boolean'
      ? raw.reduceMotion
      : DEFAULT_APPEARANCE_SETTINGS.reduceMotion

  const startSidebarCollapsed =
    typeof raw.startSidebarCollapsed === 'boolean'
      ? raw.startSidebarCollapsed
      : DEFAULT_APPEARANCE_SETTINGS.startSidebarCollapsed

  return {
    theme,
    accent,
    fontSize,
    codeFont,
    codeFontSize,
    density,
    reduceMotion,
    startSidebarCollapsed
  }
}

export function areAppearanceSettingsEqual(
  raw: unknown,
  normalized: AppearanceSettings
): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== APPEARANCE_SETTINGS_KEYS.length) return false
  for (const key of APPEARANCE_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
    if (raw[key] !== normalized[key]) return false
  }
  return true
}

export function validateAppearanceSettingsPatch(patch: unknown): Partial<AppearanceSettings> {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid appearance settings patch: expected a plain object.')
  }

  const result: Partial<AppearanceSettings> = {}
  const keys = Object.keys(patch)

  for (const key of keys) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !APPEARANCE_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown appearance setting key: "${key}".`)
    }

    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for appearance setting "${key}": value cannot be undefined.`)
    }

    switch (key as AppearanceSettingsKey) {
      case 'theme':
        if (typeof value !== 'string' || !VALID_APPEARANCE_THEMES.has(value)) {
          throw new Error('Invalid value for "theme": expected "dark", "light", or "system".')
        }
        result.theme = value as AppearanceTheme
        break

      case 'accent':
        if (!isAppearanceAccent(value)) {
          throw new Error(
            'Invalid value for "accent": expected "indigo", "violet", "blue", "green", "amber", or "pink".'
          )
        }
        result.accent = value
        break

      case 'fontSize':
        if (typeof value !== 'string' || !VALID_APPEARANCE_FONT_SIZES.has(value)) {
          throw new Error('Invalid value for "fontSize": expected "small", "default", or "large".')
        }
        result.fontSize = value as AppearanceFontSize
        break

      case 'codeFont':
        if (typeof value !== 'string' || !VALID_APPEARANCE_CODE_FONTS.has(value)) {
          throw new Error(
            'Invalid value for "codeFont": expected "jetbrains-mono" or "system-mono".'
          )
        }
        result.codeFont = value as AppearanceCodeFont
        break

      case 'codeFontSize':
        if (typeof value !== 'number' || !VALID_APPEARANCE_CODE_FONT_SIZES.has(value)) {
          throw new Error('Invalid value for "codeFontSize": expected 12, 13, or 14.')
        }
        result.codeFontSize = value as AppearanceCodeFontSize
        break

      case 'density':
        if (typeof value !== 'string' || !VALID_APPEARANCE_DENSITIES.has(value)) {
          throw new Error('Invalid value for "density": expected "comfortable" or "compact".')
        }
        result.density = value as AppearanceDensity
        break

      case 'reduceMotion':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "reduceMotion": expected a boolean.')
        }
        result.reduceMotion = value
        break

      case 'startSidebarCollapsed':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "startSidebarCollapsed": expected a boolean.')
        }
        result.startSidebarCollapsed = value
        break
    }
  }

  return result
}


// ---------------------------------------------------------------------------
// Models & Providers Settings
// ---------------------------------------------------------------------------

export const MODELS_SETTINGS_KEYS = [
  'enabledAgents',
  'agentPriority',
  'selectedModels',
  'hiddenModels',
  'providerSecretRefs'
] as const

export type ModelsSettingsKey = (typeof MODELS_SETTINGS_KEYS)[number]

const MODELS_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(MODELS_SETTINGS_KEYS)

export const DEFAULT_MODELS_SETTINGS: ModelsSettings = {
  enabledAgents: [],
  agentPriority: [...DEFAULT_AGENT_PRIORITY],
  selectedModels: {},
  hiddenModels: {},
  providerSecretRefs: {}
}

export function normalizeModelsSettings(config: unknown): ModelsSettings {
  if (!isPlainObject(config)) {
    return {
      enabledAgents: [],
      agentPriority: [...DEFAULT_AGENT_PRIORITY],
      selectedModels: {},
      hiddenModels: {},
      providerSecretRefs: {}
    }
  }

  const enabledAgents: AgentId[] = []
  const seenEnabled = new Set<ActiveAgentId>()
  if (Array.isArray(config.enabledAgents)) {
    for (const item of config.enabledAgents) {
      if (isActiveAgentId(item) && !seenEnabled.has(item)) {
        seenEnabled.add(item)
        enabledAgents.push(item)
      }
    }
  }

  const agentPriority = buildNormalizedPriorityOrder(
    Array.isArray(config.agentPriority) ? (config.agentPriority as AgentId[]) : null
  )

  const selectedModels: Partial<Record<AgentId, string>> = {}
  if (isPlainObject(config.selectedModels)) {
    for (const [key, val] of Object.entries(config.selectedModels)) {
      if (!isActiveAgentId(key) || typeof val !== 'string') {
        continue
      }
      const trimmed = val.trim()
      selectedModels[key] = trimmed === 'default' ? '' : trimmed
    }
  }

  const hiddenModels: Partial<Record<AgentId, string[]>> = {}
  if (isPlainObject(config.hiddenModels)) {
    for (const [key, list] of Object.entries(config.hiddenModels)) {
      if (!isActiveAgentId(key) || !Array.isArray(list)) {
        continue
      }
      const normalizedList: string[] = []
      const seenModels = new Set<string>()
      for (const item of list) {
        if (typeof item !== 'string') continue
        const trimmed = item.trim()
        if (!trimmed || seenModels.has(trimmed)) continue
        seenModels.add(trimmed)
        normalizedList.push(trimmed)
      }
      if (normalizedList.length > 0) {
        hiddenModels[key] = normalizedList
      }
    }
  }

  const providerSecretRefs: Partial<Record<AgentId, string>> = {}
  if (isPlainObject(config.providerSecretRefs)) {
    for (const [key, val] of Object.entries(config.providerSecretRefs)) {
      if (!isActiveAgentId(key) || typeof val !== 'string') {
        continue
      }
      const slug = parseVaultRef(val)
      if (slug) {
        providerSecretRefs[key] = formatVaultRef(slug)
      }
    }
  }

  return {
    enabledAgents,
    agentPriority,
    selectedModels,
    hiddenModels,
    providerSecretRefs
  }
}

export function validateModelsSettingsPatch(patch: unknown): ModelsSettingsUpdatePatch {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid models settings patch: expected a plain object.')
  }

  const result: ModelsSettingsUpdatePatch = {}
  const keys = Object.keys(patch)

  for (const key of keys) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !MODELS_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown models setting key: "${key}".`)
    }

    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for models setting "${key}": value cannot be undefined.`)
    }

    switch (key as ModelsSettingsKey) {
      case 'enabledAgents': {
        if (!Array.isArray(value)) {
          throw new Error('Invalid value for "enabledAgents": expected an array of agent IDs.')
        }
        const seen = new Set<ActiveAgentId>()
        const validated: AgentId[] = []
        for (const item of value) {
          if (typeof item !== 'string') {
            throw new Error('Invalid value in "enabledAgents": expected string agent IDs.')
          }
          if (isRetiredProvider(item)) {
            throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
          }
          if (!isActiveAgentId(item)) {
            throw new Error(`Invalid value in "enabledAgents": unknown agent ID "${item}".`)
          }
          if (!seen.has(item)) {
            seen.add(item)
            validated.push(item)
          }
        }
        result.enabledAgents = validated
        break
      }

      case 'agentPriority': {
        if (!Array.isArray(value)) {
          throw new Error('Invalid value for "agentPriority": expected an array of agent IDs.')
        }
        const seen = new Set<ActiveAgentId>()
        const validatedItems: ActiveAgentId[] = []
        for (const item of value) {
          if (typeof item !== 'string') {
            throw new Error('Invalid value in "agentPriority": expected string agent IDs.')
          }
          if (isRetiredProvider(item)) {
            throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
          }
          if (!isActiveAgentId(item)) {
            throw new Error(`Invalid value in "agentPriority": unknown agent ID "${item}".`)
          }
          if (seen.has(item)) {
            throw new Error(`Invalid value in "agentPriority": duplicate agent ID "${item}".`)
          }
          seen.add(item)
          validatedItems.push(item)
        }
        result.agentPriority = buildNormalizedPriorityOrder(validatedItems)
        break
      }

      case 'selectedModels': {
        if (!isPlainObject(value)) {
          throw new Error('Invalid value for "selectedModels": expected a plain object.')
        }
        const nextSelected: Partial<Record<AgentId, string>> = {}
        for (const agentKey of Object.keys(value)) {
          if (FORBIDDEN_OBJECT_KEYS.has(agentKey)) {
            throw new Error(`Invalid value in "selectedModels": forbidden key "${agentKey}".`)
          }
          if (isRetiredProvider(agentKey)) {
            throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
          }
          if (!isActiveAgentId(agentKey)) {
            throw new Error(`Invalid value in "selectedModels": unknown agent ID "${agentKey}".`)
          }
          const modelVal = value[agentKey]
          if (typeof modelVal !== 'string') {
            throw new Error(`Invalid value for "selectedModels.${agentKey}": expected a string.`)
          }
          if (modelVal.length > 0 && modelVal.trim().length === 0) {
            throw new Error(
              `Invalid value for "selectedModels.${agentKey}": model ID cannot be whitespace only.`
            )
          }
          const trimmed = modelVal.trim()
          nextSelected[agentKey] = trimmed === 'default' ? '' : trimmed
        }
        result.selectedModels = nextSelected
        break
      }

      case 'hiddenModels': {
        if (!isPlainObject(value)) {
          throw new Error('Invalid value for "hiddenModels": expected a plain object.')
        }
        const nextHidden: Partial<Record<AgentId, string[]>> = {}
        for (const agentKey of Object.keys(value)) {
          if (FORBIDDEN_OBJECT_KEYS.has(agentKey)) {
            throw new Error(`Invalid value in "hiddenModels": forbidden key "${agentKey}".`)
          }
          if (isRetiredProvider(agentKey)) {
            throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
          }
          if (!isActiveAgentId(agentKey)) {
            throw new Error(`Invalid value in "hiddenModels": unknown agent ID "${agentKey}".`)
          }
          const list = value[agentKey]
          if (!Array.isArray(list)) {
            throw new Error(
              `Invalid value for "hiddenModels.${agentKey}": expected an array of model IDs.`
            )
          }
          const deduplicated: string[] = []
          const seenModels = new Set<string>()
          for (const item of list) {
            if (typeof item !== 'string' || item.trim().length === 0) {
              throw new Error(
                `Invalid value in "hiddenModels.${agentKey}": expected non-empty string model IDs.`
              )
            }
            const trimmed = item.trim()
            if (!seenModels.has(trimmed)) {
              seenModels.add(trimmed)
              deduplicated.push(trimmed)
            }
          }
          nextHidden[agentKey] = deduplicated
        }
        result.hiddenModels = nextHidden
        break
      }

      case 'providerSecretRefs': {
        if (!isPlainObject(value)) {
          throw new Error('Invalid value for "providerSecretRefs": expected a plain object.')
        }
        const nextRefs: Partial<Record<AgentId, string>> = {}
        for (const agentKey of Object.keys(value)) {
          if (FORBIDDEN_OBJECT_KEYS.has(agentKey)) {
            throw new Error(`Invalid value in "providerSecretRefs": forbidden key "${agentKey}".`)
          }
          if (isRetiredProvider(agentKey)) {
            throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
          }
          if (!isActiveAgentId(agentKey)) {
            throw new Error(`Invalid value in "providerSecretRefs": unknown agent ID "${agentKey}".`)
          }
          const refVal = value[agentKey]
          if (typeof refVal !== 'string') {
            throw new Error(
              `Invalid value for "providerSecretRefs.${agentKey}": expected a string.`
            )
          }
          const trimmed = refVal.trim()
          if (!trimmed) {
            nextRefs[agentKey] = ''
            continue
          }
          const slug = parseVaultRef(trimmed)
          if (!slug) {
            throw new Error(
              `Invalid value for "providerSecretRefs.${agentKey}": expected a valid {{cofre:slug}} reference.`
            )
          }
          nextRefs[agentKey] = formatVaultRef(slug)
        }
        result.providerSecretRefs = nextRefs
        break
      }
    }
  }

  return result
}



// ---------------------------------------------------------------------------
// Permissions Settings
// ---------------------------------------------------------------------------

export const PERMISSION_ACTION_IDS = [
  'readFiles',
  'writeFiles',
  'deleteFiles',
  'executeCommands',
  'webAccess',
  'usePlugins',
  'useVault'
] as const

export const PERMISSIONS_SETTINGS_KEYS = [
  'level',
  'actions',
  'restrictToProject',
  'allowedCommands',
  'blockedCommands'
] as const

export const MAX_COMMAND_PREFIX_LENGTH = 120
export const MAX_COMMAND_LIST_SIZE = 100

export const DEFAULT_ALLOWED_COMMANDS = ['git status', 'npm test', 'ls'] as const
export const DEFAULT_BLOCKED_COMMANDS = ['rm -rf', 'git push --force', 'sudo'] as const

const PERMISSIONS_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(PERMISSIONS_SETTINGS_KEYS)
const PERMISSION_ACTION_ID_SET: ReadonlySet<string> = new Set<string>(PERMISSION_ACTION_IDS)
const VALID_PERMISSION_ACTIONS: ReadonlySet<string> = new Set<PermissionAction>([
  'allow',
  'ask',
  'deny'
])
const VALID_PERMISSION_PRESETS: ReadonlySet<string> = new Set<PermissionPresetLevel>([
  'always-ask',
  'balanced',
  'automatic'
])
const VALID_PERMISSION_LEVELS: ReadonlySet<string> = new Set<PermissionLevel>([
  'always-ask',
  'balanced',
  'automatic',
  'custom'
])
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/

export const PERMISSION_LEVEL_PRESETS: Record<PermissionPresetLevel, PermissionActionsMap> = {
  'always-ask': {
    readFiles: 'allow',
    writeFiles: 'ask',
    deleteFiles: 'ask',
    executeCommands: 'ask',
    webAccess: 'ask',
    usePlugins: 'ask',
    useVault: 'ask'
  },
  balanced: {
    readFiles: 'allow',
    writeFiles: 'ask',
    deleteFiles: 'ask',
    executeCommands: 'ask',
    webAccess: 'allow',
    usePlugins: 'ask',
    useVault: 'ask'
  },
  automatic: {
    readFiles: 'allow',
    writeFiles: 'allow',
    deleteFiles: 'allow',
    executeCommands: 'allow',
    webAccess: 'allow',
    usePlugins: 'allow',
    useVault: 'ask'
  }
}

export const DEFAULT_PERMISSIONS_SETTINGS: PermissionsSettings = {
  level: 'balanced',
  actions: { ...PERMISSION_LEVEL_PRESETS.balanced },
  restrictToProject: true,
  allowedCommands: [...DEFAULT_ALLOWED_COMMANDS],
  blockedCommands: [...DEFAULT_BLOCKED_COMMANDS]
}

function clonePermissionsSettings(value: PermissionsSettings): PermissionsSettings {
  return {
    level: value.level,
    actions: { ...value.actions },
    restrictToProject: value.restrictToProject,
    allowedCommands: [...value.allowedCommands],
    blockedCommands: [...value.blockedCommands]
  }
}

/** Remove espaços nas pontas e colapsa espaços/tabs internos contíguos. */
export function normalizeCommandPrefix(value: string): string {
  return value.trim().replace(/[ \t]+/g, ' ')
}

export function isPermissionAction(value: unknown): value is PermissionAction {
  return typeof value === 'string' && VALID_PERMISSION_ACTIONS.has(value)
}

export function isPermissionPresetLevel(value: unknown): value is PermissionPresetLevel {
  return typeof value === 'string' && VALID_PERMISSION_PRESETS.has(value)
}

/** Retorna o preset cujas 7 ações coincidem exatamente com `actions`, ou null. */
export function detectMatchingPresetLevel(
  actions: PermissionActionsMap
): PermissionPresetLevel | null {
  for (const preset of Object.keys(PERMISSION_LEVEL_PRESETS) as PermissionPresetLevel[]) {
    const presetActions = PERMISSION_LEVEL_PRESETS[preset]
    if (PERMISSION_ACTION_IDS.every((id) => actions[id] === presetActions[id])) return preset
  }
  return null
}

/** Sanitiza silenciosamente uma lista de prefixos (usado na normalização tolerante). */
function sanitizeCommandListLenient(raw: unknown[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const normalized = normalizeCommandPrefix(item)
    if (
      normalized.length < 1 ||
      normalized.length > MAX_COMMAND_PREFIX_LENGTH ||
      CONTROL_CHARS_RE.test(normalized)
    ) {
      continue
    }
    if (seen.has(normalized)) continue
    seen.add(normalized)
    out.push(normalized)
    if (out.length >= MAX_COMMAND_LIST_SIZE) break
  }
  return out
}

function readActionsOverlay(
  base: PermissionActionsMap,
  rawActions: unknown
): PermissionActionsMap {
  const actions: PermissionActionsMap = { ...base }
  if (isPlainObject(rawActions)) {
    for (const id of PERMISSION_ACTION_IDS) {
      if (!Object.prototype.hasOwnProperty.call(rawActions, id)) continue
      const value = rawActions[id]
      if (isPermissionAction(value)) actions[id] = value
    }
  }
  return actions
}

export function normalizePermissionsSettings(raw: unknown): PermissionsSettings {
  if (!isPlainObject(raw)) return clonePermissionsSettings(DEFAULT_PERMISSIONS_SETTINGS)

  const baseActions = isPermissionPresetLevel(raw.level)
    ? PERMISSION_LEVEL_PRESETS[raw.level]
    : DEFAULT_PERMISSIONS_SETTINGS.actions
  const actions = readActionsOverlay(baseActions, raw.actions)
  const level: PermissionLevel = detectMatchingPresetLevel(actions) ?? 'custom'

  const blockedCommands = Array.isArray(raw.blockedCommands)
    ? sanitizeCommandListLenient(raw.blockedCommands)
    : [...DEFAULT_BLOCKED_COMMANDS]
  const allowedCommands = (
    Array.isArray(raw.allowedCommands)
      ? sanitizeCommandListLenient(raw.allowedCommands)
      : [...DEFAULT_ALLOWED_COMMANDS]
  ).filter((cmd) => !findCoveringBlockedPrefix(cmd, blockedCommands))

  return {
    level,
    actions,
    restrictToProject:
      typeof raw.restrictToProject === 'boolean' ? raw.restrictToProject : true,
    allowedCommands,
    blockedCommands
  }
}

function areStringArraysEqual(a: unknown, b: string[]): boolean {
  return Array.isArray(a) && a.length === b.length && a.every((item, i) => item === b[i])
}

export function arePermissionsSettingsEqual(
  raw: unknown,
  normalized: PermissionsSettings
): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== PERMISSIONS_SETTINGS_KEYS.length) return false
  for (const key of PERMISSIONS_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
  }
  if (raw.level !== normalized.level) return false
  if (raw.restrictToProject !== normalized.restrictToProject) return false
  if (!isPlainObject(raw.actions)) return false
  if (Object.keys(raw.actions).length !== PERMISSION_ACTION_IDS.length) return false
  for (const id of PERMISSION_ACTION_IDS) {
    if (raw.actions[id] !== normalized.actions[id]) return false
  }
  return (
    areStringArraysEqual(raw.allowedCommands, normalized.allowedCommands) &&
    areStringArraysEqual(raw.blockedCommands, normalized.blockedCommands)
  )
}

function validateCommandListPatch(value: unknown, key: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid value for "${key}": expected an array of strings.`)
  }
  if (value.length > MAX_COMMAND_LIST_SIZE) {
    throw new Error(`Invalid value for "${key}": at most ${MAX_COMMAND_LIST_SIZE} items.`)
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new Error(`Invalid value for "${key}": every item must be a string.`)
    }
    const normalized = normalizeCommandPrefix(item)
    if (normalized.length < 1 || normalized.length > MAX_COMMAND_PREFIX_LENGTH) {
      throw new Error(
        `Invalid value for "${key}": each command must have 1 to ${MAX_COMMAND_PREFIX_LENGTH} characters.`
      )
    }
    if (CONTROL_CHARS_RE.test(normalized)) {
      throw new Error(`Invalid value for "${key}": control characters are not allowed.`)
    }
    if (seen.has(normalized)) continue
    seen.add(normalized)
    out.push(normalized)
  }
  return out
}

function validateActionsPatch(value: unknown, label: string): Partial<PermissionActionsMap> {
  if (!isPlainObject(value) || Object.keys(value).length === 0) {
    throw new Error(`Invalid value for "${label}": expected a non-empty object.`)
  }
  const out: Partial<PermissionActionsMap> = {}
  for (const id of Object.keys(value)) {
    if (FORBIDDEN_OBJECT_KEYS.has(id) || !PERMISSION_ACTION_ID_SET.has(id)) {
      throw new Error(`Unknown permission action: "${id}".`)
    }
    const action = value[id]
    if (!isPermissionAction(action)) {
      throw new Error(`Invalid value for action "${id}": expected "allow", "ask", or "deny".`)
    }
    out[id as PermissionActionId] = action
  }
  return out
}

export function validatePermissionsSettingsPatch(patch: unknown): PermissionsSettingsUpdatePatch {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid permissions settings patch: expected a plain object.')
  }
  const result: PermissionsSettingsUpdatePatch = {}
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !PERMISSIONS_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown permissions setting key: "${key}".`)
    }
    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for permissions setting "${key}": value cannot be undefined.`)
    }
    switch (key) {
      case 'level':
        if (typeof value !== 'string' || !VALID_PERMISSION_LEVELS.has(value)) {
          throw new Error(
            'Invalid value for "level": expected "always-ask", "balanced", "automatic", or "custom".'
          )
        }
        result.level = value as PermissionLevel
        break
      case 'actions':
        result.actions = validateActionsPatch(value, 'actions')
        break
      case 'restrictToProject':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "restrictToProject": expected a boolean.')
        }
        result.restrictToProject = value
        break
      case 'allowedCommands':
        result.allowedCommands = validateCommandListPatch(value, 'allowedCommands')
        break
      case 'blockedCommands':
        result.blockedCommands = validateCommandListPatch(value, 'blockedCommands')
        break
    }
  }
  // Bloquear sempre prevalece: itens cobertos por qualquer prefixo bloqueado saem de allowedCommands.
  if (result.allowedCommands && result.blockedCommands) {
    result.allowedCommands = result.allowedCommands.filter(
      (cmd) => !findCoveringBlockedPrefix(cmd, result.blockedCommands!)
    )
  }
  return result
}


/**
 * Sanitiza o override de permissões de um AgentProfile. Retorna null quando
 * o override é vazio/inválido (agente herda 100% do padrão global).
 */
export function normalizeAgentPermissionsOverride(raw: unknown): AgentPermissionsOverride | null {
  if (!isPlainObject(raw)) return null
  const out: AgentPermissionsOverride = {}
  if (typeof raw.level === 'string' && VALID_PERMISSION_LEVELS.has(raw.level)) {
    out.level = raw.level as PermissionLevel
  }
  if (isPlainObject(raw.actions)) {
    const actions: Partial<PermissionActionsMap> = {}
    for (const id of PERMISSION_ACTION_IDS) {
      if (!Object.prototype.hasOwnProperty.call(raw.actions, id)) continue
      const value = raw.actions[id]
      if (isPermissionAction(value)) actions[id] = value
    }
    if (Object.keys(actions).length > 0) out.actions = actions
  }
  if (typeof raw.restrictToProject === 'boolean') out.restrictToProject = raw.restrictToProject
  if (Array.isArray(raw.allowedCommands)) {
    out.allowedCommands = sanitizeCommandListLenient(raw.allowedCommands)
  }
  if (Array.isArray(raw.blockedCommands)) {
    out.blockedCommands = sanitizeCommandListLenient(raw.blockedCommands)
  }
  return Object.keys(out).length > 0 ? out : null
}

/** Verifica se `command` é igual a `prefix` ou começa com `prefix + " "` (fronteira de palavra). */
export function matchesCommandPrefix(command: string, prefix: string): boolean {
  return command === prefix || command.startsWith(`${prefix} `)
}

/**
 * Retorna o primeiro prefixo em `blockedCommands` que cobre `command`,
 * ou null se nenhum prefixo bloqueado o cobrir.
 */
export function findCoveringBlockedPrefix(
  command: string,
  blockedCommands: readonly string[]
): string | null {
  for (const blocked of blockedCommands) {
    if (matchesCommandPrefix(command, blocked)) return blocked
  }
  return null
}

/**
 * Resolve as permissões efetivas: política global ⊕ override do agente, depois
 * os tetos legados (`mode`/`tools`) — bloquear sempre prevalece sobre permitir.
 */
export function resolveEffectivePermissions(
  globalSettings: PermissionsSettings,
  agent?: Pick<AgentProfile, 'mode' | 'tools' | 'permissions'> | null
): EffectivePermissions {
  const global = normalizePermissionsSettings(globalSettings)
  if (!agent) return { ...global, source: 'global' }

  const override = agent.permissions ? normalizeAgentPermissionsOverride(agent.permissions) : null

  let actions: PermissionActionsMap = { ...global.actions }
  let restrictToProject = global.restrictToProject
  let blockedCommands = [...global.blockedCommands]
  let allowedCommands = [...global.allowedCommands]

  if (override) {
    const base = isPermissionPresetLevel(override.level)
      ? PERMISSION_LEVEL_PRESETS[override.level]
      : global.actions
    actions = readActionsOverlay(base, override.actions)
    restrictToProject = override.restrictToProject ?? global.restrictToProject
    blockedCommands = Array.from(
      new Set([...global.blockedCommands, ...(override.blockedCommands ?? [])])
    )
    allowedCommands = [...(override.allowedCommands ?? global.allowedCommands)]
  } else if (agent.mode === 'auto') {
    // Modo 'auto' sem override é autorização explícita de autonomia (ex.: rotinas agendadas):
    // ações mutáveis em 'ask' passam a 'allow', mantendo 'deny' e listas globais.
    if (actions.writeFiles === 'ask') actions.writeFiles = 'allow'
    if (actions.deleteFiles === 'ask') actions.deleteFiles = 'allow'
    if (actions.executeCommands === 'ask') actions.executeCommands = 'allow'
  }

  // Teto legado: modo manual = somente leitura.
  if (agent.mode === 'manual') {
    actions.writeFiles = 'deny'
    actions.deleteFiles = 'deny'
    actions.executeCommands = 'deny'
  }
  const tools = Array.isArray(agent.tools) ? agent.tools : []
  if (!tools.includes('read_files')) actions.readFiles = 'deny'
  if (!tools.includes('write_files')) {
    actions.writeFiles = 'deny'
    actions.deleteFiles = 'deny'
  }
  if (!tools.includes('terminal')) actions.executeCommands = 'deny'
  // Decisão de produto: 'browser' ausente de DEFAULT_AGENT_TOOLS não bloqueia webAccess (segue global/override).
  if (!tools.includes('git') && !blockedCommands.includes('git')) {
    blockedCommands.push('git')
  }

  allowedCommands = allowedCommands.filter((cmd) => !findCoveringBlockedPrefix(cmd, blockedCommands))

  return {
    level: detectMatchingPresetLevel(actions) ?? 'custom',
    actions,
    restrictToProject,
    allowedCommands,
    blockedCommands,
    source: 'agent'
  }
}

export const CHAT_SETTINGS_KEYS = [
  'sendKey',
  'defaultMode',
  'manualAgentId',
  'manualModelId',
  'contextMessages',
  'includeMemory',
  'includeProjectSkills',
  'showMessageTimestamps',
  'wrapCodeBlocks',
  'showProviderInResponses'
] as const

export type ChatSettingsKey = (typeof CHAT_SETTINGS_KEYS)[number]

const CHAT_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(CHAT_SETTINGS_KEYS)

const VALID_CHAT_SEND_KEYS: ReadonlySet<string> = new Set<ChatSendKey>(['enter', 'ctrl-enter'])
const VALID_CHAT_DEFAULT_MODES: ReadonlySet<string> = new Set(['AUTO', 'MANUAL'])
const VALID_CHAT_CONTEXT_COUNTS: ReadonlySet<number> = new Set<ChatContextMessagesCount>([
  5, 10, 20, 50
])

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  sendKey: 'enter',
  defaultMode: 'AUTO',
  manualAgentId: 'codex',
  manualModelId: '',
  contextMessages: 10,
  includeMemory: true,
  includeProjectSkills: true,
  showMessageTimestamps: true,
  wrapCodeBlocks: true,
  showProviderInResponses: true
}

export function normalizeChatSettings(raw: unknown): ChatSettings {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_CHAT_SETTINGS }
  }

  const sendKey: ChatSendKey =
    typeof raw.sendKey === 'string' && VALID_CHAT_SEND_KEYS.has(raw.sendKey)
      ? (raw.sendKey as ChatSendKey)
      : DEFAULT_CHAT_SETTINGS.sendKey

  const defaultMode =
    typeof raw.defaultMode === 'string' && VALID_CHAT_DEFAULT_MODES.has(raw.defaultMode)
      ? (raw.defaultMode as ChatSettings['defaultMode'])
      : DEFAULT_CHAT_SETTINGS.defaultMode

  const manualAgentId: AgentId = isActiveAgentId(raw.manualAgentId)
    ? raw.manualAgentId
    : DEFAULT_CHAT_SETTINGS.manualAgentId

  const manualModelId =
    typeof raw.manualModelId === 'string' && !/[\r\n\0]/.test(raw.manualModelId)
      ? raw.manualModelId.trim().slice(0, 200)
      : DEFAULT_CHAT_SETTINGS.manualModelId

  const contextMessages: ChatContextMessagesCount =
    typeof raw.contextMessages === 'number' && VALID_CHAT_CONTEXT_COUNTS.has(raw.contextMessages)
      ? (raw.contextMessages as ChatContextMessagesCount)
      : DEFAULT_CHAT_SETTINGS.contextMessages

  const includeMemory =
    typeof raw.includeMemory === 'boolean'
      ? raw.includeMemory
      : DEFAULT_CHAT_SETTINGS.includeMemory

  const includeProjectSkills =
    typeof raw.includeProjectSkills === 'boolean'
      ? raw.includeProjectSkills
      : DEFAULT_CHAT_SETTINGS.includeProjectSkills

  const showMessageTimestamps =
    typeof raw.showMessageTimestamps === 'boolean'
      ? raw.showMessageTimestamps
      : DEFAULT_CHAT_SETTINGS.showMessageTimestamps

  const wrapCodeBlocks =
    typeof raw.wrapCodeBlocks === 'boolean'
      ? raw.wrapCodeBlocks
      : DEFAULT_CHAT_SETTINGS.wrapCodeBlocks

  const showProviderInResponses =
    typeof raw.showProviderInResponses === 'boolean'
      ? raw.showProviderInResponses
      : DEFAULT_CHAT_SETTINGS.showProviderInResponses

  return {
    sendKey,
    defaultMode,
    manualAgentId,
    manualModelId,
    contextMessages,
    includeMemory,
    includeProjectSkills,
    showMessageTimestamps,
    wrapCodeBlocks,
    showProviderInResponses
  }
}

export function areChatSettingsEqual(raw: unknown, normalized: ChatSettings): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== CHAT_SETTINGS_KEYS.length) return false
  for (const key of CHAT_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
    if (raw[key] !== normalized[key]) return false
  }
  return true
}

export function validateChatSettingsPatch(patch: unknown): ChatSettingsUpdatePatch {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid chat settings patch: expected a plain object.')
  }

  const result: ChatSettingsUpdatePatch = {}
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !CHAT_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown chat setting key: "${key}".`)
    }
    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for chat setting "${key}": value cannot be undefined.`)
    }

    switch (key) {
      case 'sendKey':
        if (typeof value !== 'string' || !VALID_CHAT_SEND_KEYS.has(value)) {
          throw new Error('Invalid value for "sendKey": expected "enter" or "ctrl-enter".')
        }
        result.sendKey = value as ChatSendKey
        break
      case 'defaultMode':
        if (typeof value !== 'string' || !VALID_CHAT_DEFAULT_MODES.has(value)) {
          throw new Error('Invalid value for "defaultMode": expected "AUTO" or "MANUAL".')
        }
        result.defaultMode = value as ChatSettings['defaultMode']
        break
      case 'manualAgentId':
        if (isRetiredProvider(value)) {
          throw new Error(RETIRED_KIMIKA_ERROR_MESSAGE)
        }
        if (!isActiveAgentId(value)) {
          throw new Error('Invalid value for "manualAgentId": expected an active provider id.')
        }
        result.manualAgentId = value
        break
      case 'manualModelId': {
        if (typeof value !== 'string' || /[\r\n\0]/.test(value)) {
          throw new Error('Invalid value for "manualModelId": expected a single-line string.')
        }
        const trimmed = value.trim()
        if (trimmed.length > 200) {
          throw new Error('Invalid value for "manualModelId": exceeds 200 characters.')
        }
        result.manualModelId = trimmed
        break
      }
      case 'contextMessages':
        if (typeof value !== 'number' || !VALID_CHAT_CONTEXT_COUNTS.has(value)) {
          throw new Error('Invalid value for "contextMessages": expected 5, 10, 20, or 50.')
        }
        result.contextMessages = value as ChatContextMessagesCount
        break
      case 'includeMemory':
      case 'includeProjectSkills':
      case 'showMessageTimestamps':
      case 'wrapCodeBlocks':
      case 'showProviderInResponses':
        if (typeof value !== 'boolean') {
          throw new Error(`Invalid value for "${key}": expected a boolean.`)
        }
        result[key] = value
        break
    }
  }

  return result
}

export const NOTIFICATIONS_SETTINGS_KEYS = [
  'enabled',
  'onlyInBackground',
  'sound',
  'chatCompleted',
  'chatMinDurationSec',
  'agentFinished',
  'routineRan',
  'routineFilter',
  'cliError',
  'kanbanDueReminder',
  'pauseMode',
  'pausedUntil',
  'quietHoursEnabled',
  'quietHoursStart',
  'quietHoursEnd',
  'showPreview',
  'clickOpensTarget',
  'unreadBadge',
  'toastDuration'
] as const

export type NotificationsSettingsKey = (typeof NOTIFICATIONS_SETTINGS_KEYS)[number]

const NOTIFICATIONS_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(
  NOTIFICATIONS_SETTINGS_KEYS
)

const VALID_NOTIFICATION_CHAT_DURATIONS: ReadonlySet<number> =
  new Set<NotificationChatMinDurationSec>([10, 15, 30, 60, 120])
const VALID_NOTIFICATION_ROUTINE_FILTERS: ReadonlySet<string> =
  new Set<NotificationRoutineFilter>(['always', 'failures-only'])
const VALID_NOTIFICATION_PAUSE_MODES: ReadonlySet<string> = new Set<NotificationPauseMode>([
  'none',
  '1h',
  'tomorrow',
  'indefinite'
])
const VALID_NOTIFICATION_TOAST_DURATIONS: ReadonlySet<string> =
  new Set<NotificationToastDuration>(['short', 'normal', 'persistent'])

export const DEFAULT_NOTIFICATIONS_SETTINGS: NotificationsSettings = {
  enabled: true,
  onlyInBackground: true,
  sound: false,
  chatCompleted: true,
  chatMinDurationSec: 30,
  agentFinished: true,
  routineRan: true,
  routineFilter: 'failures-only',
  cliError: true,
  kanbanDueReminder: true,
  pauseMode: 'none',
  pausedUntil: null,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  showPreview: true,
  clickOpensTarget: true,
  unreadBadge: true,
  toastDuration: 'normal'
}

export function isValidTimeHHMM(value: unknown): value is string {
  if (typeof value !== 'string') return false
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value)
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false
  if (/[\r\n\0]/.test(value)) return false
  const ms = Date.parse(value)
  return Number.isFinite(ms)
}

export function normalizeNotificationsSettings(raw: unknown): NotificationsSettings {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_NOTIFICATIONS_SETTINGS }
  }

  const pauseMode: NotificationPauseMode =
    typeof raw.pauseMode === 'string' && VALID_NOTIFICATION_PAUSE_MODES.has(raw.pauseMode)
      ? (raw.pauseMode as NotificationPauseMode)
      : DEFAULT_NOTIFICATIONS_SETTINGS.pauseMode

  let pausedUntil: string | null = null
  if (pauseMode === '1h' || pauseMode === 'tomorrow') {
    pausedUntil = isValidIsoTimestamp(raw.pausedUntil) ? raw.pausedUntil : null
  }

  return {
    enabled:
      typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_NOTIFICATIONS_SETTINGS.enabled,
    onlyInBackground:
      typeof raw.onlyInBackground === 'boolean'
        ? raw.onlyInBackground
        : DEFAULT_NOTIFICATIONS_SETTINGS.onlyInBackground,
    sound: typeof raw.sound === 'boolean' ? raw.sound : DEFAULT_NOTIFICATIONS_SETTINGS.sound,
    chatCompleted:
      typeof raw.chatCompleted === 'boolean'
        ? raw.chatCompleted
        : DEFAULT_NOTIFICATIONS_SETTINGS.chatCompleted,
    chatMinDurationSec:
      typeof raw.chatMinDurationSec === 'number' &&
      VALID_NOTIFICATION_CHAT_DURATIONS.has(raw.chatMinDurationSec)
        ? (raw.chatMinDurationSec as NotificationChatMinDurationSec)
        : DEFAULT_NOTIFICATIONS_SETTINGS.chatMinDurationSec,
    agentFinished:
      typeof raw.agentFinished === 'boolean'
        ? raw.agentFinished
        : DEFAULT_NOTIFICATIONS_SETTINGS.agentFinished,
    routineRan:
      typeof raw.routineRan === 'boolean'
        ? raw.routineRan
        : DEFAULT_NOTIFICATIONS_SETTINGS.routineRan,
    routineFilter:
      typeof raw.routineFilter === 'string' &&
      VALID_NOTIFICATION_ROUTINE_FILTERS.has(raw.routineFilter)
        ? (raw.routineFilter as NotificationRoutineFilter)
        : DEFAULT_NOTIFICATIONS_SETTINGS.routineFilter,
    cliError:
      typeof raw.cliError === 'boolean' ? raw.cliError : DEFAULT_NOTIFICATIONS_SETTINGS.cliError,
    kanbanDueReminder:
      typeof raw.kanbanDueReminder === 'boolean'
        ? raw.kanbanDueReminder
        : DEFAULT_NOTIFICATIONS_SETTINGS.kanbanDueReminder,
    pauseMode:
      (pauseMode === '1h' || pauseMode === 'tomorrow') && pausedUntil === null ? 'none' : pauseMode,
    pausedUntil,
    quietHoursEnabled:
      typeof raw.quietHoursEnabled === 'boolean'
        ? raw.quietHoursEnabled
        : DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursEnabled,
    quietHoursStart: isValidTimeHHMM(raw.quietHoursStart)
      ? raw.quietHoursStart
      : DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursStart,
    quietHoursEnd: isValidTimeHHMM(raw.quietHoursEnd)
      ? raw.quietHoursEnd
      : DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursEnd,
    showPreview:
      typeof raw.showPreview === 'boolean'
        ? raw.showPreview
        : DEFAULT_NOTIFICATIONS_SETTINGS.showPreview,
    clickOpensTarget:
      typeof raw.clickOpensTarget === 'boolean'
        ? raw.clickOpensTarget
        : DEFAULT_NOTIFICATIONS_SETTINGS.clickOpensTarget,
    unreadBadge:
      typeof raw.unreadBadge === 'boolean'
        ? raw.unreadBadge
        : DEFAULT_NOTIFICATIONS_SETTINGS.unreadBadge,
    toastDuration:
      typeof raw.toastDuration === 'string' &&
      VALID_NOTIFICATION_TOAST_DURATIONS.has(raw.toastDuration)
        ? (raw.toastDuration as NotificationToastDuration)
        : DEFAULT_NOTIFICATIONS_SETTINGS.toastDuration
  }
}

export function areNotificationsSettingsEqual(
  raw: unknown,
  normalized: NotificationsSettings
): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== NOTIFICATIONS_SETTINGS_KEYS.length) return false
  for (const key of NOTIFICATIONS_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
    if (raw[key] !== normalized[key]) return false
  }
  return true
}

export function validateNotificationsSettingsPatch(
  patch: unknown
): NotificationsSettingsUpdatePatch {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid notifications settings patch: expected a plain object.')
  }

  const result: NotificationsSettingsUpdatePatch = {}
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !NOTIFICATIONS_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown notifications setting key: "${key}".`)
    }
    const value = patch[key]
    if (value === undefined) {
      throw new Error(
        `Invalid value for notifications setting "${key}": value cannot be undefined.`
      )
    }

    switch (key) {
      case 'enabled':
      case 'onlyInBackground':
      case 'sound':
      case 'chatCompleted':
      case 'agentFinished':
      case 'routineRan':
      case 'cliError':
      case 'kanbanDueReminder':
      case 'quietHoursEnabled':
      case 'showPreview':
      case 'clickOpensTarget':
      case 'unreadBadge':
        if (typeof value !== 'boolean') {
          throw new Error(`Invalid value for "${key}": expected a boolean.`)
        }
        result[key] = value
        break
      case 'chatMinDurationSec':
        if (typeof value !== 'number' || !VALID_NOTIFICATION_CHAT_DURATIONS.has(value)) {
          throw new Error('Invalid value for "chatMinDurationSec": expected 10, 15, 30, 60, or 120.')
        }
        result.chatMinDurationSec = value as NotificationChatMinDurationSec
        break
      case 'routineFilter':
        if (typeof value !== 'string' || !VALID_NOTIFICATION_ROUTINE_FILTERS.has(value)) {
          throw new Error(
            'Invalid value for "routineFilter": expected "always" or "failures-only".'
          )
        }
        result.routineFilter = value as NotificationRoutineFilter
        break
      case 'pauseMode':
        if (typeof value !== 'string' || !VALID_NOTIFICATION_PAUSE_MODES.has(value)) {
          throw new Error(
            'Invalid value for "pauseMode": expected "none", "1h", "tomorrow", or "indefinite".'
          )
        }
        result.pauseMode = value as NotificationPauseMode
        break
      case 'pausedUntil':
        if (value !== null && !isValidIsoTimestamp(value)) {
          throw new Error('Invalid value for "pausedUntil": expected ISO timestamp or null.')
        }
        result.pausedUntil = value as string | null
        break
      case 'quietHoursStart':
      case 'quietHoursEnd':
        if (!isValidTimeHHMM(value)) {
          throw new Error(`Invalid value for "${key}": expected HH:mm format.`)
        }
        result[key] = value
        break
      case 'toastDuration':
        if (typeof value !== 'string' || !VALID_NOTIFICATION_TOAST_DURATIONS.has(value)) {
          throw new Error(
            'Invalid value for "toastDuration": expected "short", "normal", or "persistent".'
          )
        }
        result.toastDuration = value as NotificationToastDuration
        break
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// Shortcuts Settings
// ---------------------------------------------------------------------------

export const SHORTCUT_ACTION_IDS = [
  'general.newChat',
  'general.openSettings',
  'general.showAllShortcuts',
  'general.closeSettings',
  'general.toggleSidebar',
  'chat.searchFiles',
  'workspace.togglePanel',
  'workspace.switchPanelTab',
  'kanban.search',
  'kanban.newTask',
  'kanban.runCard',
  'kanban.deleteCard'
] as const

const SHORTCUT_ACTION_ID_SET: ReadonlySet<string> = new Set<string>(SHORTCUT_ACTION_IDS)

export const SHORTCUT_DEFAULTS: Readonly<Record<ShortcutActionId, string>> = {
  'general.newChat': 'CommandOrControl+N',
  'general.openSettings': 'CommandOrControl+,',
  'general.showAllShortcuts': 'CommandOrControl+/',
  'general.closeSettings': 'Escape',
  'general.toggleSidebar': 'CommandOrControl+Shift+B',
  'chat.searchFiles': 'CommandOrControl+K',
  'workspace.togglePanel': 'CommandOrControl+B',
  'workspace.switchPanelTab': 'CommandOrControl+1-4',
  'kanban.search': '/',
  'kanban.newTask': 'N',
  'kanban.runCard': 'E',
  'kanban.deleteCard': 'Delete'
}

export const SHORTCUT_SINGLE_KEY_ALLOWED_IDS: ReadonlySet<ShortcutActionId> = new Set<ShortcutActionId>([
  'kanban.search',
  'kanban.newTask',
  'kanban.runCard',
  'kanban.deleteCard'
])

export const SHORTCUT_SINGLE_KEY_TOGGLE_IDS: ReadonlySet<ShortcutActionId> = new Set<ShortcutActionId>([
  'kanban.search',
  'kanban.newTask',
  'kanban.runCard'
])

export const SHORTCUT_RANGE_ACTION_IDS: ReadonlySet<ShortcutActionId> = new Set<ShortcutActionId>([
  'workspace.switchPanelTab'
])

export const SHORTCUTS_SETTINGS_KEYS = ['overrides', 'singleKeyKanban'] as const

export type ShortcutsSettingsKey = (typeof SHORTCUTS_SETTINGS_KEYS)[number]

const SHORTCUTS_SETTINGS_KEY_SET: ReadonlySet<string> = new Set<string>(SHORTCUTS_SETTINGS_KEYS)

export const DEFAULT_SHORTCUTS_SETTINGS: ShortcutsSettings = {
  overrides: {},
  singleKeyKanban: true
}

const MODIFIER_CANONICAL_ORDER: Record<string, { label: string; rank: number }> = {
  commandorcontrol: { label: 'CommandOrControl', rank: 0 },
  cmdorctrl: { label: 'CommandOrControl', rank: 0 },
  command: { label: 'Command', rank: 1 },
  cmd: { label: 'Command', rank: 1 },
  control: { label: 'Control', rank: 2 },
  ctrl: { label: 'Control', rank: 2 },
  super: { label: 'Super', rank: 3 },
  meta: { label: 'Super', rank: 3 },
  alt: { label: 'Alt', rank: 4 },
  option: { label: 'Alt', rank: 4 },
  altgr: { label: 'AltGr', rank: 5 },
  shift: { label: 'Shift', rank: 6 }
}

const NAMED_KEY_CANONICAL: Record<string, string> = {
  plus: 'Plus',
  space: 'Space',
  tab: 'Tab',
  capslock: 'CapsLock',
  numlock: 'NumLock',
  scrolllock: 'ScrollLock',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  return: 'Return',
  enter: 'Return',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  escape: 'Escape',
  esc: 'Escape',
  volumeup: 'VolumeUp',
  volumedown: 'VolumeDown',
  volumemute: 'VolumeMute',
  medianexttrack: 'MediaNextTrack',
  mediaprevioustrack: 'MediaPreviousTrack',
  mediastop: 'MediaStop',
  mediaplaypause: 'MediaPlayPause',
  printscreen: 'PrintScreen'
}

function canonicalizeMainKey(token: string): string {
  if (token === '1-4') return '1-4'
  const lower = token.toLowerCase()
  if (lower in NAMED_KEY_CANONICAL) {
    return NAMED_KEY_CANONICAL[lower]
  }
  if (/^f([1-9]|1\d|2[0-4])$/i.test(token)) {
    return token.toUpperCase()
  }
  if (/^num([0-9]|dec|add|sub|mult|div)$/i.test(token)) {
    return 'num' + token.slice(3).toLowerCase()
  }
  if (/^[a-z]$/i.test(token)) {
    return token.toUpperCase()
  }
  return token
}

export function canonicalizeShortcutAccelerator(accelerator: string): string {
  const parts = accelerator.trim().split('+')
  if (parts.length === 1) {
    return canonicalizeMainKey(parts[0])
  }
  const modifiers = parts.slice(0, -1)
  const mainKey = parts[parts.length - 1]
  const deduped = new Map<string, { label: string; rank: number }>()
  for (const mod of modifiers) {
    const meta = MODIFIER_CANONICAL_ORDER[mod.toLowerCase()]
    if (meta) {
      deduped.set(meta.label, meta)
    }
  }
  const sortedMods = Array.from(deduped.values())
    .sort((a, b) => a.rank - b.rank)
    .map((m) => m.label)
  return [...sortedMods, canonicalizeMainKey(mainKey)].join('+')
}

export function isValidSingleKeyAccelerator(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed !== value) return false
  if (trimmed.includes('+')) return false
  return isValidAcceleratorMainKey(trimmed)
}

export function isValidRangeAccelerator(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed !== value) return false

  const parts = trimmed.split('+')
  if (parts.length < 2) return false
  if (parts.some((p) => p.length === 0)) return false

  const modifiers = parts.slice(0, -1)
  const rangePart = parts[parts.length - 1]
  if (rangePart !== '1-4') return false

  const seenModifiers = new Set<string>()
  for (const mod of modifiers) {
    const lower = mod.toLowerCase()
    if (!VALID_ACCELERATOR_MODIFIERS.has(lower)) {
      return false
    }
    const canon = MODIFIER_CANONICAL_ORDER[lower]?.label || lower
    if (seenModifiers.has(canon)) {
      return false
    }
    seenModifiers.add(canon)
  }

  return true
}

export function isValidShortcutAcceleratorForAction(
  actionId: ShortcutActionId,
  value: unknown
): value is string {
  if (SHORTCUT_RANGE_ACTION_IDS.has(actionId)) {
    return isValidRangeAccelerator(value)
  }
  if (SHORTCUT_SINGLE_KEY_ALLOWED_IDS.has(actionId)) {
    return isValidElectronAccelerator(value) || isValidSingleKeyAccelerator(value)
  }
  if (actionId === 'general.closeSettings') {
    return (
      isValidElectronAccelerator(value) ||
      (typeof value === 'string' && (value === 'Escape' || value === 'Esc'))
    )
  }
  return isValidElectronAccelerator(value)
}

export function normalizeShortcutsSettings(raw: unknown): ShortcutsSettings {
  if (!isPlainObject(raw)) {
    return { overrides: {}, singleKeyKanban: true }
  }

  const singleKeyKanban =
    typeof raw.singleKeyKanban === 'boolean'
      ? raw.singleKeyKanban
      : DEFAULT_SHORTCUTS_SETTINGS.singleKeyKanban

  const overrides: Partial<Record<ShortcutActionId, ShortcutOverrideValue>> = {}
  if (isPlainObject(raw.overrides)) {
    for (const key of Object.keys(raw.overrides)) {
      if (FORBIDDEN_OBJECT_KEYS.has(key) || !SHORTCUT_ACTION_ID_SET.has(key)) {
        continue
      }
      const actionId = key as ShortcutActionId
      const val = raw.overrides[key]
      if (val === null) {
        overrides[actionId] = null
        continue
      }
      if (isValidShortcutAcceleratorForAction(actionId, val)) {
        const canonical = canonicalizeShortcutAccelerator(val)
        const defaultCanonical = canonicalizeShortcutAccelerator(SHORTCUT_DEFAULTS[actionId])
        if (canonical !== defaultCanonical) {
          overrides[actionId] = canonical
        }
      }
    }
  }

  return {
    overrides,
    singleKeyKanban
  }
}

export function areShortcutsSettingsEqual(
  raw: unknown,
  normalized: ShortcutsSettings
): boolean {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(raw)
  if (keys.length !== SHORTCUTS_SETTINGS_KEYS.length) return false
  for (const key of SHORTCUTS_SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return false
  }
  if (raw.singleKeyKanban !== normalized.singleKeyKanban) return false
  if (!isPlainObject(raw.overrides)) return false

  const rawOverrideKeys = Object.keys(raw.overrides)
  const normOverrideKeys = Object.keys(normalized.overrides)
  if (rawOverrideKeys.length !== normOverrideKeys.length) return false
  for (const k of normOverrideKeys) {
    if (!Object.prototype.hasOwnProperty.call(raw.overrides, k)) return false
    if (raw.overrides[k] !== normalized.overrides[k as ShortcutActionId]) return false
  }
  return true
}

export function validateShortcutsSettingsPatch(patch: unknown): ShortcutsSettingsUpdatePatch {
  if (!isPlainObject(patch)) {
    throw new Error('Invalid shortcuts settings patch: expected a plain object.')
  }

  const result: ShortcutsSettingsUpdatePatch = {}
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !SHORTCUTS_SETTINGS_KEY_SET.has(key)) {
      throw new Error(`Unknown shortcuts setting key: "${key}".`)
    }

    const value = patch[key]
    if (value === undefined) {
      throw new Error(`Invalid value for shortcuts setting "${key}": value cannot be undefined.`)
    }

    switch (key as ShortcutsSettingsKey) {
      case 'singleKeyKanban':
        if (typeof value !== 'boolean') {
          throw new Error('Invalid value for "singleKeyKanban": expected a boolean.')
        }
        result.singleKeyKanban = value
        break

      case 'overrides': {
        if (!isPlainObject(value)) {
          throw new Error('Invalid value for "overrides": expected a plain object.')
        }
        const nextOverrides: Partial<Record<ShortcutActionId, ShortcutOverrideValue>> = {}
        for (const actionKey of Object.keys(value)) {
          if (FORBIDDEN_OBJECT_KEYS.has(actionKey) || !SHORTCUT_ACTION_ID_SET.has(actionKey)) {
            throw new Error(`Unknown shortcut action id: "${actionKey}".`)
          }
          const actionId = actionKey as ShortcutActionId
          const overrideVal = value[actionKey]
          if (overrideVal === undefined) {
            throw new Error(
              `Invalid value for shortcut "${actionId}": value cannot be undefined.`
            )
          }
          if (overrideVal === null) {
            nextOverrides[actionId] = null
            continue
          }
          if (!isValidShortcutAcceleratorForAction(actionId, overrideVal)) {
            throw new Error(
              `Invalid accelerator for shortcut "${actionId}": "${String(overrideVal)}".`
            )
          }
          nextOverrides[actionId] = canonicalizeShortcutAccelerator(overrideVal)
        }
        result.overrides = nextOverrides
        break
      }
    }
  }

  return result
}
