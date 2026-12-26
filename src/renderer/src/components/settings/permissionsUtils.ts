import type {
  PermissionAction,
  PermissionActionId,
  PermissionPresetLevel,
  PermissionsSettings,
  PermissionsSettingsUpdatePatch
} from '../../types'
import {
  detectMatchingPresetLevel,
  findCoveringBlockedPrefix,
  matchesCommandPrefix,
  MAX_COMMAND_LIST_SIZE,
  MAX_COMMAND_PREFIX_LENGTH,
  normalizeCommandPrefix,
  normalizePermissionsSettings,
  PERMISSION_ACTION_IDS,
  PERMISSION_LEVEL_PRESETS
} from '../../../../shared/settings'

export interface PermissionLevelCardMeta {
  value: PermissionPresetLevel
  title: string
  description: string
}

export const PERMISSION_LEVEL_CARDS: ReadonlyArray<PermissionLevelCardMeta> = [
  {
    value: 'always-ask',
    title: 'Sempre perguntar',
    description: 'Pede confirmação antes de quase toda ação.'
  },
  {
    value: 'balanced',
    title: 'Equilibrado',
    description: 'Lê livremente e pergunta antes de editar ou rodar comandos.'
  },
  {
    value: 'automatic',
    title: 'Automático',
    description: 'Executa sem perguntar. Recomendado só em projetos confiáveis.'
  }
]

export const PERMISSION_LEVEL_LABELS: Record<PermissionPresetLevel | 'custom', string> = {
  'always-ask': 'Sempre perguntar',
  balanced: 'Equilibrado',
  automatic: 'Automático',
  custom: 'Personalizado'
}

export const PERMISSION_ACTION_ROWS: ReadonlyArray<{
  id: PermissionActionId
  label: string
  hint: string
}> = [
  {
    id: 'readFiles',
    label: 'Ler arquivos do projeto',
    hint: 'Visualizar código, pastas e resultados de busca.'
  },
  {
    id: 'writeFiles',
    label: 'Criar e editar arquivos',
    hint: 'Alterar código existente ou criar novos arquivos.'
  },
  {
    id: 'deleteFiles',
    label: 'Apagar arquivos',
    hint: 'Remover arquivos ou pastas do projeto.'
  },
  {
    id: 'executeCommands',
    label: 'Executar comandos no terminal',
    hint: 'Rodar scripts, testes, builds e comandos de shell.'
  },
  {
    id: 'webAccess',
    label: 'Acessar a web',
    hint: 'Buscar documentação e consultar páginas externas.'
  },
  {
    id: 'usePlugins',
    label: 'Usar ferramentas de plugins',
    hint: 'Chamar integrações e servidores MCP conectados.'
  },
  {
    id: 'useVault',
    label: 'Usar credenciais do Cofre',
    hint: 'Usar tokens ou senhas do Cofre em tempo de execução.'
  }
]

export const PERMISSION_ACTION_LABELS: Record<PermissionAction, string> = {
  allow: 'Permitir',
  ask: 'Perguntar',
  deny: 'Bloquear'
}

export type CommandChipTone = 'neutral' | 'danger'

export type CommandDraftValidation =
  | { status: 'empty' }
  | { status: 'invalid'; error: string }
  | { status: 'valid'; value: string }

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/

/** Valida o texto digitado no input inline de "+ Adicionar". */
export function validateCommandChipDraft(
  draft: string,
  existing: readonly string[]
): CommandDraftValidation {
  if (CONTROL_CHARS_RE.test(draft.replace(/[\t]/g, ' '))) {
    return {
      status: 'invalid',
      error: 'Caracteres de controle ou quebras de linha não são permitidos.'
    }
  }
  const value = normalizeCommandPrefix(draft)
  if (value.length === 0) return { status: 'empty' }
  if (value.length > MAX_COMMAND_PREFIX_LENGTH) {
    return {
      status: 'invalid',
      error: `Máximo de ${MAX_COMMAND_PREFIX_LENGTH} caracteres por comando.`
    }
  }
  if (existing.includes(value)) {
    return { status: 'invalid', error: 'Este comando já está na lista.' }
  }
  return { status: 'valid', value }
}

export function isCommandListFull(list: readonly string[]): boolean {
  return list.length >= MAX_COMMAND_LIST_SIZE
}

/** Patch ao mudar uma linha de ação: recalcula o nível (preset ou custom). */
export function applyActionSelectChange(
  settings: PermissionsSettings,
  actionId: PermissionActionId,
  value: PermissionAction
): PermissionsSettingsUpdatePatch {
  const nextActions = { ...settings.actions, [actionId]: value }
  return {
    level: detectMatchingPresetLevel(nextActions) ?? 'custom',
    actions: { [actionId]: value }
  }
}

