import {
  ActiveAgentId,
  buildNormalizedPriorityOrder,
  DEFAULT_AGENT_PRIORITY,
  isActiveAgentId
} from '../../../../shared/agents'
import { getDynamicModelsForProvider } from '../../constants/models'
import type {
  AgentId,
  AgentInfo,
  AgentQuotaStatus,
  CliModelsCacheMap,
  ModelsSettings,
  ModelsSettingsUpdatePatch
} from '../../types'
import type { InlineSelectOption } from '../shared/InlineSelect'

export { DEFAULT_AGENT_PRIORITY }

export interface ProviderCliMeta {
  id: ActiveAgentId
  monogram: string
  defaultName: string
  defaultCommand: string
}

export const PROVIDER_CLI_META: Record<ActiveAgentId, ProviderCliMeta> = {
  cursor: {
    id: 'cursor',
    monogram: 'CU',
    defaultName: 'Cursor Agent',
    defaultCommand: 'cursor-agent'
  },
  codex: {
    id: 'codex',
    monogram: 'CX',
    defaultName: 'OpenAI Codex CLI',
    defaultCommand: 'codex'
  },
  antigravity: {
    id: 'antigravity',
    monogram: 'AG',
    defaultName: 'Antigravity CLI',
    defaultCommand: 'agy'
  },
  gemini: {
    id: 'gemini',
    monogram: 'GE',
    defaultName: 'Gemini CLI',
    defaultCommand: 'gemini'
  },
  claude: {
    id: 'claude',
    monogram: 'CL',
    defaultName: 'Claude Code',
    defaultCommand: 'claude'
  }
}

export interface ProviderRowData {
  id: ActiveAgentId
  monogram: string
  name: string
  command: string
  resolvedPath: string | null
  available: boolean
  version: string | null
  enabled: boolean
  quotaStatus: AgentQuotaStatus
  modelCount: number
}

export type ProviderPillKind = 'testing' | 'unavailable' | 'exhausted' | 'connected'

export interface ProviderPillState {
  kind: ProviderPillKind
  label: string
}

export interface DefaultModelSelectConfig {
  disabled: boolean
  value: string
  options: InlineSelectOption[]
}

export interface AvailableModelItem {
  key: string
  agentId: ActiveAgentId
  agentName: string
  agentCommand: string
  modelId: string
  modelLabel: string
  isDefault: boolean
  isInSelector: boolean
}

export function hasAnyAvailableProvider(
  agents: readonly Pick<AgentInfo, 'available'>[]
): boolean {
  return agents.some((agent) => Boolean(agent.available))
}

export function formatProviderVersion(version: string | null | undefined): string | null {
  if (typeof version !== 'string') return null
  const trimmed = version.trim()
  if (!trimmed) return null
  const stripped = trimmed.replace(/^v+/i, '').trim()
  if (!stripped) return null
  return `v${stripped}`
}

export function formatProviderDetail(
  agent: Pick<ProviderRowData, 'available' | 'resolvedPath' | 'version' | 'modelCount'>
): string {
  const count = Math.max(0, agent.modelCount)
  const modelsText = count === 1 ? '1 modelo' : `${count} modelos`

  if (!agent.available) {
    return 'Não encontrado no $PATH'
  }

  const formattedVersion = formatProviderVersion(agent.version)
  if (agent.resolvedPath) {
    return formattedVersion
      ? `${agent.resolvedPath} · ${formattedVersion} · ${modelsText}`
      : `${agent.resolvedPath} · ${modelsText}`
  }

  return formattedVersion ? `${formattedVersion} · ${modelsText}` : modelsText
}

export function getProviderPillState(
  quotaStatus: AgentQuotaStatus,
  available: boolean,
  isTesting: boolean
): ProviderPillState {
  if (isTesting) {
    return { kind: 'testing', label: 'Testando…' }
  }
  if (!available || quotaStatus === 'unavailable') {
    return { kind: 'unavailable', label: 'Não encontrado' }
  }
  if (quotaStatus === 'exhausted') {
    return { kind: 'exhausted', label: 'Esgotado' }
  }
  return { kind: 'connected', label: 'Conectado' }
}

