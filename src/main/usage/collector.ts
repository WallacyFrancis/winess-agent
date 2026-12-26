import { ChildProcess, spawn } from 'child_process'
import { AgentId } from '../../renderer/src/types'
import { storageManager } from '../storage'
import { maskSecrets, vaultService } from '../vault'
import {
  createPlainTextAdapter,
  getUsageAdapter,
  resolveDefaultCliModel
} from './adapters'
import {
  createUsageId,
  extractRateLimitInfo,
  truncatePromptPreview,
  usageStore
} from './store'
import { AdapterUsageSummary, UsageOrigin, UsageRecord, UsageStatus } from './types'

export interface TrackedCliSpawnOptions {
  cliId: AgentId
  executable: string
  plainArgs: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  useStdin?: boolean
  stdinText?: string
  /** Full prompt text sent to the CLI (used for fallback char/4 estimation if CLI omits tokens) */
  inputText: string
  /** Raw user request text for short promptPreview */
  userPrompt?: string
  requestedModel?: string | null
  origin: UsageOrigin
  requestId?: string
  runId?: string
  projectId?: string | null
  sessionId?: string | null
  agentProfileId?: string | null
  agentProfileName?: string | null
  kanbanCardId?: string | null
  onChildSpawned?: (child: ChildProcess) => void
  onStdoutText: (text: string) => void
  onStderrText: (text: string) => void
  /** Optional hook checked on stdout/stderr; returning true kills child immediately (e.g. quota failover) */
  shouldKillOnOutput?: (chunk: string, combinedOutput: string) => boolean
  /** Returns true if the caller explicitly aborted/cancelled this execution */
  isAborted?: () => boolean
}

export interface TrackedCliSpawnResult {
  exitCode: number | null
  combinedOutput: string
  emittedStdoutText: string
  stderrOutput: string
  spawnError?: string
  killedByHook: boolean
  usageRecord: UsageRecord
  summary: AdapterUsageSummary
}

function resolveProjectName(projectId?: string | null): string | null {
  if (!projectId) return null
  try {
    const project = storageManager.getProjects().find((p) => p.id === projectId)
    return project?.name || null
  } catch {
    return null
  }
}

interface SingleAttemptResult {
  exitCode: number | null
  combinedOutput: string
  stderrOutput: string
  spawnError?: string
  killedByHook: boolean
  summary: AdapterUsageSummary
  limitDetected: {
    message: string
    renewalAt: string | null
    renewalText: string | null
  } | null
}

