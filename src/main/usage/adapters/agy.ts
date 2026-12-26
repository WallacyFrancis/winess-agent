import { extractRateLimitInfo } from '../store'
import {
  AdapterParserCallbacks,
  AdapterUsageSummary,
  StructuredStreamAdapter,
  StructuredStreamParser,
  UsageInternalCall
} from '../types'

/**
 * Antigravity CLI (`agy`) structured stream adapter (`agy -p ... --output-format stream-json`).
 *
 * Expected CLI invocation:
 *   Command:
 *     agy -p "Reply with only the word OK" --output-format stream-json
 *
 *   JSONL stdout events:
 *     1) {"event":"init","conversation_id":"...","init":{"cwd":"...","tools":[...],"permission_mode":"always-proceed"}}
 *     2) {"event":"step_update","step_update":{"conversation_id":"...","step_index":0,"state":"DONE","step_type":"user_input"}}
 *     3) {"event":"step_update","step_update":{"conversation_id":"...","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"OK"}}
 *     4) {"event":"step_update","step_update":{"conversation_id":"...","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"\n","duration_seconds":4.388539048,"usage":{"input_tokens":21257,"output_tokens":5,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":21262}}}
 *     5) {"event":"result","result":{"conversation_id":"...","status":"SUCCESS","response":"OK\n","duration_seconds":4.663796598,"num_turns":1,"usage":{"input_tokens":21257,"output_tokens":5,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":21262}}}
 *
 *   Token fields (in both `step_update.usage` per internal call and `result.usage` for the run):
 *     - input_tokens
 *     - output_tokens
 *     - thinking_tokens
 *     - cache_read_tokens
 *     - total_tokens
 *
 *   Per-call timing:
 *     - `step_update.duration_seconds` (converted to `durationMs`)
 *     - `result.duration_seconds`, `result.num_turns`
 */

const FLAG_REJECTION_RE =
  /(?:unknown\s+flag|flag\s+provided\s+but\s+not\s+defined|unknown\s+option|unrecognized\s+option|invalid\s+value)[^\n]*--output-format/i

function toFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

class AgyStreamParser implements StructuredStreamParser {
  private buffer = ''
  private emittedText = ''
  private model: string | null = null
  private resultInputTokens: number | null = null
  private resultOutputTokens: number | null = null
  private resultCacheReadTokens: number | null = null
  private resultReasoningTokens: number | null = null
  private resultTotalTokens: number | null = null
  private internalCalls: UsageInternalCall[] = []
  private recordedStepIndices = new Set<number>()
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

