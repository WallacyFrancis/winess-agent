import fs from 'fs'
import path from 'path'
import { AgentId } from '../../renderer/src/types'
import { storageManager, WINESS_DIR } from '../storage'
import {
  ActiveUsageExecution,
  AdapterUsageSummary,
  UsageInternalCall,
  UsageLimitEvent,
  UsageOrigin,
  UsageQuality,
  UsageRecord,
  UsageStatus,
  UsageStoreChangeEvent
} from './types'

export const USAGE_LOG_PATH = path.join(WINESS_DIR, 'usage.jsonl')
export const USAGE_LIMITS_PATH = path.join(WINESS_DIR, 'usage-limits.jsonl')

const RATE_LIMIT_PATTERNS: RegExp[] = [
  /rate[\s_-]?limit\s+exceeded/i,
  /usage\s+limit\s+reached/i,
  /quota\s+exceeded/i,
  /insufficient_quota/i,
  /http\s*429/i,
  /status\s*code\s*429/i,
  /too\s+many\s+requests/i,
  /credit\s+balance\s+is\s+too\s+low/i,
  /exceeded\s+your\s+current\s+quota/i,
  /resource_exhausted/i,
  /out\s+of\s+credits/i,
  /limit\s+reached/i
]

const RENEWAL_PATTERNS: RegExp[] = [
  /(?:resets?|renews?|available|try\s+again)\s+(?:at|on|after)\s+([^\n.;]+)/i,
  /(?:reset|renewal)\s*(?:time|date)?\s*[:=]\s*([^\n.;]+)/i,
  /retry[\s_-]?after\s*[:=]?\s*(\d+\s*(?:s|sec|seconds?|m|min|minutes?|h|hours?)?)/i,
  /\b(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))\b/
]

export function createUsageId(prefix = 'usg'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function truncatePromptPreview(prompt?: string, maxLen = 140): string | undefined {
  if (!prompt) return undefined
  const clean = prompt.replace(/\s+/g, ' ').trim()
  if (!clean) return undefined
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean
}

/**
 * Inspects CLI output/error text for rate/usage limit signals and extracts a
 * renewal timestamp/description when reported by the CLI.
 */
export function extractRateLimitInfo(text: string): {
  isLimit: boolean
  message: string
  renewalAt: string | null
  renewalText: string | null
} {
  if (!text) {
    return { isLimit: false, message: '', renewalAt: null, renewalText: null }
  }

  const isLimit = RATE_LIMIT_PATTERNS.some((re) => re.test(text))
  if (!isLimit) {
    return { isLimit: false, message: '', renewalAt: null, renewalText: null }
  }

  let renewalText: string | null = null
  let renewalAt: string | null = null

  for (const pattern of RENEWAL_PATTERNS) {
    const match = text.match(pattern)
    if (match && match[1]) {
      renewalText = match[1].trim()
      const parsedMs = Date.parse(renewalText)
      if (!Number.isNaN(parsedMs)) {
        renewalAt = new Date(parsedMs).toISOString()
      } else {
        const relMatch = renewalText.match(/^(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hours?)?$/i)
        if (relMatch) {
          const val = Number(relMatch[1])
          const unit = (relMatch[2] || 's').toLowerCase()
          const mult = unit.startsWith('h') ? 3600_000 : unit.startsWith('m') ? 60_000 : 1000
          if (Number.isFinite(val) && val > 0) {
            renewalAt = new Date(Date.now() + val * mult).toISOString()
          }
        }
      }
      break
    }
  }

  const firstLine =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => RATE_LIMIT_PATTERNS.some((re) => re.test(l))) ||
    text.trim().slice(0, 240)

  return {
    isLimit: true,
    message: firstLine.slice(0, 300),
    renewalAt,
    renewalText
  }
}

/**
 * Computes token counts and UsageQuality according to Phase 1 accounting rules:
 * 1. If CLI reported tokens -> quality: 'reportado', exact counts.
 * 2. Else if input or output text exists -> quality: 'estimado', Math.ceil(chars / 4).
 * 3. Else -> quality: 'nao_informado', all token fields null (NEVER 0).
 */
