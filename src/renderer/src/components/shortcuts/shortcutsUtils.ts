import {
  DEFAULT_SHORTCUTS_SETTINGS,
  SHORTCUT_DEFAULTS,
  SHORTCUT_SINGLE_KEY_ALLOWED_IDS,
  SHORTCUT_SINGLE_KEY_TOGGLE_IDS,
  canonicalizeShortcutAccelerator,
  isValidRangeAccelerator,
  isValidSingleKeyAccelerator
} from '../../../../shared/settings'
import {
  ShortcutActionId,
  ShortcutGroupId,
  ShortcutsSettings
} from '../../types'
import {
  KeyEventLike,
  acceleratorToKeys,
  keyEventToAccelerator
} from '../settings/settingsUtils'

export interface ShortcutActionDefinition {
  id: ShortcutActionId
  group: ShortcutGroupId
  label: string
  hint?: string
  isNew?: boolean
  defaultAccelerator: string
  isRange?: boolean
  allowSingleKey?: boolean
  respectSingleKeyKanban?: boolean
}

export interface ShortcutGroupDefinition {
  id: ShortcutGroupId
  label: string
}

export const SHORTCUT_GROUPS: readonly ShortcutGroupDefinition[] = [
  { id: 'general', label: 'Geral' },
  { id: 'chat', label: 'Chat' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'kanban', label: 'Kanban' }
]

export const SHORTCUT_ACTIONS: readonly ShortcutActionDefinition[] = [
  {
    id: 'general.newChat',
    group: 'general',
    label: 'Novo chat',
    defaultAccelerator: SHORTCUT_DEFAULTS['general.newChat']
  },
  {
    id: 'general.openSettings',
    group: 'general',
    label: 'Abrir configurações',
    isNew: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['general.openSettings']
  },
  {
    id: 'general.showAllShortcuts',
    group: 'general',
    label: 'Ver todos os atalhos',
    hint: 'Abre uma folha por cima da tela',
    isNew: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['general.showAllShortcuts']
  },
  {
    id: 'general.closeSettings',
    group: 'general',
    label: 'Fechar configurações',
    isNew: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['general.closeSettings']
  },
  {
    id: 'general.toggleSidebar',
    group: 'general',
    label: 'Mostrar/ocultar sidebar',
    isNew: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['general.toggleSidebar']
  },
  {
    id: 'chat.searchFiles',
    group: 'chat',
    label: 'Buscar em arquivos',
    defaultAccelerator: SHORTCUT_DEFAULTS['chat.searchFiles']
  },
  {
    id: 'workspace.togglePanel',
    group: 'workspace',
    label: 'Abrir/fechar painel',
    defaultAccelerator: SHORTCUT_DEFAULTS['workspace.togglePanel']
  },
  {
    id: 'workspace.switchPanelTab',
    group: 'workspace',
    label: 'Trocar aba do painel',
    isRange: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['workspace.switchPanelTab']
  },
  {
    id: 'kanban.search',
    group: 'kanban',
    label: 'Buscar',
    allowSingleKey: true,
    respectSingleKeyKanban: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['kanban.search']
  },
  {
    id: 'kanban.newTask',
    group: 'kanban',
    label: 'Nova tarefa',
    allowSingleKey: true,
    respectSingleKeyKanban: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['kanban.newTask']
  },
  {
    id: 'kanban.runCard',
    group: 'kanban',
    label: 'Executar card',
    allowSingleKey: true,
    respectSingleKeyKanban: true,
    defaultAccelerator: SHORTCUT_DEFAULTS['kanban.runCard']
  },
  {
    id: 'kanban.deleteCard',
    group: 'kanban',
    label: 'Excluir card',
    allowSingleKey: true,
    respectSingleKeyKanban: false,
    defaultAccelerator: SHORTCUT_DEFAULTS['kanban.deleteCard']
  }
]

const SHORTCUT_ACTIONS_BY_ID: ReadonlyMap<ShortcutActionId, ShortcutActionDefinition> = new Map(
  SHORTCUT_ACTIONS.map((a) => [a.id, a])
)