function runSingleAttempt(options: {
  executable: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  useStdin?: boolean
  stdinText?: string
  adapter: ReturnType<typeof getUsageAdapter>
  usageId: string
  onChildSpawned?: (child: ChildProcess) => void
  onStdoutText: (text: string) => void
  onStderrText: (text: string) => void
  shouldKillOnOutput?: (chunk: string, combinedOutput: string) => boolean
}): Promise<SingleAttemptResult> {
  return new Promise((resolve) => {
    let combinedOutput = ''
    let stderrOutput = ''
    let killedByHook = false
    let settled = false
    let limitDetected: SingleAttemptResult['limitDetected'] = null
    let liveInput = 0
    let liveOutput = 0
    let liveCache = 0
    let liveCalls = 0

    // Buffer stderr when in structured mode until we know flags weren't rejected?
    // No: stream stderr immediately unless it's a flag rejection, so real-time logs stay responsive.
    const parser = options.adapter.createParser({
      onTextChunk: (text) => {
        combinedOutput += text
        if (options.shouldKillOnOutput?.(text, combinedOutput)) {
          killedByHook = true
          try {
            child.kill('SIGTERM')
          } catch {
            // ignore
          }
          return
        }
        options.onStdoutText(text)
      },
      onModelDetected: (model) => {
        usageStore.updateExecution(options.usageId, { model })
      },
      onCallRecorded: (call) => {
        liveCalls += 1
        if (call.inputTokens !== null) liveInput += call.inputTokens
        if (call.outputTokens !== null) liveOutput += call.outputTokens
        if (call.cacheReadTokens !== null) liveCache += call.cacheReadTokens
        usageStore.updateExecution(options.usageId, {
          liveInputTokens: liveInput,
          liveOutputTokens: liveOutput,
          liveCacheReadTokens: liveCache,
          liveCallsCount: liveCalls
        })
      },
      onLimitDetected: (info) => {
        if (!limitDetected) {
          limitDetected = info
        }
      }
    })

    let child: ChildProcess
    try {
      child = spawn(options.executable, options.args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (err) {
      const summary = parser.finish()
      resolve({
        exitCode: 1,
        combinedOutput,
        stderrOutput,
        spawnError: err instanceof Error ? err.message : String(err),
        killedByHook: false,
        summary,
        limitDetected
      })
      return
    }

    options.onChildSpawned?.(child)

    if (options.useStdin && options.stdinText && child.stdin) {
      child.stdin.write(options.stdinText)
      child.stdin.end()
    } else if (child.stdin) {
      child.stdin.end()
    }

    child.stdout?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8')
      parser.pushStdout(text)
    })

    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8')
      stderrOutput += text
      combinedOutput += text
      parser.pushStderr(text)

      if (options.shouldKillOnOutput?.(text, combinedOutput)) {
        killedByHook = true
        try {
          child.kill('SIGTERM')
        } catch {
          // ignore
        }
        return
      }

      options.onStderrText(text)
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      const summary = parser.finish()
      resolve({
        exitCode: 1,
        combinedOutput,
        stderrOutput,
        spawnError: err.message || String(err),
        killedByHook,
        summary,
        limitDetected
      })
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      const summary = parser.finish()
      if (!limitDetected) {
        const check = extractRateLimitInfo(`${stderrOutput}\n${combinedOutput}`)
        if (check.isLimit) {
          limitDetected = {
            message: check.message,
            renewalAt: check.renewalAt,
            renewalText: check.renewalText
          }
        }
      }
      resolve({
        exitCode: code,
        combinedOutput,
        stderrOutput,
        killedByHook,
        summary,
        limitDetected
      })
    })
  })
}

/**
 * Spawns a CLI subprocess with full usage tracking, structured JSONL stream parsing,
 * transparent fallback to plain-text mode if structured flags are rejected, and
 * append-only persistence to ~/.winess/usage.jsonl (+ usage-limits.jsonl).
 */
