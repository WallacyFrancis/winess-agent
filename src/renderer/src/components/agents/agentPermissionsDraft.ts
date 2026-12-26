import type {
  AgentPermissionsOverride,
  PermissionAction,
  PermissionActionId,
  PermissionLevel
} from '../../types'
import { isPermissionPresetLevel, PERMISSION_LEVEL_PRESETS } from '../../../../shared/settings'
import { PERMISSION_ACTION_ROWS } from '../settings/permissionsUtils'

// Estado local do override de permissões ('' = usar padrão global).
export type PermissionsChoice = '' | 'always-ask' | 'balanced' | 'automatic' | 'custom'
export type ActionOverrideChoice = '' | PermissionAction
export type RestrictOverrideChoice = '' | 'on' | 'off'

export interface PermissionsDraftState {
  choice: PermissionsChoice
  actions: Partial<Record<PermissionActionId, ActionOverrideChoice>>
  restrict: RestrictOverrideChoice
}

/** Converte o override salvo do perfil no rascunho controlado do AgentEditor. */
export function readPermissionsDraft(
  override?: AgentPermissionsOverride | null
): PermissionsDraftState {
  if (!override) return { choice: '', actions: {}, restrict: '' }
  const hasActions = !!override.actions && Object.keys(override.actions).length > 0
  const hasRestrict = typeof override.restrictToProject === 'boolean'
  if (isPermissionPresetLevel(override.level) && !hasActions && !hasRestrict) {
    return { choice: override.level, actions: {}, restrict: '' }
  }
  if (!hasActions && !hasRestrict && override.level !== 'custom') {
    return { choice: '', actions: {}, restrict: '' }
  }
  // Override personalizado: preset base (se houver) vira ações explícitas.
  const base = isPermissionPresetLevel(override.level)
    ? PERMISSION_LEVEL_PRESETS[override.level]
    : {}
  return {
    choice: 'custom',
    actions: { ...base, ...(override.actions ?? {}) },
    restrict: hasRestrict ? (override.restrictToProject ? 'on' : 'off') : ''
  }
}

/**
 * Monta o payload de override ao salvar um AgentProfile.
 * Só descarta `allowedCommands`/`blockedCommands` quando a escolha volta para "Usar padrão global".
 */
export function buildPermissionsPayload(
  draft: PermissionsDraftState,
  previous?: AgentPermissionsOverride | null
): AgentPermissionsOverride | null {
  if (draft.choice === '') return null

  if (draft.choice !== 'custom') {
    const out: AgentPermissionsOverride = { level: draft.choice }
    if (previous?.allowedCommands) out.allowedCommands = previous.allowedCommands
    if (previous?.blockedCommands) out.blockedCommands = previous.blockedCommands
    return out
  }

  const actions: Partial<Record<PermissionActionId, PermissionAction>> = {}
  for (const row of PERMISSION_ACTION_ROWS) {
    const value = draft.actions[row.id]
    if (value) actions[row.id] = value
  }
  const out: AgentPermissionsOverride = { level: 'custom' as PermissionLevel }
  if (Object.keys(actions).length > 0) out.actions = actions
  if (draft.restrict !== '') out.restrictToProject = draft.restrict === 'on'
  // Listas de comandos não são editadas aqui: preserva o que já existia no perfil.
  if (previous?.allowedCommands) out.allowedCommands = previous.allowedCommands
  if (previous?.blockedCommands) out.blockedCommands = previous.blockedCommands
  if (
    !out.actions &&
    out.restrictToProject === undefined &&
    !out.allowedCommands &&
    !out.blockedCommands
  ) {
    return null
  }
  return out
}