    let envelope: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        this.hadNonJsonOutput = true
        this.emitText(`${rawLine}\n`)
        return
      }
      envelope = parsed as Record<string, unknown>
    } catch {
      this.hadNonJsonOutput = true
      this.emitText(`${rawLine}\n`)
      return
    }

    const eventType = typeof envelope.event === 'string' ? envelope.event : ''
    if (!eventType) {
      this.hadNonJsonOutput = true
      this.emitText(`${rawLine}\n`)
      return
    }

    this.parsedStructuredEvents = true
    this.detectModel(envelope.model)

    if (eventType === 'init') {
      const initObj = envelope.init as Record<string, unknown> | undefined
      this.detectModel(initObj?.model)
      return
    }

    if (eventType === 'step_update') {
      const step = envelope.step_update as Record<string, unknown> | undefined
      if (!step || typeof step !== 'object') return

      this.detectModel(step.model)

      const delta = typeof step.text_delta === 'string' ? step.text_delta : ''
      if (delta) {
        this.emitText(delta)
      }

      const state = typeof step.state === 'string' ? step.state : ''
      const usage = step.usage as Record<string, unknown> | undefined
      if (state === 'DONE' && usage && typeof usage === 'object') {
        const stepIndex =
          typeof step.step_index === 'number' ? step.step_index : this.internalCalls.length
        if (!this.recordedStepIndices.has(stepIndex)) {
          this.recordedStepIndices.add(stepIndex)
          const inp = toFiniteNumber(usage.input_tokens)
          const out = toFiniteNumber(usage.output_tokens)
          const cacheRead = toFiniteNumber(usage.cache_read_tokens)
          const thinking = toFiniteNumber(usage.thinking_tokens)
          const durationSec = toFiniteNumber(step.duration_seconds)

          const call: UsageInternalCall = {
            index: stepIndex,
            timestamp: new Date().toISOString(),
            model: (typeof step.model === 'string' && step.model.trim()) || this.model,
            inputTokens: inp,
            outputTokens: out,
            cacheReadTokens: cacheRead,
            reasoningTokens: thinking,
            cacheHit: (cacheRead ?? 0) > 0,
            durationMs: durationSec !== null ? Math.round(durationSec * 1000) : null,
            stepType: typeof step.step_type === 'string' ? step.step_type : undefined
          }
          this.internalCalls.push(call)
          this.callbacks.onCallRecorded?.(call)
        }
      }

      if (state === 'ERROR') {
        const errMsg =
          (typeof step.error === 'string' && step.error) ||
          (typeof step.message === 'string' && step.message) ||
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
      return
    }

    if (eventType === 'result') {
      const res = envelope.result as Record<string, unknown> | undefined
      if (!res || typeof res !== 'object') return

      this.detectModel(res.model)

      const responseText = typeof res.response === 'string' ? res.response : ''
      if (responseText && !this.emittedText) {
        this.emitText(responseText)
      }

      const usage = res.usage as Record<string, unknown> | undefined
      if (usage && typeof usage === 'object') {
        this.resultInputTokens = toFiniteNumber(usage.input_tokens)
        this.resultOutputTokens = toFiniteNumber(usage.output_tokens)
        this.resultCacheReadTokens = toFiniteNumber(usage.cache_read_tokens)
        this.resultReasoningTokens = toFiniteNumber(usage.thinking_tokens)
        this.resultTotalTokens = toFiniteNumber(usage.total_tokens)
      }

      const status = typeof res.status === 'string' ? res.status.toUpperCase() : ''
      if (status === 'ERROR' || status === 'FAILED') {
        const errMsg =
          (typeof res.error === 'string' && res.error) ||
          (typeof res.message === 'string' && res.message) ||
          responseText ||
          'Erro na execução do agy.'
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

    if (eventType === 'error') {
      const errObj = envelope.error as Record<string, unknown> | string | undefined
      const errMsg =
        typeof errObj === 'string'
          ? errObj
          : (typeof errObj?.message === 'string' && errObj.message) ||
            (typeof envelope.message === 'string' && envelope.message) ||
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

    // Prefer authoritative result.usage; if absent (e.g. cancelled mid-run), sum per-step internalCalls
    let inputTokens = this.resultInputTokens
    let outputTokens = this.resultOutputTokens
    let cacheReadTokens = this.resultCacheReadTokens
    let reasoningTokens = this.resultReasoningTokens
    let totalTokens = this.resultTotalTokens

    if (inputTokens === null && outputTokens === null && this.internalCalls.length > 0) {
      let sumIn = 0
      let sumOut = 0
      let sumCache = 0
      let sumReason = 0
      let hasIn = false
      let hasOut = false
      let hasCache = false
      let hasReason = false

      for (const c of this.internalCalls) {
        if (c.inputTokens !== null) {
          sumIn += c.inputTokens
          hasIn = true
        }
        if (c.outputTokens !== null) {
          sumOut += c.outputTokens
          hasOut = true
        }
        if (c.cacheReadTokens !== null) {
          sumCache += c.cacheReadTokens
          hasCache = true
        }
        if (typeof c.reasoningTokens === 'number') {
          sumReason += c.reasoningTokens
          hasReason = true
        }
      }

      if (hasIn) inputTokens = sumIn
      if (hasOut) outputTokens = sumOut
      if (hasCache) cacheReadTokens = sumCache
      if (hasReason) reasoningTokens = sumReason
      if (hasIn || hasOut) totalTokens = sumIn + sumOut
    }

    if (totalTokens === null && (inputTokens !== null || outputTokens !== null)) {
      totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0)
    }

    return {
      model: this.model,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens: null,
      reasoningTokens,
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

export const agyUsageAdapter: StructuredStreamAdapter = {
  cliId: 'antigravity',
  supportsStructured: true,

  applyStructuredArgs(args: string[]): string[] {
    if (args.includes('--output-format')) return [...args]
    return [...args, '--output-format', 'stream-json']
  },

  createParser(callbacks: AdapterParserCallbacks): StructuredStreamParser {
    return new AgyStreamParser(callbacks)
  }
}