export function getShortcutAction(actionId: ShortcutActionId): ShortcutActionDefinition {
  const found = SHORTCUT_ACTIONS_BY_ID.get(actionId)
  if (!found) {
    throw new Error(`Unknown shortcut action id: "${actionId}".`)
  }
  return found
}

export function detectIsMacPlatform(platform?: string): boolean {
  if (typeof platform === 'string' && platform.length > 0) {
    return platform === 'darwin' || /mac/i.test(platform)
  }
  if (typeof navigator !== 'undefined') {
    const navPlatform = navigator.platform || navigator.userAgent || ''
    return /mac/i.test(navPlatform)
  }
  return false
}

export function resolveEffectiveAccelerator(
  actionId: ShortcutActionId,
  settings: ShortcutsSettings = DEFAULT_SHORTCUTS_SETTINGS
): string | null {
  if (Object.prototype.hasOwnProperty.call(settings.overrides, actionId)) {
    const val = settings.overrides[actionId]
    if (val === null) return null
    if (typeof val === 'string' && val.length > 0) return val
  }
  return SHORTCUT_DEFAULTS[actionId]
}

export function isShortcutCustomized(
  actionId: ShortcutActionId,
  settings: ShortcutsSettings = DEFAULT_SHORTCUTS_SETTINGS
): boolean {
  const effective = resolveEffectiveAccelerator(actionId, settings)
  if (effective === null) return true
  return (
    canonicalizeShortcutAccelerator(effective) !==
    canonicalizeShortcutAccelerator(SHORTCUT_DEFAULTS[actionId])
  )
}

export function hasModifierInAccelerator(accelerator: string): boolean {
  return accelerator.includes('+')
}

export function isActionDisabledBySingleKeyToggle(
  actionId: ShortcutActionId,
  settings: ShortcutsSettings = DEFAULT_SHORTCUTS_SETTINGS
): boolean {
  if (!SHORTCUT_SINGLE_KEY_TOGGLE_IDS.has(actionId)) return false
  if (settings.singleKeyKanban) return false
  const effective = resolveEffectiveAccelerator(actionId, settings)
  if (!effective) return false
  return !hasModifierInAccelerator(effective)
}

export interface ShortcutToken {
  kind: 'key' | 'plus' | 'dash'
  label: string
}

function mapSingleKeyLabel(token: string): string {
  const lower = token.toLowerCase()
  if (lower === 'escape' || lower === 'esc') return 'Esc'
  const mapped = acceleratorToKeys(token)
  if (mapped.length > 0) return mapped[0]
  return token
}

export function formatAcceleratorTokens(
  accelerator: string,
  platform?: string
): ShortcutToken[] {
  if (!accelerator) return []
  const parts = accelerator
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)

  if (parts.length === 0) return []

  const last = parts[parts.length - 1]
  if (last === '1-4' && parts.length >= 2) {
    const modPrefix = parts.slice(0, -1).join('+')
    const modLabels = acceleratorToKeys(modPrefix, platform)
    const tokens: ShortcutToken[] = []
    modLabels.forEach((lbl, idx) => {
      if (idx > 0) tokens.push({ kind: 'plus', label: '+' })
      tokens.push({ kind: 'key', label: lbl })
    })
    tokens.push({ kind: 'plus', label: '+' })
    tokens.push({ kind: 'key', label: '1' })
    tokens.push({ kind: 'dash', label: '–' })
    tokens.push({ kind: 'key', label: '4' })
    return tokens
  }

  if (parts.length === 1) {
    return [{ kind: 'key', label: mapSingleKeyLabel(parts[0]) }]
  }

  const keyLabels = acceleratorToKeys(accelerator, platform)
  const tokens: ShortcutToken[] = []
  keyLabels.forEach((lbl, idx) => {
    if (idx > 0) tokens.push({ kind: 'plus', label: '+' })
    tokens.push({ kind: 'key', label: lbl })
  })
  return tokens
}

export function formatAcceleratorText(accelerator: string, platform?: string): string {
  const tokens = formatAcceleratorTokens(accelerator, platform)
  return tokens.map((t) => t.label).join('')
}

