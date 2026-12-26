import { AgentId } from '../../renderer/src/types'

/**
 * Quality indicator for token accounting:
 * - 'reportado': Exact token counts reported by the CLI in structured output.
 * - 'estimado': Estimated via Math.ceil(chars / 4) from input/output text when CLI omits tokens.
 * - 'nao_informado': Neither CLI tokens nor text were available; token fields are null (NEVER 0).
 */
export type UsageQuality = 'reportado' | 'estimado' | 'nao_informado'

/**
 * Origin of the CLI execution within Winess Agent.
 */
export type UsageOrigin = 'chat' | 'agente' | 'rotina' | 'kanban'

/**
 * Lifecycle status of a tracked usage execution.
 */
export type UsageStatus = 'running' | 'completed' | 'error' | 'cancelled'

/**
 * A single internal LLM/agent step or turn exposed by a CLI's structured event stream.
 */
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

/**
 * Persisted append-only record stored as one JSON line in ~/.winess/usage.jsonl.
 * When quality === 'nao_informado', all token fields MUST be null (never 0) so
 * aggregators exclude them from totals.
 */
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

/**
 * Persisted append-only rate/usage limit event stored in ~/.winess/usage-limits.jsonl.
 */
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

/**
 * In-memory representation of a currently running CLI execution so the UI can
 * display "em execução" in real time before the final UsageRecord is appended.
 */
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

/**
 * Notification payload emitted by UsageStore whenever active executions,
 * completed records, or limit events change.
 */
export interface UsageStoreChangeEvent {
  kind: 'started' | 'updated' | 'finished' | 'limit'
  activeExecutions: ActiveUsageExecution[]
  record?: UsageRecord
  limitEvent?: UsageLimitEvent
}

/**
 * Summary extracted by a structured CLI stream adapter at the end of a subprocess run.
 */
export interface AdapterUsageSummary {
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheWriteTokens: number | null
  reasoningTokens: number | null
  totalTokens: number | null
  internalCalls: UsageInternalCall[]
  parsedStructuredEvents: boolean
  hadNonJsonOutput: boolean
  rejectedStructuredFlags: boolean
  emittedText: string
  structuredError?: string | null
}

export interface AdapterParserCallbacks {
  onTextChunk: (text: string) => void
  onModelDetected?: (model: string) => void
  onCallRecorded?: (call: UsageInternalCall) => void
  onLimitDetected?: (info: {
    message: string
    renewalAt: string | null
    renewalText: string | null
  }) => void
}

export interface StructuredStreamParser {
  pushStdout(chunk: string): void
  pushStderr(chunk: string): void
  finish(): AdapterUsageSummary
}

export interface StructuredStreamAdapter {
  readonly cliId: AgentId
  readonly supportsStructured: boolean
  /**
   * Returns a new args array with structured output flags applied.
   * Does not mutate the input array.
   */
  applyStructuredArgs(args: string[], executable?: string): string[]
  /**
   * Creates a stateful line-buffered parser for one CLI subprocess run.
   */
  createParser(callbacks: AdapterParserCallbacks): StructuredStreamParser
}