/** Patch ao escolher um preset: reaplica as 7 ações sem tocar em limites/comandos. */
export function applyPresetSelection(preset: PermissionPresetLevel): PermissionsSettingsUpdatePatch {
  return { level: preset, actions: { ...PERMISSION_LEVEL_PRESETS[preset] } }
}

export interface CommandMutationResult {
  patch: PermissionsSettingsUpdatePatch | null
  error?: string
  notice?: string
}

export function applyAddAllowedCommand(
  settings: PermissionsSettings,
  command: string
): CommandMutationResult {
  const covering = findCoveringBlockedPrefix(command, settings.blockedCommands)
  if (covering) {
    return {
      patch: null,
      error: `Este comando está bloqueado pela regra "${covering}". Remova-a de 'Comandos sempre bloqueados' primeiro.`
    }
  }
  return { patch: { allowedCommands: [...settings.allowedCommands, command] } }
}

export function applyAddBlockedCommand(
  settings: PermissionsSettings,
  command: string
): CommandMutationResult {
  const covered = settings.allowedCommands.filter((cmd) => matchesCommandPrefix(cmd, command))
  const patch: PermissionsSettingsUpdatePatch = {
    blockedCommands: [...settings.blockedCommands, command]
  }
  if (covered.length > 0) {
    patch.allowedCommands = settings.allowedCommands.filter(
      (cmd) => !matchesCommandPrefix(cmd, command)
    )
    const notice =
      covered.length === 1
        ? `Comando "${covered[0]}" removido de permitidos (bloqueio sempre prevalece).`
        : `${covered.length} comandos removidos de permitidos por "${command}" (bloqueio sempre prevalece).`
    return { patch, notice }
  }
  return { patch }
}

export function applyRemoveCommand(
  settings: PermissionsSettings,
  tone: CommandChipTone,
  command: string
): PermissionsSettingsUpdatePatch {
  return tone === 'danger'
    ? { blockedCommands: settings.blockedCommands.filter((cmd) => cmd !== command) }
    : { allowedCommands: settings.allowedCommands.filter((cmd) => cmd !== command) }
}

/** Rótulo curto do padrão global (usado no AgentEditor). */
export function formatGlobalLevelSummary(settings: PermissionsSettings): string {
  return PERMISSION_LEVEL_LABELS[settings.level]
}

/** Merge otimista de um patch sobre as permissões atuais (espelha o main). */
export function mergePermissionsPatch(
  current: PermissionsSettings,
  patch: PermissionsSettingsUpdatePatch
): PermissionsSettings {
  let actions = { ...current.actions }
  if (patch.level && patch.level !== 'custom' && !patch.actions) {
    actions = { ...PERMISSION_LEVEL_PRESETS[patch.level] }
  }
  if (patch.actions) actions = { ...actions, ...patch.actions }
  const blockedCommands = patch.blockedCommands ?? current.blockedCommands
  let allowedCommands = patch.allowedCommands ?? current.allowedCommands
  if (patch.blockedCommands) {
    allowedCommands = allowedCommands.filter(
      (cmd) => !findCoveringBlockedPrefix(cmd, blockedCommands)
    )
  }
  return normalizePermissionsSettings({
    level: patch.level ?? current.level,
    actions,
    restrictToProject: patch.restrictToProject ?? current.restrictToProject,
    allowedCommands,
    blockedCommands
  })
}

/** Rollback granular: restaura apenas as chaves tocadas pelo patch. */
export function rollbackPermissionsPatch(
  current: PermissionsSettings,
  previous: PermissionsSettings,
  patch: PermissionsSettingsUpdatePatch
): PermissionsSettings {
  const actions = { ...current.actions }
  const touchedActions: readonly PermissionActionId[] = patch.actions
    ? (Object.keys(patch.actions) as PermissionActionId[])
    : patch.level && patch.level !== 'custom'
      ? PERMISSION_ACTION_IDS
      : []
  for (const id of touchedActions) actions[id] = previous.actions[id]
  return normalizePermissionsSettings({
    actions,
    restrictToProject:
      patch.restrictToProject !== undefined
        ? previous.restrictToProject
        : current.restrictToProject,
    allowedCommands:
      patch.allowedCommands !== undefined ? previous.allowedCommands : current.allowedCommands,
    blockedCommands:
      patch.blockedCommands !== undefined ? previous.blockedCommands : current.blockedCommands
  })
}
