import { AgentId } from './index'

export type UsageQuality = 'reportado' | 'estimado' | 'nao_informado'

export type UsageOrigin = 'chat' | 'agente' | 'rotina' | 'kanban'

export type UsageStatus = 'running' | 'completed' | 'error' | 'cancelled'

export type UsagePeriod = 'today' | '7d' | '30d' | 'this_month' | 'custom'

export type UsageGranularity = 'hour' | 'day'

export type PricingProvider = 'openai' | 'google' | 'anthropic'

export interface PricingSource {
  provider: PricingProvider
  name: string
  url: string
  checkedAt: string
}

export interface ModelPriceEntry {
  displayName: string
  provider: PricingProvider
  inputPer1M: number
  outputPer1M: number
  cacheReadPer1M: number
  sourceUrl: string
  checkedAt: string
  notes?: string
}

export interface PricingTableRow extends ModelPriceEntry {
  model: string
}

export interface PricingTableSnapshot {
  version: number
  updatedAt: string
  currency: 'USD'
  unit: 'per_1m_tokens'
  sources: PricingSource[]
  models: Record<string, ModelPriceEntry>
  entries: PricingTableRow[]
}

export interface UsageInternalCall {
  index?: number
  timestamp: string
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheWriteTokens?: number | null
  reasoningTokens?: number | null
  cacheHit: boolean
  durationMs: number | null
  stepType?: string
}

export interface UsageRecord {
  recordType: 'usage'
  schemaVersion: 1
  id: string
  requestId?: string
  runId?: string
  cli: AgentId
  model: string | null
  requestedModel?: string | null
  origin: UsageOrigin
  status: UsageStatus
  quality: UsageQuality
  startedAt: string
  finishedAt: string
  durationMs: number
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheWriteTokens?: number | null
  reasoningTokens?: number | null
  totalTokens: number | null
  internalCalls: UsageInternalCall[]
  projectId?: string | null
  projectName?: string | null
  sessionId?: string | null
  agentProfileId?: string | null
  agentProfileName?: string | null
  kanbanCardId?: string | null
  exitCode?: number | null
  error?: string | null
  structuredMode: boolean
  fallbackToPlainText: boolean
  promptPreview?: string
}

export interface UsageLimitEvent {
  recordType: 'limit'
  schemaVersion: 1
  id: string
  timestamp: string
  cli: AgentId
  model?: string | null
  origin: UsageOrigin
  projectId?: string | null
  agentProfileId?: string | null
  message: string
  renewalAt: string | null
  renewalText: string | null
}

export interface ActiveUsageExecution {
  id: string
  requestId?: string
  runId?: string
  cli: AgentId
  model: string | null
  requestedModel?: string | null
  origin: UsageOrigin
  status: 'running'
  startedAt: string
  projectId?: string | null
  projectName?: string | null
  sessionId?: string | null
  agentProfileId?: string | null
  agentProfileName?: string | null
  kanbanCardId?: string | null
  promptPreview?: string
  liveInputTokens?: number | null
  liveOutputTokens?: number | null
  liveCacheReadTokens?: number | null
  liveCallsCount?: number
}

export interface UsageStoreChangeEvent {
  kind: 'started' | 'updated' | 'finished' | 'limit'
  activeExecutions: ActiveUsageExecution[]
  record?: UsageRecord
  limitEvent?: UsageLimitEvent
}

export interface UsageDashboardFilter {
  period: UsagePeriod
  customStart?: string
  customEnd?: string
  cli: 'all' | string
  project: 'all' | '__none__' | string
}

export interface UsageDashboardFilterOptions {
  clis: string[]
  projects: string[]
}

export interface UsageTokensCard {
  total: number
  input: number
  output: number
  cache: number
  reportedTotal: number
  estimatedTotal: number
  previousPeriodTotal: number
  deltaPercent: number | null
}

export interface UsageApiEquivalentCard {
  totalUsd: number | null
  unpricedCount: number
  pricingUpdatedAt: string
  pricingSources: PricingSource[]
}

export interface UsageExecutionsCard {
  total: number
  activeCount: number
  unreportedTokensCount: number
}

export interface UsageTopModelCard {
  model: string
  tokens: number
  sharePercent: number
  executions: number
}

export interface UsageTimeSeriesBucket {
  key: string
  label: string
  total: number
  byCli: Record<string, number>
}

export interface UsageTopModelItem {
  model: string
  sharePercent: number
  tokens: number
  costUsd: number | null
  clis: string[]
  executions: number
}

export interface UsageByAgentItem {
  name: string
  tokens: number
  costUsd: number | null
  executions: number
}

export interface UsageByProjectItem {
  project: string
  isNone: boolean
  tokens: number
  costUsd: number | null
  executions: number
}

export interface UsageByTokenType {
  input: number
  output: number
  cache: number
  total: number
}

export interface UsageLimitByCliItem {
  cli: string
  limitHitsInPeriod: number
  lastHitAt: string | null
  resetsAt: string | null
  lastMessage: string | null
}

export interface UsageHistoryItem {
  id: string
  startedAt: string
  finishedAt: string | null
  durationMs: number | null
  origin: UsageOrigin
  agentOrChat: string
  project: string
  isProjectNone: boolean
  cli: string
  model: string | null
  status: UsageStatus
  quality: UsageQuality
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  totalTokens: number | null
  costUsd: number | null
  internalCalls: UsageInternalCall[]
  promptPreview?: string
  error?: string | null
}

export interface UsageDashboardData {
  hasAnyRecords: boolean
  filterOptions: UsageDashboardFilterOptions
  granularity: UsageGranularity
  cards: {
    tokens: UsageTokensCard
    apiEquivalent: UsageApiEquivalentCard
    executions: UsageExecutionsCard
    topModel: UsageTopModelCard | null
  }
  timeSeries: UsageTimeSeriesBucket[]
  topModels: UsageTopModelItem[]
  byAgent: UsageByAgentItem[]
  byProject: UsageByProjectItem[]
  byTokenType: UsageByTokenType
  limitsByCli: UsageLimitByCliItem[]
  history: UsageHistoryItem[]
}

export interface UsageExportCsvResult {
  saved: boolean
  filePath?: string
  rowCount: number
}