export async function runTrackedCliSubprocess(
  options: TrackedCliSpawnOptions
): Promise<TrackedCliSpawnResult> {
  const usageId = createUsageId('usg')
  const startedAt = new Date().toISOString()
  const projectName = resolveProjectName(options.projectId)
  const initialModel = resolveDefaultCliModel(options.cliId, options.requestedModel)
  const knownSecrets = vaultService.getKnownSecretValues()
  const rawPreview = truncatePromptPreview(options.userPrompt || options.inputText)
  const promptPreview = rawPreview ? maskSecrets(rawPreview, knownSecrets) : undefined
  const maskedStdout = (text: string): void => {
    options.onStdoutText?.(maskSecrets(text, knownSecrets))
  }
  const maskedStderr = (text: string): void => {
    options.onStderrText?.(maskSecrets(text, knownSecrets))
  }

  usageStore.startExecution({
    id: usageId,
    requestId: options.requestId,
    runId: options.runId,
    cli: options.cliId,
    model: initialModel,
    requestedModel: options.requestedModel ?? null,
    origin: options.origin,
    startedAt,
    projectId: options.projectId ?? null,
    projectName,
    sessionId: options.sessionId ?? null,
    agentProfileId: options.agentProfileId ?? null,
    agentProfileName: options.agentProfileName ?? null,
    kanbanCardId: options.kanbanCardId ?? null,
    promptPreview
  })

  const adapter = getUsageAdapter(options.cliId)
  const structuredArgs = adapter.supportsStructured
    ? adapter.applyStructuredArgs(options.plainArgs, options.executable)
    : [...options.plainArgs]
  const usedStructured =
    adapter.supportsStructured &&
    (structuredArgs.length !== options.plainArgs.length ||
      structuredArgs.some((a, i) => a !== options.plainArgs[i]))

  let fallbackToPlainText = false
  let attempt = await runSingleAttempt({
    executable: options.executable,
    args: structuredArgs,
    cwd: options.cwd,
    env: options.env,
    useStdin: options.useStdin,
    stdinText: options.stdinText,
    adapter: usedStructured ? adapter : createPlainTextAdapter(options.cliId),
    usageId,
    onChildSpawned: options.onChildSpawned,
    onStdoutText: maskedStdout,
    onStderrText: maskedStderr,
    shouldKillOnOutput: options.shouldKillOnOutput
  })

  // Transparent fallback to plain-text mode if structured flags were rejected by the CLI
  const shouldFallbackToPlain =
    usedStructured &&
    !options.isAborted?.() &&
    !attempt.killedByHook &&
    attempt.exitCode !== 0 &&
    !attempt.summary.parsedStructuredEvents &&
    !attempt.summary.emittedText.trim() &&
    attempt.summary.rejectedStructuredFlags

  if (shouldFallbackToPlain) {
    fallbackToPlainText = true
    attempt = await runSingleAttempt({
      executable: options.executable,
      args: [...options.plainArgs],
      cwd: options.cwd,
      env: options.env,
      useStdin: options.useStdin,
      stdinText: options.stdinText,
      adapter: createPlainTextAdapter(options.cliId),
      usageId,
      onChildSpawned: options.onChildSpawned,
      onStdoutText: maskedStdout,
      onStderrText: maskedStderr,
      shouldKillOnOutput: options.shouldKillOnOutput
    })
  }

  const finalModel =
    attempt.summary.model || resolveDefaultCliModel(options.cliId, options.requestedModel)

  if (attempt.limitDetected) {
    usageStore.recordLimitEvent({
      cli: options.cliId,
      model: finalModel,
      origin: options.origin,
      projectId: options.projectId ?? null,
      agentProfileId: options.agentProfileId ?? null,
      message: maskSecrets(attempt.limitDetected.message, knownSecrets),
      renewalAt: attempt.limitDetected.renewalAt,
      renewalText: attempt.limitDetected.renewalText
    })
  }

  let status: Exclude<UsageStatus, 'running'>
  if (options.isAborted?.()) {
    status = 'cancelled'
  } else if (
    attempt.spawnError ||
    attempt.killedByHook ||
    (attempt.exitCode !== 0 && attempt.exitCode !== null) ||
    attempt.summary.structuredError
  ) {
    status = 'error'
  } else {
    status = 'completed'
  }

  const rawErrorMessage =
    attempt.spawnError ||
    attempt.summary.structuredError ||
    (status === 'error'
      ? attempt.limitDetected?.message ||
        (attempt.exitCode !== null ? `Processo encerrado com código ${attempt.exitCode}` : null)
      : null)
  const errorMessage = rawErrorMessage ? maskSecrets(rawErrorMessage, knownSecrets) : null

  const usageRecord = usageStore.finishExecution(usageId, {
    status,
    model: finalModel,
    summary: attempt.summary,
    inputText: options.inputText,
    outputText: maskSecrets(attempt.summary.emittedText || attempt.combinedOutput, knownSecrets),
    exitCode: attempt.exitCode,
    error: errorMessage,
    structuredMode: usedStructured && !fallbackToPlainText,
    fallbackToPlainText,
    fallbackMeta: {
      cli: options.cliId,
      origin: options.origin,
      startedAt,
      requestedModel: options.requestedModel ?? null,
      projectId: options.projectId ?? null,
      projectName,
      sessionId: options.sessionId ?? null,
      agentProfileId: options.agentProfileId ?? null,
      agentProfileName: options.agentProfileName ?? null,
      kanbanCardId: options.kanbanCardId ?? null,
      requestId: options.requestId,
      runId: options.runId,
      promptPreview
    }
  })

  return {
    exitCode: attempt.exitCode,
    combinedOutput: attempt.combinedOutput,
    emittedStdoutText: attempt.summary.emittedText,
    stderrOutput: attempt.stderrOutput,
    spawnError: attempt.spawnError,
    killedByHook: attempt.killedByHook,
    usageRecord,
    summary: attempt.summary
  }
}