export interface EditableEventTargetLike {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as EditableEventTargetLike
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : ''
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true
  }
  if (el.isContentEditable) {
    return true
  }
  if (typeof el.closest === 'function' && el.closest('.cm-editor')) {
    return true
  }
  return false
}

export function canTriggerInEditableTarget(e: KeyEventLike, platform?: string): boolean {
  const lowerKey = (e.key || '').toLowerCase()
  if (lowerKey === 'escape' || lowerKey === 'esc') {
    return true
  }
  const isMac = detectIsMacPlatform(platform)
  if (isMac) {
    return Boolean(e.ctrlKey || e.metaKey)
  }
  return Boolean(e.ctrlKey)
}

export interface ShortcutMatchResult {
  matched: boolean
  rangeDigit?: number
}

function matchMainKey(expectedMain: string, e: KeyEventLike): { matched: boolean; rangeDigit?: number } {
  const key = e.key || ''
  const lowerKey = key.toLowerCase()
  const code = e.code || ''

  if (expectedMain === '1-4') {
    if (key === '1' || key === '2' || key === '3' || key === '4') {
      return { matched: true, rangeDigit: Number(key) }
    }
    const digitMatch = /^(?:Digit|Numpad)([1-4])$/.exec(code)
    if (digitMatch) {
      return { matched: true, rangeDigit: Number(digitMatch[1]) }
    }
    return { matched: false }
  }

  const lowerExpected = expectedMain.toLowerCase()

  if (lowerExpected === 'escape' || lowerExpected === 'esc') {
    return { matched: lowerKey === 'escape' || lowerKey === 'esc' || code === 'Escape' }
  }
  if (lowerExpected === 'space') {
    return {
      matched: key === ' ' || lowerKey === 'space' || lowerKey === 'spacebar' || code === 'Space'
    }
  }
  if (lowerExpected === 'plus') {
    return { matched: key === '+' || code === 'NumpadAdd' }
  }
  if (lowerExpected === 'return' || lowerExpected === 'enter') {
    return {
      matched:
        lowerKey === 'enter' || lowerKey === 'return' || code === 'Enter' || code === 'NumpadEnter'
    }
  }
  if (lowerExpected === 'delete') {
    return { matched: lowerKey === 'delete' || lowerKey === 'del' || code === 'Delete' }
  }
  if (lowerExpected === 'backspace') {
    return { matched: lowerKey === 'backspace' || code === 'Backspace' }
  }
  if (lowerExpected === 'tab') {
    return { matched: lowerKey === 'tab' || code === 'Tab' }
  }
  if (lowerExpected === 'insert') {
    return { matched: lowerKey === 'insert' || code === 'Insert' }
  }
  if (lowerExpected === 'home') {
    return { matched: lowerKey === 'home' || code === 'Home' }
  }
  if (lowerExpected === 'end') {
    return { matched: lowerKey === 'end' || code === 'End' }
  }
  if (lowerExpected === 'pageup') {
    return { matched: lowerKey === 'pageup' || code === 'PageUp' }
  }
  if (lowerExpected === 'pagedown') {
    return { matched: lowerKey === 'pagedown' || code === 'PageDown' }
  }
  if (lowerExpected === 'up') {
    return { matched: lowerKey === 'arrowup' || lowerKey === 'up' || code === 'ArrowUp' }
  }
  if (lowerExpected === 'down') {
    return { matched: lowerKey === 'arrowdown' || lowerKey === 'down' || code === 'ArrowDown' }
  }
  if (lowerExpected === 'left') {
    return { matched: lowerKey === 'arrowleft' || lowerKey === 'left' || code === 'ArrowLeft' }
  }
  if (lowerExpected === 'right') {
    return { matched: lowerKey === 'arrowright' || lowerKey === 'right' || code === 'ArrowRight' }
  }
  if (/^f([1-9]|1\d|2[0-4])$/i.test(expectedMain)) {
    return {
      matched:
        lowerKey === lowerExpected || code.toLowerCase() === lowerExpected
    }
  }
  if (/^[a-z]$/i.test(expectedMain)) {
    const upper = expectedMain.toUpperCase()
    return {
      matched: key.toUpperCase() === upper || code === `Key${upper}`
    }
  }
  if (/^[0-9]$/.test(expectedMain)) {
    return {
      matched: key === expectedMain || code === `Digit${expectedMain}` || code === `Numpad${expectedMain}`
    }
  }
  if (expectedMain === ',') {
    return { matched: key === ',' || code === 'Comma' }
  }
  if (expectedMain === '.') {
    return { matched: key === '.' || code === 'Period' }
  }
  if (expectedMain === '/') {
    return { matched: key === '/' || code === 'NumpadDivide' }
  }

  return { matched: key === expectedMain }
}

