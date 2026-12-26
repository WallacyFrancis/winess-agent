import path from 'path'
import { extractRateLimitInfo } from '../store'
import {
  AdapterParserCallbacks,
  AdapterUsageSummary,
  StructuredStreamAdapter,
  StructuredStreamParser,
  UsageInternalCall
} from '../types'

/**
 * Cursor Agent CLI (`cursor-agent`) structured stream adapter
 * (`cursor-agent -p ... --output-format stream-json --stream-partial-output`).
 *
 * Flags used:
 *     -p, --print
 *     --output-format <format>     text | json | stream-json (only works with --print)
 *     --stream-partial-output      Stream partial output as individual text deltas
 *                                  (only works with --print and stream-json format)
 *
 * This parser follows Cursor Agent's documented stream-json events (`system` init with
 * `model`, `assistant` delta/message chunks with optional `usage`, `result` with
 * `duration_ms`/`result`/`usage`, and `error`), passes any non-JSON lines through
 * untouched, and falls back to plain-text / estimated token accounting whenever token
 * counts are not emitted.
 */

const FLAG_REJECTION_RE =
  /(?:unknown\s+option|unrecognized\s+option|invalid\s+option|unexpected\s+argument)[^\n]*(?:--output-format|--stream-partial-output)/i

function toFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    let out = ''
    for (const block of content) {
      if (typeof block === 'string') {
        out += block
      } else if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>
        if (b.type === 'text' && typeof b.text === 'string') {
          out += b.text
        }
      }
    }
    return out
  }
  return ''
}

class CursorStreamParser implements StructuredStreamParser {
  private buffer = ''
  private emittedText = ''
  private hadPartialDelta = false
  private model: string | null = null
  private inputTokens: number | null = null
  private outputTokens: number | null = null
  private cacheReadTokens: number | null = null
  private cacheWriteTokens: number | null = null
  private totalTokens: number | null = null
  private internalCalls: UsageInternalCall[] = []
  private parsedStructuredEvents = false
  private hadNonJsonOutput = false
  private rejectedStructuredFlags = false
  private structuredError: string | null = null

  constructor(private readonly callbacks: AdapterParserCallbacks) {}

  pushStdout(chunk: string): void {
    this.buffer += chunk
    let newlineIdx = this.buffer.indexOf('\n')
    while (newlineIdx !== -1) {
      const line = this.buffer.slice(0, newlineIdx)
      this.buffer = this.buffer.slice(newlineIdx + 1)
      this.processLine(line)
      newlineIdx = this.buffer.indexOf('\n')
    }
  }

  pushStderr(chunk: string): void {
    if (FLAG_REJECTION_RE.test(chunk)) {
      this.rejectedStructuredFlags = true
    }
    const limit = extractRateLimitInfo(chunk)
    if (limit.isLimit) {
      this.callbacks.onLimitDetected?.({
        message: limit.message,
        renewalAt: limit.renewalAt,
        renewalText: limit.renewalText
      })
    }
  }

  private emitText(text: string): void {
    if (!text) return
    this.emittedText += text
    this.callbacks.onTextChunk(text)
  }

  private detectModel(candidate: unknown): void {
    if (typeof candidate === 'string' && candidate.trim()) {
      this.model = candidate.trim()
      this.callbacks.onModelDetected?.(this.model)
    }
  }

  private ingestUsage(
    usage: Record<string, unknown> | undefined,
    opts?: { durationMs?: number | null; stepType?: string; isFinalSummary?: boolean }
  ): void {
    if (!usage || typeof usage !== 'object') return

    const inp = toFiniteNumber(usage.input_tokens ?? usage.prompt_tokens)
    const out = toFiniteNumber(usage.output_tokens ?? usage.completion_tokens)
    const cacheRead = toFiniteNumber(
      usage.cache_read_input_tokens ?? usage.cache_read_tokens ?? usage.cached_input_tokens
    )
    const cacheWrite = toFiniteNumber(
      usage.cache_creation_input_tokens ?? usage.cache_write_input_tokens
    )
    const total = toFiniteNumber(usage.total_tokens)

    if (inp === null && out === null && total === null) return

    if (opts?.isFinalSummary) {
      if (inp !== null) this.inputTokens = inp
      if (out !== null) this.outputTokens = out
      if (cacheRead !== null) this.cacheReadTokens = cacheRead
      if (cacheWrite !== null) this.cacheWriteTokens = cacheWrite
      if (total !== null) this.totalTokens = total
    } else {
      if (inp !== null) this.inputTokens = (this.inputTokens ?? 0) + inp
      if (out !== null) this.outputTokens = (this.outputTokens ?? 0) + out
      if (cacheRead !== null) this.cacheReadTokens = (this.cacheReadTokens ?? 0) + cacheRead
      if (cacheWrite !== null) this.cacheWriteTokens = (this.cacheWriteTokens ?? 0) + cacheWrite

      const call: UsageInternalCall = {
        index: this.internalCalls.length,
        timestamp: new Date().toISOString(),
        model: this.model,
        inputTokens: inp,
        outputTokens: out,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite,
        cacheHit: (cacheRead ?? 0) > 0,
        durationMs: opts?.durationMs ?? null,
        stepType: opts?.stepType
      }
      this.internalCalls.push(call)
      this.callbacks.onCallRecorded?.(call)
    }
  }