export function buildProviderRows(
  agents: readonly AgentInfo[],
  modelsCache: CliModelsCacheMap | undefined | null,
  enabledAgents: readonly AgentId[]
): ProviderRowData[] {
  const byId = new Map<ActiveAgentId, AgentInfo>()
  for (const agent of agents) {
    if (isActiveAgentId(agent.id)) {
      byId.set(agent.id, agent)
    }
  }
  const enabledSet = new Set(enabledAgents.filter(isActiveAgentId))

  return DEFAULT_AGENT_PRIORITY.map((id) => {
    const meta = PROVIDER_CLI_META[id]
    const live = byId.get(id)
    const available = Boolean(live?.available)
    const discoveredCount = getDynamicModelsForProvider(modelsCache, id).filter(
      (m) => m.id !== 'default'
    ).length

    return {
      id,
      monogram: meta.monogram,
      name: live?.name || meta.defaultName,
      command: live?.command || meta.defaultCommand,
      resolvedPath: live?.resolvedPath ?? null,
      available,
      version: live?.version ?? null,
      enabled: available && enabledSet.has(id),
      quotaStatus: live?.quotaStatus ?? (available ? 'ready' : 'unavailable'),
      modelCount: discoveredCount
    }
  })
}

export function buildDefaultModelSelectOptions(
  agentId: AgentId,
  modelsCache: CliModelsCacheMap | undefined | null,
  currentSelectedModelId?: string
): DefaultModelSelectConfig {
  const discovered = getDynamicModelsForProvider(modelsCache, agentId).filter(
    (m) => m.id !== 'default'
  )

  if (discovered.length === 0) {
    return {
      disabled: true,
      value: '',
      options: []
    }
  }

  const trimmedCurrent =
    typeof currentSelectedModelId === 'string' ? currentSelectedModelId.trim() : ''
  const normalizedCurrent =
    !trimmedCurrent || trimmedCurrent === 'default' ? '' : trimmedCurrent

  const options: InlineSelectOption[] = [{ value: '', label: 'Padrão da CLI' }]

  if (normalizedCurrent && !discovered.some((m) => m.id === normalizedCurrent)) {
    options.push({
      value: normalizedCurrent,
      label: normalizedCurrent,
      description: normalizedCurrent,
      descriptionMono: true
    })
  }

  for (const model of discovered) {
    options.push({
      value: model.id,
      label: model.label || model.id,
      description: model.id,
      descriptionMono: true
    })
  }

  return {
    disabled: false,
    value: normalizedCurrent,
    options
  }
}

export function selectDefaultModelPatch(
  settings: Pick<ModelsSettings, 'hiddenModels'>,
  agentId: AgentId,
  nextModelId: string
): ModelsSettingsUpdatePatch {
  const trimmed = typeof nextModelId === 'string' ? nextModelId.trim() : ''
  const normalized = !trimmed || trimmed === 'default' ? '' : trimmed

  const patch: ModelsSettingsUpdatePatch = {
    selectedModels: {
      [agentId]: normalized
    }
  }

  // Garante que o modelo escolhido como padrão nunca permaneça oculto no seletor
  if (normalized) {
    const currentHidden = settings.hiddenModels?.[agentId] || []
    if (currentHidden.includes(normalized)) {
      patch.hiddenModels = {
        [agentId]: currentHidden.filter((id) => id !== normalized)
      }
    }
  }

  return patch
}

export function toggleModelVisibilityPatch(
  currentHiddenModels: Partial<Record<AgentId, string[]>> | undefined,
  agentId: AgentId,
  modelId: string,
  visible: boolean
): ModelsSettingsUpdatePatch {
  const trimmedModelId = modelId.trim()
  const existing = (currentHiddenModels?.[agentId] || [])
    .map((id) => (typeof id === 'string' ? id.trim() : ''))
    .filter((id) => id.length > 0)

  const seen = new Set<string>()
  const nextList: string[] = []

  for (const id of existing) {
    if (!visible || id !== trimmedModelId) {
      if (!seen.has(id)) {
        seen.add(id)
        nextList.push(id)
      }
    }
  }

  if (!visible && trimmedModelId && !seen.has(trimmedModelId)) {
    seen.add(trimmedModelId)
    nextList.push(trimmedModelId)
  }

  return {
    hiddenModels: {
      [agentId]: nextList
    }
  }
}