export function matchShortcutEvent(
  accelerator: string | null,
  e: KeyEventLike,
  platform?: string
): ShortcutMatchResult {
  if (!accelerator) return { matched: false }

  const parts = accelerator
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)

  if (parts.length === 0) return { matched: false }

  const isMac = detectIsMacPlatform(platform)
  const modifiers = parts.slice(0, -1).map((m) => m.toLowerCase())
  const mainKey = parts[parts.length - 1]

  const modSet = new Set(modifiers)
  const expectCtrl =
    modSet.has('control') ||
    modSet.has('ctrl') ||
    (!isMac && (modSet.has('commandorcontrol') || modSet.has('cmdorctrl')))
  const expectMeta =
    (isMac &&
      (modSet.has('commandorcontrol') ||
        modSet.has('cmdorctrl') ||
        modSet.has('command') ||
        modSet.has('cmd'))) ||
    modSet.has('super') ||
    modSet.has('meta') ||
    (!isMac && (modSet.has('command') || modSet.has('cmd')))
  const expectAlt = modSet.has('alt') || modSet.has('option') || modSet.has('altgr')
  const expectShift = modSet.has('shift')

  if (
    Boolean(e.ctrlKey) !== expectCtrl ||
    Boolean(e.metaKey) !== expectMeta ||
    Boolean(e.altKey) !== expectAlt ||
    Boolean(e.shiftKey) !== expectShift
  ) {
    return { matched: false }
  }

  return matchMainKey(mainKey, e)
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

const IGNORED_CAPTURE_KEYS: ReadonlySet<string> = new Set([
  'dead',
  'unidentified',
  'process'
])