  private processLine(rawLine: string): void {
    const trimmed = rawLine.trim()
    if (!trimmed) return

    if (FLAG_REJECTION_RE.test(trimmed)) {
      this.rejectedStructuredFlags = true
    }

    if (!trimmed.startsWith('{')) {
      this.hadNonJsonOutput = true
      this.emitText(`${rawLine}\n`)
      return
    }

    let event: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        this.hadNonJsonOutput = true
        this.emitText(`${rawLine}\n`)
        return
      }
      event = parsed as Record<string, unknown>
    } catch {
      this.hadNonJsonOutput = true
      this.emitText(`${rawLine}\n`)
      return
    }

    const type = typeof event.type === 'string' ? event.type : ''
    if (!type) {
      this.hadNonJsonOutput = true
      this.emitText(`${rawLine}\n`)
      return
    }

    this.parsedStructuredEvents = true
    this.detectModel(event.model)

    if (type === 'system') {
      return
    }

    if (type === 'assistant') {
      const msg = event.message as Record<string, unknown> | undefined
      this.detectModel(msg?.model)

      const isPartial = typeof event.timestamp_ms === 'number' || event.partial === true
      const text =
        (typeof (event.delta as Record<string, unknown> | undefined)?.text === 'string'
          ? String((event.delta as Record<string, unknown>).text)
          : '') ||
        extractTextFromMessageContent(msg?.content) ||
        (typeof event.text === 'string' ? event.text : '')

      if (text) {
        if (isPartial) {
          this.hadPartialDelta = true
          this.emitText(text)
        } else if (!this.hadPartialDelta) {
          this.emitText(text)
        } else if (text.startsWith(this.emittedText) && text.length > this.emittedText.length) {
          this.emitText(text.slice(this.emittedText.length))
        }
      }

      const usage = (msg?.usage || event.usage) as Record<string, unknown> | undefined
      if (usage && !isPartial) {
        this.ingestUsage(usage, { stepType: 'assistant' })
      }
      return
    }

    if (type === 'result') {
      const resText = typeof event.result === 'string' ? event.result : ''
      if (resText && !this.emittedText) {
        this.emitText(resText)
      }

      const durationMs = toFiniteNumber(event.duration_ms)
      const usage = event.usage as Record<string, unknown> | undefined
      if (usage) {
        this.ingestUsage(usage, { durationMs, stepType: 'result', isFinalSummary: true })
      }

      if (event.is_error === true) {
        const errMsg = resText || (typeof event.error === 'string' ? event.error : 'Cursor error')
        this.structuredError = errMsg
        const limit = extractRateLimitInfo(errMsg)
        if (limit.isLimit) {
          this.callbacks.onLimitDetected?.({
            message: limit.message,
            renewalAt: limit.renewalAt,
            renewalText: limit.renewalText
          })
        }
      }
      return
    }

    if (type === 'error') {
      const errMsg =
        (typeof event.message === 'string' && event.message) ||
        (typeof event.error === 'string' && event.error) ||
        ''
      if (errMsg) {
        this.structuredError = errMsg
        const limit = extractRateLimitInfo(errMsg)
        if (limit.isLimit) {
          this.callbacks.onLimitDetected?.({
            message: limit.message,
            renewalAt: limit.renewalAt,
            renewalText: limit.renewalText
          })
        }
      }
    }
  }

  finish(): AdapterUsageSummary {
    if (this.buffer.trim()) {
      this.processLine(this.buffer)
      this.buffer = ''
    }

    const totalTokens =
      this.totalTokens !== null
        ? this.totalTokens
        : this.inputTokens !== null || this.outputTokens !== null
          ? (this.inputTokens ?? 0) + (this.outputTokens ?? 0)
          : null

    return {
      model: this.model,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cacheReadTokens: this.cacheReadTokens,
      cacheWriteTokens: this.cacheWriteTokens,
      reasoningTokens: null,
      totalTokens,
      internalCalls: this.internalCalls,
      parsedStructuredEvents: this.parsedStructuredEvents,
      hadNonJsonOutput: this.hadNonJsonOutput,
      rejectedStructuredFlags: this.rejectedStructuredFlags,
      emittedText: this.emittedText,
      structuredError: this.structuredError
    }
  }
}

export const cursorUsageAdapter: StructuredStreamAdapter = {
  cliId: 'cursor',
  supportsStructured: true,

  applyStructuredArgs(args: string[], executable?: string): string[] {
    if (executable) {
      const base = path.basename(executable).toLowerCase()
      if (!base.includes('cursor-agent') && base !== 'agent') {
        return [...args]
      }
    }
    const hasPrint = args.includes('-p') || args.includes('--print')
    if (!hasPrint) return [...args]

    const next = [...args]
    if (!next.includes('--output-format')) {
      next.push('--output-format', 'stream-json')
    }
    if (!next.includes('--stream-partial-output')) {
      next.push('--stream-partial-output')
    }
    return next
  },

  createParser(callbacks: AdapterParserCallbacks): StructuredStreamParser {
    return new CursorStreamParser(callbacks)
  }
}
