import { AgentId, AgentInfo, RoutingMode, WinessConfig } from '../renderer/src/types'

export const DEFAULT_AGENT_PRIORITY = [
  'cursor',
  'codex',
  'antigravity',
  'gemini',
  'claude'
] as const

export type ActiveAgentId = (typeof DEFAULT_AGENT_PRIORITY)[number]

export const RETIRED_KIMIKA_AGENT_ID: AgentId = 'kimika'

export const RETIRED_KIMIKA_ERROR_MESSAGE =
  'Kimika foi aposentado no Winess; escolha outro provider'

export type FallbackConfigInput = Partial<
  Pick<WinessConfig, 'selectedAgentId' | 'agentPriority' | 'enabledAgents' | 'detectedAgents'>
>

const ACTIVE_AGENT_ID_SET: ReadonlySet<string> = new Set<string>(DEFAULT_AGENT_PRIORITY)

export function isActiveAgentId(id: unknown): id is ActiveAgentId {
  return typeof id === 'string' && ACTIVE_AGENT_ID_SET.has(id)
}

function extractExecutableBaseName(executablePath: string): string {
  const trimmed = executablePath.trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/[/\\]/)
  const last = parts[parts.length - 1] || ''
  return last.toLowerCase().replace(/\.(exe|cmd|bat)$/, '')
}

export function isRetiredProvider(id?: unknown, executablePath?: string | null): boolean {
  if (id === RETIRED_KIMIKA_AGENT_ID) {
    return true
  }
  if (typeof executablePath === 'string' && executablePath.trim().length > 0) {
    const baseName = extractExecutableBaseName(executablePath)
    if (baseName === RETIRED_KIMIKA_AGENT_ID || baseName.startsWith('kimi')) {
      return true
    }
  }
  return false
}

export function buildNormalizedPriorityOrder(
  agentPriority?: readonly AgentId[] | null
): ActiveAgentId[] {
  const normalized: ActiveAgentId[] = []
  const seen = new Set<ActiveAgentId>()

  if (Array.isArray(agentPriority)) {
    for (const id of agentPriority) {
      if (isActiveAgentId(id) && !seen.has(id)) {
        seen.add(id)
        normalized.push(id)
      }
    }
  }

  for (const id of DEFAULT_AGENT_PRIORITY) {
    if (!seen.has(id)) {
      seen.add(id)
      normalized.push(id)
    }
  }

  return normalized
}

export function sortAgentsByPriority<T extends { id: AgentId }>(
  agents: readonly T[],
  priorityOrder?: readonly AgentId[] | null
): T[] {
  const order = buildNormalizedPriorityOrder(priorityOrder)
  const indexMap = new Map<ActiveAgentId, number>()
  order.forEach((id, idx) => indexMap.set(id, idx))

  return agents
    .filter((agent) => isActiveAgentId(agent.id))
    .slice()
    .sort((a, b) => {
      const idxA = indexMap.get(a.id as ActiveAgentId) ?? order.length
      const idxB = indexMap.get(b.id as ActiveAgentId) ?? order.length
      return idxA - idxB
    })
}

export function resolveFallbackAgentId(
  config?: FallbackConfigInput | null,
  availableAgents?: readonly Pick<AgentInfo, 'id' | 'available' | 'enabled'>[]
): ActiveAgentId {
  // 1. Valid selectedAgentId on config
  if (isActiveAgentId(config?.selectedAgentId)) {
    return config.selectedAgentId
  }

  // 2. Normalized priority order
  const priority = buildNormalizedPriorityOrder(config?.agentPriority)

  // 3. Live availableAgents list (if provided and non-empty)
  if (availableAgents && availableAgents.length > 0) {
    const byId = new Map<ActiveAgentId, Pick<AgentInfo, 'id' | 'available' | 'enabled'>>()
    for (const agent of availableAgents) {
      if (isActiveAgentId(agent.id)) {
        byId.set(agent.id, agent)
      }
    }

    for (const id of priority) {
      const info = byId.get(id)
      if (info && info.available && info.enabled) {
        return id
      }
    }

    for (const id of priority) {
      const info = byId.get(id)
      if (info && info.available) {
        return id
      }
    }
  }

  // 4. Persisted fields in config
  const enabledSet = new Set<ActiveAgentId>()
  if (Array.isArray(config?.enabledAgents)) {
    for (const id of config.enabledAgents) {
      if (isActiveAgentId(id)) {
        enabledSet.add(id)
      }
    }
  }

  const detected =
    config?.detectedAgents &&
    typeof config.detectedAgents === 'object' &&
    !Array.isArray(config.detectedAgents)
      ? config.detectedAgents
      : undefined

  if (enabledSet.size > 0) {
    for (const id of priority) {
      if (enabledSet.has(id) && (!detected || !(id in detected) || Boolean(detected[id]?.available))) {
        return id
      }
    }
  }

  if (detected) {
    for (const id of priority) {
      if (Boolean(detected[id]?.available)) {
        return id
      }
    }
  }

  // 5. Final fallback
  return 'codex'
}