function resolveSingleKeyFromEvent(e: KeyEventLike): string | null {
  const key = e.key || ''
  const lower = key.toLowerCase()
  const code = e.code || ''

  if (key === ' ' || lower === 'space' || lower === 'spacebar' || code === 'Space') return 'Space'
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

export type CaptureShortcutResult =
  | { kind: 'cancel' }
  | { kind: 'disable' }
  | { kind: 'ignore' }
  | { kind: 'invalid'; message: string }
  | { kind: 'captured'; accelerator: string }

export function captureShortcutFromEvent(
  actionId: ShortcutActionId,
  e: KeyEventLike,
  platform?: string
): CaptureShortcutResult {
  const key = e.key || ''
  const lowerKey = key.toLowerCase()

  if (!key || MODIFIER_ONLY_KEYS.has(lowerKey) || IGNORED_CAPTURE_KEYS.has(lowerKey)) {
    return { kind: 'ignore' }
  }

  const hasModifier = Boolean(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)

  if (!hasModifier && (lowerKey === 'escape' || lowerKey === 'esc')) {
    return { kind: 'cancel' }
  }

  if (!hasModifier && lowerKey === 'backspace') {
    return { kind: 'disable' }
  }

  if (actionId === 'workspace.switchPanelTab') {
    if (!hasModifier) {
      return { kind: 'invalid', message: 'Use ao menos 1 modificador + número (1–4)' }
    }
    const isDigit14 =
      key === '1' ||
      key === '2' ||
      key === '3' ||
      key === '4' ||
      /^Digit[1-4]$/.test(e.code || '') ||
      /^Numpad[1-4]$/.test(e.code || '')
    if (!isDigit14) {
      return { kind: 'invalid', message: 'Pressione modificador + número de 1 a 4' }
    }
    const isMac = detectIsMacPlatform(platform)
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

    const candidate = canonicalizeShortcutAccelerator([...modifiers, '1-4'].join('+'))
    if (!isValidRangeAccelerator(candidate)) {
      return { kind: 'invalid', message: 'Combinação inválida' }
    }
    return { kind: 'captured', accelerator: candidate }
  }

  if (hasModifier) {
    const accel = keyEventToAccelerator(e, platform)
    if (!accel) {
      return { kind: 'invalid', message: 'Combinação inválida' }
    }
    return { kind: 'captured', accelerator: canonicalizeShortcutAccelerator(accel) }
  }

  // Sem modificador: permitido apenas para ações do grupo Kanban
  if (SHORTCUT_SINGLE_KEY_ALLOWED_IDS.has(actionId)) {
    const single = resolveSingleKeyFromEvent(e)
    if (!single || !isValidSingleKeyAccelerator(single)) {
      return { kind: 'invalid', message: 'Tecla não suportada' }
    }
    return { kind: 'captured', accelerator: canonicalizeShortcutAccelerator(single) }
  }

  return { kind: 'invalid', message: 'Use ao menos 1 modificador' }
}

function toPlatformComparableAccelerator(accelerator: string, platform?: string): string {
  const canonical = canonicalizeShortcutAccelerator(accelerator)
  const isMac = detectIsMacPlatform(platform)
  const parts = canonical.split('+')
  if (parts.length === 1) return canonical
  const mods = parts.slice(0, -1).map((m) => {
    if (m === 'CommandOrControl') {
      return isMac ? 'Super' : 'Control'
    }
    if (m === 'Command') {
      return 'Super'
    }
    return m
  })
  return canonicalizeShortcutAccelerator([...mods, parts[parts.length - 1]].join('+'))
}

export function expandAcceleratorForConflict(
  accelerator: string,
  platform?: string
): string[] {
  const canonical = canonicalizeShortcutAccelerator(accelerator)
  if (canonical.endsWith('+1-4')) {
    const prefix = canonical.slice(0, -4)
    return ['1', '2', '3', '4'].map((d) =>
      toPlatformComparableAccelerator(`${prefix}+${d}`, platform)
    )
  }
  return [toPlatformComparableAccelerator(canonical, platform)]
}

export type ShortcutConflict =
  | {
      kind: 'global'
      label: string
      accelerator: string
    }
  | {
      kind: 'action'
      actionId: ShortcutActionId
      label: string
      accelerator: string
    }

export function findShortcutConflict(
  targetActionId: ShortcutActionId,
  candidateAccelerator: string,
  settings: ShortcutsSettings,
  globalShortcut?: string,
  platform?: string
): ShortcutConflict | null {
  const candidateExpanded = new Set(expandAcceleratorForConflict(candidateAccelerator, platform))

  if (globalShortcut) {
    const globalExpanded = expandAcceleratorForConflict(globalShortcut, platform)
    if (globalExpanded.some((k) => candidateExpanded.has(k))) {
      return {
        kind: 'global',
        label: 'Mostrar/ocultar Winess',
        accelerator: globalShortcut
      }
    }
  }

  for (const action of SHORTCUT_ACTIONS) {
    if (action.id === targetActionId) continue
    const otherEffective = resolveEffectiveAccelerator(action.id, settings)
    if (!otherEffective) continue
    const otherExpanded = expandAcceleratorForConflict(otherEffective, platform)
    if (otherExpanded.some((k) => candidateExpanded.has(k))) {
      return {
        kind: 'action',
        actionId: action.id,
        label: action.label,
        accelerator: otherEffective
      }
    }
  }

  return null
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function matchesShortcutSearch(
  query: string,
  fields: Array<string | null | undefined>
): boolean {
  const normQuery = normalizeSearch(query)
  if (!normQuery) return true
  return fields.some((field) => field && normalizeSearch(field).includes(normQuery))
}
