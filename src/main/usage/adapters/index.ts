import { AgentId } from '../../../renderer/src/types'
import { extractRateLimitInfo } from '../store'
import {
  AdapterParserCallbacks,
  AdapterUsageSummary,
  StructuredStreamAdapter,
  StructuredStreamParser
} from '../types'
import { agyUsageAdapter } from './agy'
import { codexUsageAdapter, readCodexDefaultModel } from './codex'
import { cursorUsageAdapter } from './cursor'

export { agyUsageAdapter, codexUsageAdapter, cursorUsageAdapter, readCodexDefaultModel }

/**
 * Pass-through plain-text adapter for CLIs without structured stream adapters
 * (e.g. claude, gemini, kimika) or when falling back from structured mode.
 */
export function createPlainTextAdapter(cliId: AgentId): StructuredStreamAdapter {
  return {
    cliId,
    supportsStructured: false,

    applyStructuredArgs(args: string[]): string[] {
      return [...args]
    },

    createParser(callbacks: AdapterParserCallbacks): StructuredStreamParser {
      let emittedText = ''

      return {
        pushStdout(chunk: string): void {
          emittedText += chunk
          callbacks.onTextChunk(chunk)
          const limit = extractRateLimitInfo(chunk)
          if (limit.isLimit) {
            callbacks.onLimitDetected?.({
              message: limit.message,
              renewalAt: limit.renewalAt,
              renewalText: limit.renewalText
            })
          }
        },
        pushStderr(chunk: string): void {
          const limit = extractRateLimitInfo(chunk)
          if (limit.isLimit) {
            callbacks.onLimitDetected?.({
              message: limit.message,
              renewalAt: limit.renewalAt,
              renewalText: limit.renewalText
            })
          }
        },
        finish(): AdapterUsageSummary {
          return {
            model: null,
            inputTokens: null,
            outputTokens: null,
            cacheReadTokens: null,
            cacheWriteTokens: null,
            reasoningTokens: null,
            totalTokens: null,
            internalCalls: [],
            parsedStructuredEvents: false,
            hadNonJsonOutput: true,
            rejectedStructuredFlags: false,
            emittedText,
            structuredError: null
          }
        }
      }
    }
  }
}

export function getUsageAdapter(cliId: AgentId): StructuredStreamAdapter {
  switch (cliId) {
    case 'codex':
      return codexUsageAdapter
    case 'antigravity':
      return agyUsageAdapter
    case 'cursor':
      return cursorUsageAdapter
    default:
      return createPlainTextAdapter(cliId)
  }
}

/**
 * Resolves a fallback model name when neither the CLI stream nor an explicit
 * user selection specified one (e.g. Codex's default in ~/.codex/config.toml).
 */
export function resolveDefaultCliModel(cliId: AgentId, requestedModel?: string | null): string | null {
  if (requestedModel && requestedModel.trim() && requestedModel !== 'default') {
    return requestedModel.trim()
  }
  if (cliId === 'codex') {
    return readCodexDefaultModel()
  }
  return null
}