export function resolveTokenAccounting(options: {
  summary?: Partial<AdapterUsageSummary> | null
  inputText?: string
  outputText?: string
}): {
  quality: UsageQuality
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheWriteTokens: number | null
  reasoningTokens: number | null
  totalTokens: number | null
} {
  const s = options.summary
  const hasReportedInput = typeof s?.inputTokens === 'number' && Number.isFinite(s.inputTokens)
  const hasReportedOutput = typeof s?.outputTokens === 'number' && Number.isFinite(s.outputTokens)
  const hasReportedTotal = typeof s?.totalTokens === 'number' && Number.isFinite(s.totalTokens)

  if (hasReportedInput || hasReportedOutput || hasReportedTotal) {
    const inputTokens = hasReportedInput ? Math.max(0, Math.round(s!.inputTokens!)) : null
    const outputTokens = hasReportedOutput ? Math.max(0, Math.round(s!.outputTokens!)) : null
    const cacheReadTokens =
      typeof s?.cacheReadTokens === 'number' && Number.isFinite(s.cacheReadTokens)
        ? Math.max(0, Math.round(s.cacheReadTokens))
        : null
    const cacheWriteTokens =
      typeof s?.cacheWriteTokens === 'number' && Number.isFinite(s.cacheWriteTokens)
        ? Math.max(0, Math.round(s.cacheWriteTokens))
        : null
    const reasoningTokens =
      typeof s?.reasoningTokens === 'number' && Number.isFinite(s.reasoningTokens)
        ? Math.max(0, Math.round(s.reasoningTokens))
        : null

    const totalTokens = hasReportedTotal
      ? Math.max(0, Math.round(s!.totalTokens!))
      : inputTokens !== null || outputTokens !== null
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : null

    return {
      quality: 'reportado',
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      reasoningTokens,
      totalTokens
    }
  }

  const inputChars = (options.inputText || '').length
  const outputChars = (options.outputText || '').length

  if (inputChars > 0 || outputChars > 0) {
    const inputTokens = inputChars > 0 ? Math.ceil(inputChars / 4) : null
    const outputTokens = outputChars > 0 ? Math.ceil(outputChars / 4) : null
    const totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0)
    return {
      quality: 'estimado',
      inputTokens,
      outputTokens,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
      totalTokens
    }
  }

  return {
    quality: 'nao_informado',
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    totalTokens: null
  }
}

function isValidUsageRecord(obj: unknown): obj is UsageRecord {
  if (!obj || typeof obj !== 'object') return false
  const rec = obj as Record<string, unknown>
  return (
    typeof rec.id === 'string' &&
    typeof rec.cli === 'string' &&
    typeof rec.origin === 'string' &&
    typeof rec.status === 'string' &&
    typeof rec.quality === 'string' &&
    typeof rec.startedAt === 'string'
  )
}

function isValidUsageLimitEvent(obj: unknown): obj is UsageLimitEvent {
  if (!obj || typeof obj !== 'object') return false
  const rec = obj as Record<string, unknown>
  return (
    typeof rec.id === 'string' &&
    typeof rec.cli === 'string' &&
    typeof rec.timestamp === 'string' &&
    typeof rec.message === 'string'
  )
}

export class UsageStore {
  private activeExecutions = new Map<string, ActiveUsageExecution>()
  private listeners = new Set<(event: UsageStoreChangeEvent) => void>()

  addListener(listener: (event: UsageStoreChangeEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: UsageStoreChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch (err) {
        console.warn('[Winess UsageStore] Listener threw an error:', err)
      }
    }
  }

  /** Zera o histórico de consumo e limites; execuções ativas não são afetadas. */
  clearAll(filePaths: string[] = [USAGE_LOG_PATH, USAGE_LIMITS_PATH]): void {
    for (const filePath of filePaths) {
      if (!fs.existsSync(filePath)) continue
      // tmp + rename: atômico e substitui um symlink em vez de escrever através dele.
      const tmpPath = `${filePath}.tmp`
      fs.writeFileSync(tmpPath, '', 'utf-8')
      fs.renameSync(tmpPath, filePath)
    }
    this.emit({ kind: 'finished', activeExecutions: this.getActiveExecutions() })
  }

  getActiveExecutions(): ActiveUsageExecution[] {
    return Array.from(this.activeExecutions.values())
  }

  startExecution(input: Omit<ActiveUsageExecution, 'status'>): ActiveUsageExecution {
    const entry: ActiveUsageExecution = {
      ...input,
      status: 'running'
    }
    this.activeExecutions.set(entry.id, entry)
    this.emit({
      kind: 'started',
      activeExecutions: this.getActiveExecutions()
    })
    return entry
  }

