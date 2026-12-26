import {
  ActiveAgentId,
  buildNormalizedPriorityOrder,
  isActiveAgentId,
  resolveFallbackAgentId
} from '../../../../shared/agents'
import { DEFAULT_CHAT_SETTINGS } from '../../../../shared/settings'
import { getDynamicModelsForProvider } from '../../constants/models'
import type {
  AgentId,
  AgentInfo,
  ChatSettings,
  CliModelsCacheMap,
  ModelsSettings,
  WinessConfig
} from '../../types'
import type { InlineSelectOption } from '../shared/InlineSelect'
import { PROVIDER_CLI_META } from './modelsSettingsUtils'

export function formatChatContextSummary(
  settings: Pick<ChatSettings, 'contextMessages' | 'includeMemory' | 'includeProjectSkills'>
): string {
  const parts: string[] = [`${settings.contextMessages} mensagens`]
  if (settings.includeMemory) {
    parts.push('MEMORY.md')
  }
  if (settings.includeProjectSkills) {
    parts.push('skills do projeto')
  }
  return `Contexto atual ≈ ${parts.join(' + ')}`
}

export function isChatSettingsAtDefault(settings: ChatSettings): boolean {
  return (
    settings.sendKey === DEFAULT_CHAT_SETTINGS.sendKey &&
    settings.defaultMode === DEFAULT_CHAT_SETTINGS.defaultMode &&
    settings.manualAgentId === DEFAULT_CHAT_SETTINGS.manualAgentId &&
    settings.manualModelId === DEFAULT_CHAT_SETTINGS.manualModelId &&
    settings.contextMessages === DEFAULT_CHAT_SETTINGS.contextMessages &&
    settings.includeMemory === DEFAULT_CHAT_SETTINGS.includeMemory &&
    settings.includeProjectSkills === DEFAULT_CHAT_SETTINGS.includeProjectSkills &&
    settings.showMessageTimestamps === DEFAULT_CHAT_SETTINGS.showMessageTimestamps &&
    settings.wrapCodeBlocks === DEFAULT_CHAT_SETTINGS.wrapCodeBlocks &&
    settings.showProviderInResponses === DEFAULT_CHAT_SETTINGS.showProviderInResponses
  )
}

export function getManualProviderOptions(
  agents: readonly AgentInfo[],
  modelsSettings: Pick<ModelsSettings, 'agentPriority' | 'enabledAgents'>
): InlineSelectOption[] {
  const order = buildNormalizedPriorityOrder(modelsSettings.agentPriority)
  const agentMap = new Map<ActiveAgentId, AgentInfo>()
  for (const agent of agents) {
    if (isActiveAgentId(agent.id)) {
      agentMap.set(agent.id, agent)
    }
  }

  return order.map((id) => {
    const agent = agentMap.get(id)
    const meta = PROVIDER_CLI_META[id]
    const available = agent ? agent.available && agent.enabled : false
    return {
      value: id,
      label: agent?.name || meta.defaultName,
      description: available ? undefined : 'Indisponível ou desativado'
    }
  })
}

export function getManualModelOptions(
  agentId: AgentId,
  modelsCache: CliModelsCacheMap,
  hiddenModels?: Partial<Record<AgentId, string[]>>,
  currentManualModelId?: string
): InlineSelectOption[] {
  const options: InlineSelectOption[] = [{ value: '', label: 'Padrão da CLI' }]
  const hiddenSet = new Set(hiddenModels?.[agentId] || [])
  const dynamicModels = getDynamicModelsForProvider(modelsCache, agentId).filter(
    (model) => !hiddenSet.has(model.id)
  )

  const seen = new Set<string>([''])
  for (const model of dynamicModels) {
    if (seen.has(model.id)) continue
    seen.add(model.id)
    options.push({
      value: model.id,
      label: model.label || model.id
    })
  }

  const trimmedCurrent = (currentManualModelId || '').trim()
  if (trimmedCurrent && !seen.has(trimmedCurrent)) {
    options.push({
      value: trimmedCurrent,
      label: trimmedCurrent,
      description: 'Não encontrado no cache atual'
    })
  }

  return options
}

export function resolveManualAgentForNewChat(
  settings: Pick<ChatSettings, 'manualAgentId'>,
  agents: readonly AgentInfo[],
  config?: Pick<
    WinessConfig,
    'selectedAgentId' | 'agentPriority' | 'enabledAgents' | 'detectedAgents'
  > | null
): AgentId {
  const enabledAvailable = agents.filter(
    (agent) => isActiveAgentId(agent.id) && agent.available && agent.enabled
  )
  const preferred = enabledAvailable.find((agent) => agent.id === settings.manualAgentId)
  if (preferred) {
    return preferred.id
  }
  if (enabledAvailable.length > 0) {
    return enabledAvailable[0].id
  }
  return resolveFallbackAgentId(config, agents)
}

export function resolveManualModelForNewChat(
  resolvedAgentId: AgentId,
  settings: Pick<ChatSettings, 'manualAgentId' | 'manualModelId'>,
  modelsCache: CliModelsCacheMap,
  hiddenModels?: Partial<Record<AgentId, string[]>>
): string | undefined {
  if (resolvedAgentId !== settings.manualAgentId) {
    return undefined
  }
  const modelId = settings.manualModelId.trim()
  if (!modelId) {
    return undefined
  }
  const hidden = hiddenModels?.[resolvedAgentId] || []
  if (hidden.includes(modelId)) {
    return undefined
  }
  const cachedModels = modelsCache[resolvedAgentId]?.models || []
  if (cachedModels.length > 0 && !cachedModels.some((model) => model.id === modelId)) {
    return undefined
  }
  return modelId
}
