import fs from 'fs'
import os from 'os'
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
 * OpenAI Codex CLI structured stream adapter (`codex exec --json`).
 *
 * Expected CLI invocation:
 *   Command:
 *     codex exec --skip-git-repo-check --json "Reply with only the word OK"
 *
 *   JSONL stdout events:
 *     1) {"type":"thread.started","thread_id":"..."}
 *     2) {"type":"turn.started"}
 *     3) {"type":"item.completed","item":{"id":"item_0","type":"error","message":"Exceeded skills context budget..."}}
 *     4) {"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"OK"}}
 *     5) {"type":"turn.completed","usage":{"input_tokens":27747,"cached_input_tokens":0,"cache_write_input_tokens":0,"output_tokens":5,"reasoning_output_tokens":0}}
 *
 *   Token fields (in `turn.completed.usage`):
 *     - input_tokens
 *     - cached_input_tokens
 *     - cache_write_input_tokens
 *     - output_tokens
 *     - reasoning_output_tokens
 *
 *   Notes:
 *     - Codex JSONL does not emit `model` in `thread.started` / `turn.completed`; when
 *       no explicit `--model` was passed, we also inspect `~/.codex/config.toml` (`model = "..."`).
 *     - Non-JSON stderr log lines (e.g. rmcp worker errors) are emitted on stderr separately.
 */

const FLAG_REJECTION_RE =
  /(?:unexpected\s+argument|unknown\s+option|unrecognized\s+option|invalid\s+option|flag\s+provided\s+but\s+not\s+defined)[^\n]*--json/i

export function readCodexDefaultModel(): string | null {
  try {
    const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
    const configPath = path.join(codexHome, 'config.toml')
    if (!fs.existsSync(configPath)) return null
    const raw = fs.readFileSync(configPath, 'utf-8')
    const match = raw.match(/^\s*model\s*=\s*["']([^"']+)["']/m)
    return match && match[1] ? match[1].trim() : null
  } catch {
    return null
  }
}

function toFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

class CodexStreamParser implements StructuredStreamParser {
  private buffer = ''
  private emittedText = ''
  private emittedByItemId = new Map<string, string>()
  private model: string | null = null
  private inputTokens: number | null = null
  private outputTokens: number | null = null
  private cacheReadTokens: number | null = null
  private cacheWriteTokens: number | null = null
  private reasoningTokens: number | null = null
  private internalCalls: UsageInternalCall[] = []
  private parsedStructuredEvents = false
  private hadNonJsonOutput = false
  private rejectedStructuredFlags = false
  private structuredError: string | null = null
  private currentTurnStartedMs: number | null = null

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

    if (type === 'thread.started') {
      const thread = event.thread as Record<string, unknown> | undefined
      this.detectModel(thread?.model)
      return
    }

    if (type === 'turn.started') {
      this.currentTurnStartedMs = Date.now()
      const turn = event.turn as Record<string, unknown> | undefined
      this.detectModel(turn?.model)
      return
    }

    if (type === 'item.delta') {
      const itemId = typeof event.item_id === 'string' ? event.item_id : 'default'
      const delta =
        typeof event.delta === 'string'
          ? event.delta
          : typeof (event.delta as Record<string, unknown> | undefined)?.text === 'string'
            ? String((event.delta as Record<string, unknown>).text)
            : ''
      if (delta) {
        const prev = this.emittedByItemId.get(itemId) || ''
        this.emittedByItemId.set(itemId, prev + delta)
        this.emitText(delta)
      }
      return
    }

    if (type === 'item.updated' || type === 'item.completed') {
      const item = event.item as Record<string, unknown> | undefined
      if (!item || typeof item !== 'object') return
      const itemType = typeof item.type === 'string' ? item.type : ''
      const itemId = typeof item.id === 'string' ? item.id : 'default'

      if (itemType === 'agent_message' || itemType === 'message') {
        const fullText = typeof item.text === 'string' ? item.text : ''
        if (fullText) {
          const prev = this.emittedByItemId.get(itemId) || ''
          if (fullText.startsWith(prev)) {
            const diff = fullText.slice(prev.length)
            if (diff) {
              this.emittedByItemId.set(itemId, fullText)
              this.emitText(diff)
            }
          } else if (!prev) {
            this.emittedByItemId.set(itemId, fullText)
            this.emitText(fullText)
          }
          if (type === 'item.completed' && !this.emittedText.endsWith('\n')) {
            this.emitText('\n')
          }
        }
        return
      }

      if (itemType === 'error') {
        const msg = typeof item.message === 'string' ? item.message : ''
        if (msg) {
          const limit = extractRateLimitInfo(msg)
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
      return
    }

    if (type === 'turn.completed') {
      const usage = event.usage as Record<string, unknown> | undefined
      const nowMs = Date.now()
      const durationMs =
        this.currentTurnStartedMs !== null ? Math.max(0, nowMs - this.currentTurnStartedMs) : null
      this.currentTurnStartedMs = null

      if (usage && typeof usage === 'object') {
        const inp = toFiniteNumber(usage.input_tokens)
        const out = toFiniteNumber(usage.output_tokens)
        const cacheRead = toFiniteNumber(usage.cached_input_tokens)
        const cacheWrite = toFiniteNumber(usage.cache_write_input_tokens)
        const reasoning = toFiniteNumber(usage.reasoning_output_tokens)

        if (inp !== null) this.inputTokens = (this.inputTokens ?? 0) + inp
        if (out !== null) this.outputTokens = (this.outputTokens ?? 0) + out
        if (cacheRead !== null) this.cacheReadTokens = (this.cacheReadTokens ?? 0) + cacheRead
        if (cacheWrite !== null) this.cacheWriteTokens = (this.cacheWriteTokens ?? 0) + cacheWrite
        if (reasoning !== null) this.reasoningTokens = (this.reasoningTokens ?? 0) + reasoning

        const call: UsageInternalCall = {
          index: this.internalCalls.length,
          timestamp: new Date(nowMs).toISOString(),
          model: this.model,
          inputTokens: inp,
          outputTokens: out,
          cacheReadTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          reasoningTokens: reasoning,
          cacheHit: (cacheRead ?? 0) > 0,
          durationMs,
          stepType: 'turn.completed'
        }
        this.internalCalls.push(call)
        this.callbacks.onCallRecorded?.(call)
      }
      return
    }

    if (type === 'turn.failed' || type === 'error') {
      const errObj = event.error as Record<string, unknown> | undefined
      const msg =
        (typeof event.message === 'string' && event.message) ||
        (typeof errObj?.message === 'string' && errObj.message) ||
        ''
      if (msg) {
        this.structuredError = msg
        const limit = extractRateLimitInfo(msg)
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
      this.inputTokens !== null || this.outputTokens !== null
        ? (this.inputTokens ?? 0) + (this.outputTokens ?? 0)
        : null

    return {
      model: this.model,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cacheReadTokens: this.cacheReadTokens,
      cacheWriteTokens: this.cacheWriteTokens,
      reasoningTokens: this.reasoningTokens,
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

export const codexUsageAdapter: StructuredStreamAdapter = {
  cliId: 'codex',
  supportsStructured: true,

  applyStructuredArgs(args: string[]): string[] {
    if (args.includes('--json')) return [...args]
    const next = [...args]
    const execIdx = next.indexOf('exec')
    if (execIdx !== -1) {
      next.splice(execIdx + 1, 0, '--json')
    } else {
      next.unshift('--json')
    }
    return next
  },

  createParser(callbacks: AdapterParserCallbacks): StructuredStreamParser {
    return new CodexStreamParser(callbacks)
  }
}