  updateExecution(
    id: string,
    patch: Partial<Omit<ActiveUsageExecution, 'id' | 'status'>>
  ): ActiveUsageExecution | null {
    const existing = this.activeExecutions.get(id)
    if (!existing) return null
    const updated: ActiveUsageExecution = {
      ...existing,
      ...patch
    }
    this.activeExecutions.set(id, updated)
    this.emit({
      kind: 'updated',
      activeExecutions: this.getActiveExecutions()
    })
    return updated
  }

  /**
   * Appends a completed/errored/cancelled UsageRecord to ~/.winess/usage.jsonl
   * strictly in append-only mode (never editing or deleting existing lines).
   */
  appendRecord(record: UsageRecord, filePath = USAGE_LOG_PATH): UsageRecord {
    storageManager.ensureDir()
    const line = `${JSON.stringify(record)}\n`
    fs.appendFileSync(filePath, line, 'utf-8')
    return record
  }

  /**
   * Marks an active execution as finished, appends its final UsageRecord to
   * ~/.winess/usage.jsonl, and notifies listeners.
   */
  finishExecution(
    id: string,
    params: {
      status: Exclude<UsageStatus, 'running'>
      finishedAt?: string
      model?: string | null
      summary?: Partial<AdapterUsageSummary> | null
      inputText?: string
      outputText?: string
      exitCode?: number | null
      error?: string | null
      structuredMode: boolean
      fallbackToPlainText: boolean
      fallbackMeta?: {
        cli: AgentId
        origin: UsageOrigin
        startedAt: string
        requestedModel?: string | null
        projectId?: string | null
        projectName?: string | null
        sessionId?: string | null
        agentProfileId?: string | null
        agentProfileName?: string | null
        kanbanCardId?: string | null
        requestId?: string
        runId?: string
        promptPreview?: string
      }
    }
  ): UsageRecord {
    const active = this.activeExecutions.get(id)
    this.activeExecutions.delete(id)

    const finishedAt = params.finishedAt || new Date().toISOString()
    const startedAt = active?.startedAt || params.fallbackMeta?.startedAt || finishedAt
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt))

    const accounting = resolveTokenAccounting({
      summary: params.summary,
      inputText: params.inputText,
      outputText: params.outputText
    })

    const resolvedModel =
      params.model ||
      params.summary?.model ||
      active?.model ||
      active?.requestedModel ||
      params.fallbackMeta?.requestedModel ||
      null

    const internalCalls: UsageInternalCall[] = Array.isArray(params.summary?.internalCalls)
      ? params.summary!.internalCalls!
      : []

    const record: UsageRecord = {
      recordType: 'usage',
      schemaVersion: 1,
      id,
      requestId: active?.requestId ?? params.fallbackMeta?.requestId,
      runId: active?.runId ?? params.fallbackMeta?.runId,
      cli: active?.cli ?? params.fallbackMeta?.cli ?? 'codex',
      model: resolvedModel && resolvedModel !== 'default' ? resolvedModel : null,
      requestedModel: active?.requestedModel ?? params.fallbackMeta?.requestedModel ?? null,
      origin: active?.origin ?? params.fallbackMeta?.origin ?? 'chat',
      status: params.status,
      quality: accounting.quality,
      startedAt,
      finishedAt,
      durationMs,
      inputTokens: accounting.inputTokens,
      outputTokens: accounting.outputTokens,
      cacheReadTokens: accounting.cacheReadTokens,
      cacheWriteTokens: accounting.cacheWriteTokens,
      reasoningTokens: accounting.reasoningTokens,
      totalTokens: accounting.totalTokens,
      internalCalls,
      projectId: active?.projectId ?? params.fallbackMeta?.projectId ?? null,
      projectName: active?.projectName ?? params.fallbackMeta?.projectName ?? null,
      sessionId: active?.sessionId ?? params.fallbackMeta?.sessionId ?? null,
      agentProfileId: active?.agentProfileId ?? params.fallbackMeta?.agentProfileId ?? null,
      agentProfileName: active?.agentProfileName ?? params.fallbackMeta?.agentProfileName ?? null,
      kanbanCardId: active?.kanbanCardId ?? params.fallbackMeta?.kanbanCardId ?? null,
      exitCode: params.exitCode ?? null,
      error: params.error ?? null,
      structuredMode: params.structuredMode,
      fallbackToPlainText: params.fallbackToPlainText,
      promptPreview: active?.promptPreview ?? params.fallbackMeta?.promptPreview
    }

    try {
      this.appendRecord(record)
    } catch (err) {
      console.error('[Winess UsageStore] Failed to append usage record:', err)
    }

    this.emit({
      kind: 'finished',
      activeExecutions: this.getActiveExecutions(),
      record
    })

    return record
  }

  /**
   * Appends a rate/usage limit event to ~/.winess/usage-limits.jsonl (append-only).
   */
  recordLimitEvent(
    input: Omit<UsageLimitEvent, 'recordType' | 'schemaVersion' | 'id' | 'timestamp'> & {
      id?: string
      timestamp?: string
    },
    filePath = USAGE_LIMITS_PATH
  ): UsageLimitEvent {
    const event: UsageLimitEvent = {
      recordType: 'limit',
      schemaVersion: 1,
      id: input.id || createUsageId('lim'),
      timestamp: input.timestamp || new Date().toISOString(),
      cli: input.cli,
      model: input.model ?? null,
      origin: input.origin,
      projectId: input.projectId ?? null,
      agentProfileId: input.agentProfileId ?? null,
      message: input.message,
      renewalAt: input.renewalAt ?? null,
      renewalText: input.renewalText ?? null
    }

    try {
      storageManager.ensureDir()
      fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, 'utf-8')
    } catch (err) {
      console.error('[Winess UsageStore] Failed to append usage limit event:', err)
    }

    this.emit({
      kind: 'limit',
      activeExecutions: this.getActiveExecutions(),
      limitEvent: event
    })

    return event
  }

  /**
   * Tolerant JSONL reader for ~/.winess/usage.jsonl.
   * Silently ignores empty lines and any corrupted/truncated line (such as an
   * interrupted last line) without throwing.
   */
  readUsageRecords(options?: {
    since?: string
    until?: string
    filePath?: string
  }): UsageRecord[] {
    const filePath = options?.filePath || USAGE_LOG_PATH
    if (!fs.existsSync(filePath)) return []

    let raw = ''
    try {
      raw = fs.readFileSync(filePath, 'utf-8')
    } catch (err) {
      console.warn('[Winess UsageStore] Failed to read usage.jsonl:', err)
      return []
    }

    const sinceMs = options?.since ? Date.parse(options.since) : Number.NaN
    const untilMs = options?.until ? Date.parse(options.until) : Number.NaN

    const records: UsageRecord[] = []
    const lines = raw.split(/\r?\n/)

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      if (!trimmed) continue
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (!isValidUsageRecord(parsed)) continue
        if (!Number.isNaN(sinceMs) || !Number.isNaN(untilMs)) {
          const ts = Date.parse(parsed.startedAt)
          if (!Number.isNaN(sinceMs) && (Number.isNaN(ts) || ts < sinceMs)) continue
          if (!Number.isNaN(untilMs) && (Number.isNaN(ts) || ts > untilMs)) continue
        }
        records.push(parsed)
      } catch {
        // Tolerant reader: ignore corrupted/truncated lines (e.g. crash mid-write on last line)
        if (i < lines.length - 1) {
          console.warn(`[Winess UsageStore] Ignored malformed JSONL line ${i + 1} in ${filePath}`)
        }
      }
    }

    return records
  }

  /**
   * Tolerant JSONL reader for ~/.winess/usage-limits.jsonl.
   */
  readUsageLimitEvents(options?: {
    since?: string
    filePath?: string
  }): UsageLimitEvent[] {
    const filePath = options?.filePath || USAGE_LIMITS_PATH
    if (!fs.existsSync(filePath)) return []

    let raw = ''
    try {
      raw = fs.readFileSync(filePath, 'utf-8')
    } catch (err) {
      console.warn('[Winess UsageStore] Failed to read usage-limits.jsonl:', err)
      return []
    }

    const sinceMs = options?.since ? Date.parse(options.since) : Number.NaN
    const events: UsageLimitEvent[] = []
    const lines = raw.split(/\r?\n/)

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      if (!trimmed) continue
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (!isValidUsageLimitEvent(parsed)) continue
        if (!Number.isNaN(sinceMs)) {
          const ts = Date.parse(parsed.timestamp)
          if (Number.isNaN(ts) || ts < sinceMs) continue
        }
        events.push(parsed)
      } catch {
        // Tolerant reader: ignore corrupted/truncated lines
      }
    }

    return events
  }
}

export const usageStore = new UsageStore()
