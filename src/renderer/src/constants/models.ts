import {
  AgentId,
  CliModelOption,
  CliModelsCacheMap,
  ProviderModelOption
} from '../types'

export const DEFAULT_MODEL_OPTION: CliModelOption = {
  id: 'default',
  label: 'Padrão da CLI',
  description: 'Usa o modelo padrão configurado no CLI local',
  isDefault: true
}

export interface VisibleModelsOptions {
  hiddenModelIds?: readonly string[]
  selectedModelId?: string
}

export function getDynamicModelsForProvider(
  cache: CliModelsCacheMap | undefined | null,
  agentId: AgentId
): CliModelOption[] {
  const dynamicList = cache?.[agentId]?.models || []
  const filtered = dynamicList.filter((m) => m.id !== 'default')
  return [DEFAULT_MODEL_OPTION, ...filtered]
}

export function getVisibleModelsForProvider(
  cache: CliModelsCacheMap | undefined | null,
  agentId: AgentId,
  options?: VisibleModelsOptions
): CliModelOption[] {
  const models = getDynamicModelsForProvider(cache, agentId)
  const hiddenSet = new Set(
    (options?.hiddenModelIds || [])
      .map((id) => (typeof id === 'string' ? id.trim() : ''))
      .filter((id) => id.length > 0)
  )
  if (hiddenSet.size === 0) {
    return models
  }

  const selected = typeof options?.selectedModelId === 'string' ? options.selectedModelId.trim() : ''

  return models.filter((m) => {
    const trimmedId = m.id.trim()
    if (trimmedId === 'default' || m.isDefault) {
      return true
    }
    if (selected && trimmedId === selected) {
      return true
    }
    return !hiddenSet.has(trimmedId)
  })
}

export function resolveModelOption(
  cache: CliModelsCacheMap | undefined | null,
  agentId: AgentId,
  modelId?: string,
  fallbackLabel?: string
): CliModelOption {
  if (!modelId || modelId === 'default') {
    return DEFAULT_MODEL_OPTION
  }
  const models = getDynamicModelsForProvider(cache, agentId)
  const found = models.find((m) => m.id === modelId)
  if (found) {
    return found
  }
  return {
    id: modelId,
    label: fallbackLabel || modelId,
    isDefault: false
  }
}

export function isModelAvailableInCache(
  cache: CliModelsCacheMap | undefined | null,
  agentId: AgentId,
  modelId?: string
): boolean {
  if (!modelId || modelId === 'default') return true
  const entry = cache?.[agentId]
  if (!entry) return true
  if (entry.source !== 'none' && entry.source !== 'error' && entry.models.length > 0) {
    return entry.models.some((m) => m.id === modelId)
  }
  return true
}

export function getModelsForProvider(
  agentId: AgentId,
  cache?: CliModelsCacheMap | null
): ProviderModelOption[] {
  return getDynamicModelsForProvider(cache, agentId)
}

export function getModelOption(
  agentId: AgentId,
  modelId?: string,
  cache?: CliModelsCacheMap | null
): ProviderModelOption {
  return resolveModelOption(cache, agentId, modelId)
}