export function migrateWinessConfig(
  rawConfig: unknown,
  fallbackWorkingDir = '',
  nowIso = new Date().toISOString()
): { config: WinessConfig; changed: boolean } | null {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return null
  }

  const raw = rawConfig as Record<string, unknown>
  let changed = false

  // agentPriority
  const rawPriority = Array.isArray(raw.agentPriority) ? (raw.agentPriority as AgentId[]) : null
  const nextPriority = buildNormalizedPriorityOrder(rawPriority)
  if (
    !rawPriority ||
    rawPriority.length !== nextPriority.length ||
    rawPriority.some((id, idx) => id !== nextPriority[idx])
  ) {
    changed = true
  }

  // enabledAgents (with legacy selectedAgents support)
  const hasLegacySelectedAgents = 'selectedAgents' in raw
  if (hasLegacySelectedAgents) {
    changed = true
  }
  const sourceEnabled = Array.isArray(raw.enabledAgents)
    ? raw.enabledAgents
    : Array.isArray(raw.selectedAgents)
      ? raw.selectedAgents
      : null

  const nextEnabled: ActiveAgentId[] = []
  const seenEnabled = new Set<ActiveAgentId>()
  if (sourceEnabled) {
    for (const item of sourceEnabled) {
      if (isActiveAgentId(item) && !seenEnabled.has(item)) {
        seenEnabled.add(item)
        nextEnabled.push(item)
      }
    }
  }
  if (
    !Array.isArray(raw.enabledAgents) ||
    raw.enabledAgents.length !== nextEnabled.length ||
    raw.enabledAgents.some((id, idx) => id !== nextEnabled[idx])
  ) {
    changed = true
  }

  // detectedAgents
  let nextDetected: WinessConfig['detectedAgents']
  if (
    raw.detectedAgents &&
    typeof raw.detectedAgents === 'object' &&
    !Array.isArray(raw.detectedAgents)
  ) {
    nextDetected = { ...(raw.detectedAgents as WinessConfig['detectedAgents']) }
    if (RETIRED_KIMIKA_AGENT_ID in nextDetected) {
      delete nextDetected[RETIRED_KIMIKA_AGENT_ID]
      changed = true
    }
  } else {
    nextDetected = {}
    changed = true
  }

  // selectedModels
  let nextSelectedModels: WinessConfig['selectedModels'] = undefined
  if (
    raw.selectedModels &&
    typeof raw.selectedModels === 'object' &&
    !Array.isArray(raw.selectedModels)
  ) {
    nextSelectedModels = { ...(raw.selectedModels as Partial<Record<AgentId, string>>) }
    if (RETIRED_KIMIKA_AGENT_ID in nextSelectedModels) {
      delete nextSelectedModels[RETIRED_KIMIKA_AGENT_ID]
      changed = true
    }
  }

  // hiddenModels
  let nextHiddenModels: WinessConfig['hiddenModels'] = undefined
  if (
    raw.hiddenModels &&
    typeof raw.hiddenModels === 'object' &&
    !Array.isArray(raw.hiddenModels)
  ) {
    nextHiddenModels = { ...(raw.hiddenModels as Partial<Record<AgentId, string[]>>) }
    if (RETIRED_KIMIKA_AGENT_ID in nextHiddenModels) {
      delete nextHiddenModels[RETIRED_KIMIKA_AGENT_ID]
      changed = true
    }
  }

  // selectedAgentId
  let nextSelectedAgentId: ActiveAgentId
  if (isActiveAgentId(raw.selectedAgentId)) {
    nextSelectedAgentId = raw.selectedAgentId
  } else {
    nextSelectedAgentId = resolveFallbackAgentId({
      selectedAgentId: undefined,
      agentPriority: nextPriority,
      enabledAgents: nextEnabled,
      detectedAgents: nextDetected
    })
    changed = true
  }

  // Required scalar fields for partial/empty legacy configs
  const version = typeof raw.version === 'string' && raw.version.trim() ? raw.version : '1.0.0'
  if (raw.version !== version) {
    changed = true
  }

  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : nowIso
  if (raw.createdAt !== createdAt) {
    changed = true
  }

  const existingUpdatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : ''
  if (!existingUpdatedAt) {
    changed = true
  }

  const routingMode: RoutingMode =
    raw.routingMode === 'AUTO' || raw.routingMode === 'MANUAL' ? raw.routingMode : 'AUTO'
  if (raw.routingMode !== routingMode) {
    changed = true
  }

  const workingDirectory =
    typeof raw.workingDirectory === 'string' ? raw.workingDirectory : fallbackWorkingDir
  if (raw.workingDirectory !== workingDirectory) {
    changed = true
  }

  // Preserve extra known/unknown fields except legacy selectedAgents
  const rest: Record<string, unknown> = { ...raw }
  delete rest.selectedAgents

  const migrated: WinessConfig = {
    ...(rest as Partial<WinessConfig>),
    version,
    createdAt,
    updatedAt: changed ? nowIso : existingUpdatedAt,
    routingMode,
    selectedAgentId: nextSelectedAgentId,
    enabledAgents: nextEnabled,
    agentPriority: nextPriority,
    workingDirectory,
    detectedAgents: nextDetected
  }

  if (nextSelectedModels !== undefined) {
    migrated.selectedModels = nextSelectedModels
  } else {
    delete migrated.selectedModels
  }

  if (nextHiddenModels !== undefined) {
    migrated.hiddenModels = nextHiddenModels
  } else {
    delete migrated.hiddenModels
  }

  return { config: migrated, changed }
}