export function toggleAgentEnabledPatch(
  currentEnabled: readonly AgentId[],
  agentId: AgentId,
  enabled: boolean
): ModelsSettingsUpdatePatch {
  const seen = new Set<ActiveAgentId>()
  const nextEnabled: AgentId[] = []

  for (const id of currentEnabled) {
    if (!isActiveAgentId(id) || seen.has(id)) continue
    if (!enabled && id === agentId) continue
    seen.add(id)
    nextEnabled.push(id)
  }

  if (enabled && isActiveAgentId(agentId) && !seen.has(agentId)) {
    seen.add(agentId)
    nextEnabled.push(agentId)
  }

  return {
    enabledAgents: nextEnabled
  }
}

export function reorderAutoQueue(
  currentPriority: readonly AgentId[] | undefined | null,
  activeId: AgentId,
  overId: AgentId
): ActiveAgentId[] {
  const normalized = buildNormalizedPriorityOrder(currentPriority)
  if (!isActiveAgentId(activeId) || !isActiveAgentId(overId) || activeId === overId) {
    return normalized
  }

  const oldIndex = normalized.indexOf(activeId)
  const newIndex = normalized.indexOf(overId)
  if (oldIndex === -1 || newIndex === -1) {
    return normalized
  }

  const next = [...normalized]
  const [moved] = next.splice(oldIndex, 1)
  next.splice(newIndex, 0, moved)
  return next
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function buildAvailableModelsList(
  agents: readonly AgentInfo[],
  modelsCache: CliModelsCacheMap | undefined | null,
  settings: Pick<ModelsSettings, 'selectedModels' | 'hiddenModels'>
): AvailableModelItem[] {
  const byId = new Map<ActiveAgentId, AgentInfo>()
  for (const agent of agents) {
    if (isActiveAgentId(agent.id)) {
      byId.set(agent.id, agent)
    }
  }

  const items: AvailableModelItem[] = []

  for (const agentId of DEFAULT_AGENT_PRIORITY) {
    const live = byId.get(agentId)
    if (!live?.available) continue

    const meta = PROVIDER_CLI_META[agentId]
    const agentName = live.name || meta.defaultName
    const agentCommand = live.command || meta.defaultCommand
    const selectedDefaultRaw = settings.selectedModels?.[agentId] || ''
    const selectedDefaultId =
      selectedDefaultRaw.trim() === 'default' ? '' : selectedDefaultRaw.trim()
    const hiddenSet = new Set(
      (settings.hiddenModels?.[agentId] || [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id.length > 0)
    )

    const discovered = getDynamicModelsForProvider(modelsCache, agentId).filter(
      (m) => m.id !== 'default'
    )

    for (const model of discovered) {
      const modelId = model.id.trim()
      if (!modelId) continue
      const isDefault =
        Boolean(model.isDefault) || (selectedDefaultId !== '' && selectedDefaultId === modelId)
      const isInSelector = isDefault ? true : !hiddenSet.has(modelId)

      items.push({
        key: `${agentId}:${modelId}`,
        agentId,
        agentName,
        agentCommand,
        modelId,
        modelLabel: (model.label || modelId).trim(),
        isDefault,
        isInSelector
      })
    }
  }

  return items
}

export function filterAvailableModels(
  items: readonly AvailableModelItem[],
  query: string
): AvailableModelItem[] {
  const normalizedQuery = normalizeSearchText(query)
  if (!normalizedQuery) {
    return [...items]
  }

  return items.filter((item) => {
    const haystack = [
      item.modelId,
      item.modelLabel,
      item.agentName,
      item.agentId,
      item.agentCommand
    ]
    return haystack.some((field) => normalizeSearchText(field).includes(normalizedQuery))
  })
}
