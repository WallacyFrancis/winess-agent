import { ChildProcess } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  AgentInfo,
  AgentProfile,
  AgentRunRecord,
  AgentRunStreamEvent,
  AgentRunTrigger,
  ChatAttachment,
  ChatMessage,
  ChatSession
} from '../../renderer/src/types'
import { getEnhancedPathEnv, scanLocalAgents } from '../scanner'
import { storageManager } from '../storage'
import { ExecutionFileCapture } from '../library/capture'
import { KanbanChangesCaptureSession, kanbanChangesService } from '../kanban/changes'
import { pluginRunRegistry, RunContextSource } from '../plugins/run-registry'
import { runTrackedCliSubprocess } from '../usage/collector'
import { UsageOrigin } from '../usage/types'
import { maskSecrets, resolveVaultEnvForRun, vaultService } from '../vault'
import { isModelUnavailableOutput, modelDiscoveryService } from './models'
import { buildAgentCliInvocation, buildAgentPrompt } from './prompt'
import { agentStorage } from './storage'
import { isRetiredProvider, RETIRED_KIMIKA_ERROR_MESSAGE } from '../../shared/agents'
import { notificationService } from '../notifications'

interface ActiveExecutionEntry {
  runId: string
  agentId: string
  child?: ChildProcess
  abortRequested: boolean
  abortReason?: string
}

export function extractConciseSummary(output: string, fallback: string): string {
  const cleaned = (output || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^\*+\s*/, '')
        .replace(/^-\s+/, '')
        .replace(/`/g, '')
        .trim()
    )
    .filter((line) => line.length > 0)

  if (cleaned.length === 0) return fallback
  const chosen = cleaned[0]
  return chosen.length > 140 ? `${chosen.slice(0, 137)}...` : chosen
}

export function resolveAgentCwd(
  agent: AgentProfile,
  overrideCwd?: string
): { ok: boolean; cwd: string; error?: string } {
  if (overrideCwd && overrideCwd.trim()) {
    const target = overrideCwd.trim()
    try {
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        return { ok: true, cwd: target }
      }
    } catch {
      // fall through
    }
    return {
      ok: false,
      cwd: target,
      error: `Diretório de trabalho não encontrado: "${target}".`
    }
  }

  if (!agent.scopeProjectId) {
    return { ok: true, cwd: os.homedir() }
  }

  const projects = storageManager.getProjects()
  const project = projects.find((p) => p.id === agent.scopeProjectId)
  if (!project) {
    return {
      ok: false,
      cwd: os.homedir(),
      error: `Pasta do projeto de escopo não encontrada: ${agent.scopeProjectId}`
    }
  }

  let isDir = false
  try {
    isDir = !project.missing && fs.existsSync(project.path) && fs.statSync(project.path).isDirectory()
  } catch {
    isDir = false
  }

  if (!isDir) {
    return {
      ok: false,
      cwd: project.path,
      error: `Pasta do projeto de escopo não encontrada: ${project.name} (${project.path})`
    }
  }

  return { ok: true, cwd: project.path }
}

export class AgentExecutionService {
  private activeByAgent = new Map<string, ActiveExecutionEntry>()
  private onRunUpdatedCallback?: (payload: { agent: AgentProfile; run: AgentRunRecord }) => void
  private onRunStreamCallback?: (event: AgentRunStreamEvent) => void

  setEventListeners(listeners: {
    onRunUpdated?: (payload: { agent: AgentProfile; run: AgentRunRecord }) => void
    onRunStream?: (event: AgentRunStreamEvent) => void
  }): void {
    this.onRunUpdatedCallback = listeners.onRunUpdated
    this.onRunStreamCallback = listeners.onRunStream
  }

  private emitRunUpdated(agent: AgentProfile, run: AgentRunRecord): void {
    this.onRunUpdatedCallback?.({ agent, run })
  }

  private emitRunStream(event: AgentRunStreamEvent): void {
    this.onRunStreamCallback?.(event)
  }

  isAgentRunning(agentId: string): boolean {
    return this.activeByAgent.has(agentId)
  }

  getActiveRunId(agentId: string): string | undefined {
    return this.activeByAgent.get(agentId)?.runId
  }

  getActiveRunIds(): string[] {
    return Array.from(this.activeByAgent.values()).map((entry) => entry.runId)
  }

  getActiveCount(): number {
    return this.activeByAgent.size
  }

  reserveLock(agentId: string, runId: string): boolean {
    if (this.activeByAgent.has(agentId)) return false
    this.activeByAgent.set(agentId, {
      runId,
      agentId,
      abortRequested: false
    })
    return true
  }

  attachChildToLock(agentId: string, runId: string, child: ChildProcess): void {
    const existing = this.activeByAgent.get(agentId)
    if (existing && existing.runId === runId) {
      existing.child = child
    }
  }

  releaseLock(agentId: string, runId?: string): void {
    const existing = this.activeByAgent.get(agentId)
    if (!existing) return
    if (!runId || existing.runId === runId) {
      this.activeByAgent.delete(agentId)
    }
  }

  async resolveCliInfo(cliId: AgentProfile['cliId']): Promise<AgentInfo | null> {
    const config = storageManager.getConfig()
    const scanned = await scanLocalAgents(config?.enabledAgents)
    return scanned.find((a) => a.id === cliId) || null
  }

  async startAgentRun(options: {
    agent: AgentProfile
    trigger: AgentRunTrigger
    promptOverride?: string
    overrideCwd?: string
    history?: Array<{ role: 'user' | 'assistant' | 'router'; content: string; agentName?: string }>
    attachments?: ChatAttachment[]
    linkedChatSessionId?: string
    kanbanCardId?: string
    kanbanProjectId?: string
    onStreamChunk?: (chunk: string, stream: 'stdout' | 'stderr') => void
    onFinished?: (finalRun: AgentRunRecord) => void
  }): Promise<{
    ok: boolean
    run?: AgentRunRecord
    error?: string
    skipped?: boolean
    completionPromise?: Promise<AgentRunRecord>
  }> {
    const {
      agent,
      trigger,
      promptOverride,
      overrideCwd,
      history,
      attachments,
      linkedChatSessionId,
      kanbanCardId,
      kanbanProjectId,
      onStreamChunk,
      onFinished
    } = options

    const nowIso = new Date().toISOString()
    const promptText = (promptOverride ?? agent.routine?.prompt ?? '').trim()

    // Check concurrency lock first (Section 8.1)
    if (this.activeByAgent.has(agent.id)) {
      if (trigger === 'schedule' || trigger === 'recovered') {
        const modelLabel =
          !agent.modelId || agent.modelId === 'default'
            ? 'Padrão da CLI'
            : agent.modelLabel || agent.modelId
        const skippedRecord: AgentRunRecord = {
          id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          agentId: agent.id,
          cliId: agent.cliId,
          modelId: agent.modelId || 'default',
          modelLabel,
          effort: agent.effort,
          mode: agent.mode,
          trigger,
          status: 'skipped_running',
          startedAt: nowIso,
          prompt: promptText,
          cwd: overrideCwd || os.homedir(),
          summary: 'Pulada: execução anterior ainda em andamento.',
          output: ''
        }
        const saved = agentStorage.upsertRun(skippedRecord)
        this.emitRunUpdated(agent, saved)
        return { ok: true, run: saved, skipped: true }
      }

      return {
        ok: false,
        error: `O agente "${agent.name}" já está em execução no momento.`
      }
    }

    if (!promptText) {
      return {
        ok: false,
        error: 'Informe um prompt para executar o agente.'
      }
    }

    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    this.reserveLock(agent.id, runId)
    const reservedLockEntry = this.activeByAgent.get(agent.id)
    const isRunAborted = (): boolean =>
      Boolean(
        reservedLockEntry?.abortRequested || this.activeByAgent.get(agent.id)?.runId !== runId
      )

    // 0. Block retired provider before CWD/model/binary checks
    if (isRetiredProvider(agent.cliId)) {
      this.releaseLock(agent.id, runId)
      const errMsg = RETIRED_KIMIKA_ERROR_MESSAGE
      const fallbackModelLabel =
        !agent.modelId || agent.modelId === 'default'
          ? 'Padrão da CLI'
          : agent.modelLabel || agent.modelId
      const failedRecord: AgentRunRecord = {
        id: runId,
        agentId: agent.id,
        cliId: agent.cliId,
        modelId: agent.modelId || 'default',
        modelLabel: fallbackModelLabel,
        effort: agent.effort,
        mode: agent.mode,
        trigger,
        status: 'error',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        prompt: promptText,
        cwd: overrideCwd || storageManager.getConfig()?.workingDirectory || os.homedir(),
        summary: errMsg,
        output: errMsg,
        error: errMsg,
        linkedChatSessionId,
        kanbanCardId,
        kanbanProjectId
      }
      const saved = agentStorage.upsertRun(failedRecord)
      this.emitRunUpdated(agent, saved)
      onFinished?.(saved)
      return { ok: false, run: saved, error: errMsg }
    }

    // 1. Validate CWD
    const cwdRes = resolveAgentCwd(agent, overrideCwd)
    // 2. Validate Model (strict pre-execution validation, no fallback)
    const modelRes = await modelDiscoveryService.validateModelForAgent(
      agent.cliId,
      agent.modelId
    )
    const resolvedModelLabel =
      modelRes.valid && modelRes.resolvedLabel
        ? modelRes.resolvedLabel
        : !agent.modelId || agent.modelId === 'default'
          ? 'Padrão da CLI'
          : agent.modelLabel || agent.modelId

    if (!cwdRes.ok) {
      this.releaseLock(agent.id, runId)
      const errMsg = cwdRes.error || 'Diretório de trabalho inválido.'
      const failedRecord: AgentRunRecord = {
        id: runId,
        agentId: agent.id,
        cliId: agent.cliId,
        modelId: agent.modelId || 'default',
        modelLabel: resolvedModelLabel,
        effort: agent.effort,
        mode: agent.mode,
        trigger,
        status: 'error',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        prompt: promptText,
        cwd: cwdRes.cwd,
        summary: errMsg,
        output: errMsg,
        error: errMsg,
        linkedChatSessionId,
        kanbanCardId,
        kanbanProjectId
      }
      const saved = agentStorage.upsertRun(failedRecord)
      this.emitRunUpdated(agent, saved)
      onFinished?.(saved)
      return { ok: false, run: saved, error: errMsg }
    }

    if (!modelRes.valid) {
      this.releaseLock(agent.id, runId)
      const errMsg =
        modelRes.error ||
        (agent.modelId ? `Modelo indisponível: ${agent.modelId}` : 'Modelo indisponível')
      const failedRecord: AgentRunRecord = {
        id: runId,
        agentId: agent.id,
        cliId: agent.cliId,
        modelId: agent.modelId || 'default',
        modelLabel: resolvedModelLabel,
        effort: agent.effort,
        mode: agent.mode,
        trigger,
        status: 'error',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        prompt: promptText,
        cwd: cwdRes.cwd,
        summary: errMsg,
        output: errMsg,
        error: errMsg,
        linkedChatSessionId,
        kanbanCardId,
        kanbanProjectId
      }
      const saved = agentStorage.upsertRun(failedRecord)
      this.emitRunUpdated(agent, saved)
      onFinished?.(saved)
      return { ok: false, run: saved, error: errMsg }
    }

    // 3. Validate CLI binary
    const cliInfo = await this.resolveCliInfo(agent.cliId)
    if (!cliInfo || !cliInfo.available || !cliInfo.resolvedPath) {
      this.releaseLock(agent.id, runId)
      const errMsg = `CLI "${agent.cliId}" não encontrado ou indisponível no sistema.`
      const failedRecord: AgentRunRecord = {
        id: runId,
        agentId: agent.id,
        cliId: agent.cliId,
        modelId: agent.modelId || 'default',
        modelLabel: resolvedModelLabel,
        effort: agent.effort,
        mode: agent.mode,
        trigger,
        status: 'error',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        prompt: promptText,
        cwd: cwdRes.cwd,
        summary: errMsg,
        output: errMsg,
        error: errMsg,
        linkedChatSessionId,
        kanbanCardId,
        kanbanProjectId
      }
      const saved = agentStorage.upsertRun(failedRecord)
      this.emitRunUpdated(agent, saved)
      onFinished?.(saved)
      return { ok: false, run: saved, error: errMsg }
    }

    // 4. Build prompt and CLI invocation
    let resolvedProjectId: string | null = kanbanProjectId || agent.scopeProjectId || null
    if (!resolvedProjectId && cwdRes.cwd) {
      try {
        const resolvedCwd = path.resolve(cwdRes.cwd)
        const match = storageManager
          .getProjects()
          .find((p) => p.path && path.resolve(p.path) === resolvedCwd)
        if (match) resolvedProjectId = match.id
      } catch {
        // ignore
      }
    }

    const fullPrompt = buildAgentPrompt({
      agent,
      userRequest: promptText,
      cwd: cwdRes.cwd,
      projectId: resolvedProjectId,
      history,
      attachments
    })
    const invocation = buildAgentCliInvocation(
      cliInfo,
      agent,
      fullPrompt,
      cwdRes.cwd,
      resolvedProjectId,
      attachments
    )
    if (!invocation.ok) {
      this.releaseLock(agent.id, runId)
      const errMsg = invocation.error || 'Falha ao montar comando do CLI.'
      const failedRecord: AgentRunRecord = {
        id: runId,
        agentId: agent.id,
        cliId: agent.cliId,
        modelId: agent.modelId || 'default',
        modelLabel: resolvedModelLabel,
        effort: agent.effort,
        mode: agent.mode,
        trigger,
        status: 'error',
        startedAt: nowIso,
        finishedAt: nowIso,
        durationMs: 0,
        prompt: promptText,
        cwd: cwdRes.cwd,
        summary: errMsg,
        output: errMsg,
        error: errMsg,
        linkedChatSessionId,
        kanbanCardId,
        kanbanProjectId
      }
      const saved = agentStorage.upsertRun(failedRecord)
      this.emitRunUpdated(agent, saved)
      onFinished?.(saved)
      return { ok: false, run: saved, error: errMsg }
    }

    // 5. Persist initial 'running' record
    const runningRecord: AgentRunRecord = {
      id: runId,
      agentId: agent.id,
      cliId: agent.cliId,
      modelId: agent.modelId || 'default',
      modelLabel: resolvedModelLabel,
      effort: agent.effort,
      mode: agent.mode,
      trigger,
      status: 'running',
      startedAt: nowIso,
      prompt: promptText,
      cwd: cwdRes.cwd,
      summary: 'Executando…',
      output: '',
      linkedChatSessionId,
      kanbanCardId,
      kanbanProjectId
    }
    const savedRunning = agentStorage.upsertRun(runningRecord)
    this.emitRunUpdated(agent, savedRunning)

    const enhancedPath = getEnhancedPathEnv()
    const fileCapture = new ExecutionFileCapture()
    await fileCapture.start(cwdRes.cwd)

    let kanbanChangesCapture: KanbanChangesCaptureSession | null = null
    if (kanbanCardId && resolvedProjectId) {
      try {
        kanbanChangesCapture = await kanbanChangesService.beginCapture(
          resolvedProjectId,
          kanbanCardId,
          cwdRes.cwd
        )
      } catch (err) {
        console.warn('[Winess AgentExecutor] Falha ao iniciar captura de mudanças:', err)
      }
    }

    if (isRunAborted()) {
      fileCapture.cancel()
      kanbanChangesCapture?.cancel()
      this.releaseLock(agent.id, runId)
      const reason = reservedLockEntry?.abortReason || 'Interrompido pelo usuário.'
      const finishedAt = new Date().toISOString()
      const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(nowIso))
      const interruptedRecord: AgentRunRecord = {
        ...savedRunning,
        status: 'interrupted',
        finishedAt,
        durationMs,
        summary: reason,
        error: reason
      }
      const savedInterrupted = agentStorage.upsertRun(interruptedRecord)
      const latestAgent = agentStorage.getAgent(agent.id) || agent
      this.emitRunUpdated(latestAgent, savedInterrupted)
      onFinished?.(savedInterrupted)
      return {
        ok: true,
        run: savedInterrupted,
        completionPromise: Promise.resolve(savedInterrupted)
      }
    }

    const completionPromise = new Promise<AgentRunRecord>((resolve) => {
      let combinedOutput = ''
      let settled = false

      const runSource: RunContextSource =
        trigger === 'kanban'
          ? 'kanban'
          : trigger === 'schedule' || trigger === 'recovered'
            ? 'routine'
            : 'agent'

      const runCtx = pluginRunRegistry.register({
        agentId: agent.id,
        projectId: resolvedProjectId,
        source: runSource,
        onLog: (message) => {
          const line = `${message}\n`
          combinedOutput += line
          this.emitRunStream({
            runId,
            agentId: agent.id,
            chunk: line,
            stream: 'stderr'
          })
          onStreamChunk?.(line, 'stderr')
        }
      })

      const finalize = (
        status: 'completed' | 'error' | 'interrupted',
        errorMsg?: string
      ): void => {
        if (settled) return
        settled = true
        pluginRunRegistry.unregister(runCtx.runToken)
        this.releaseLock(agent.id, runId)

        void (async () => {
          // Re-read current record in case linkedChatSessionId was attached mid-run
          const existingRecord = agentStorage.getRun(agent.id, runId) || savedRunning
          await fileCapture.finish({
            sessionId: existingRecord.linkedChatSessionId || linkedChatSessionId,
            projectId: resolvedProjectId,
            model: agent.modelId,
            cli: agent.cliId
          })
          if (kanbanChangesCapture) {
            try {
              await kanbanChangesCapture.finish()
            } catch (err) {
              console.warn('[Winess AgentExecutor] Falha ao finalizar captura de mudanças:', err)
            }
          }

          const finishedAt = new Date().toISOString()
          const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(nowIso))

          let finalStatus = status
          let finalError = errorMsg
          let finalSummary = ''

          if (finalStatus === 'interrupted') {
            finalError = finalError || 'Interrompido pelo usuário.'
            finalSummary = finalError
          } else if (finalStatus === 'error') {
            if (isModelUnavailableOutput(combinedOutput) || isModelUnavailableOutput(finalError || '')) {
              const unavailableMsg =
                agent.modelId && agent.modelId !== 'default'
                  ? `Modelo indisponível: ${agent.modelId}`
                  : 'Modelo indisponível'
              finalError = unavailableMsg
              finalSummary = unavailableMsg
            } else {
              finalError =
                finalError || extractConciseSummary(combinedOutput, 'Erro durante a execução.')
              finalSummary = extractConciseSummary(combinedOutput, finalError)
            }
          } else {
            finalSummary = extractConciseSummary(
              combinedOutput,
              'Execução concluída com sucesso.'
            )
          }

          const knownSecrets = vaultService.getKnownSecretValues()
          const maskedOutput = maskSecrets(combinedOutput, knownSecrets)
          const maskedSummary = maskSecrets(finalSummary, knownSecrets)
          const maskedError = finalError ? maskSecrets(finalError, knownSecrets) : undefined

          const latestRecord = agentStorage.getRun(agent.id, runId) || existingRecord
          const completedRecord: AgentRunRecord = {
            ...latestRecord,
            status: finalStatus,
            finishedAt,
            durationMs,
            summary: maskedSummary,
            output: maskedOutput,
            error: maskedError
          }

          const savedFinal = agentStorage.upsertRun(completedRecord)
          const latestAgent = agentStorage.getAgent(agent.id) || agent
          this.emitRunUpdated(latestAgent, savedFinal)

          if (finalStatus !== 'interrupted') {
            const isRoutine = trigger === 'schedule' || trigger === 'recovered'
            const target = {
              kind: 'agent' as const,
              agentId: latestAgent.id,
              runId: savedFinal.id,
              tab: 'runs' as const
            }
            if (isRoutine) {
              notificationService.notifyEvent(
                {
                  kind: 'routine_ran',
                  success: finalStatus === 'completed',
                  agentName: latestAgent.name,
                  previewText:
                    finalStatus === 'error'
                      ? savedFinal.error || savedFinal.summary
                      : savedFinal.summary
                },
                target
              )
            } else if (finalStatus === 'error') {
              notificationService.notifyEvent(
                {
                  kind: 'cli_error',
                  agentName: latestAgent.name,
                  previewText: savedFinal.error || savedFinal.summary
                },
                target
              )
            } else {
              notificationService.notifyEvent(
                {
                  kind: 'agent_finished',
                  agentName: latestAgent.name,
                  previewText: savedFinal.summary
                },
                target
              )
            }
          }

          onFinished?.(savedFinal)
          resolve(savedFinal)
        })()
      }

      const lockEntry = this.activeByAgent.get(agent.id)
      const usageOrigin: UsageOrigin =
        trigger === 'kanban'
          ? 'kanban'
          : trigger === 'schedule' || trigger === 'recovered'
            ? 'rotina'
            : 'agente'
      const agentDisplayName = `${agent.emoji} ${agent.name}`.trim()
      const vaultRun = resolveVaultEnvForRun({
        cliId: agent.cliId,
        agentProfile: agent
      })
      if (vaultRun.warning) {
        const warningLine = `[Aviso] ${vaultRun.warning}\n`
        combinedOutput += warningLine
        this.emitRunStream({
          runId,
          agentId: agent.id,
          chunk: warningLine,
          stream: 'stderr'
        })
        onStreamChunk?.(warningLine, 'stderr')
      }

      void runTrackedCliSubprocess({
        cliId: agent.cliId,
        executable: invocation.executable,
        plainArgs: invocation.args,
        cwd: cwdRes.cwd,
        env: {
          ...process.env,
          ...vaultRun.env,
          PATH: enhancedPath,
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          WINESS_RUN_TOKEN: runCtx.runToken
        },
        inputText: fullPrompt,
        userPrompt: promptText,
        requestedModel: agent.modelId,
        origin: usageOrigin,
        runId,
        projectId: resolvedProjectId,
        sessionId: linkedChatSessionId,
        agentProfileId: agent.id,
        agentProfileName: agentDisplayName,
        kanbanCardId,
        onChildSpawned: (child) => {
          if (isRunAborted()) {
            try {
              child.kill('SIGTERM')
            } catch {
              // ignore
            }
            return
          }
          pluginRunRegistry.attachPid(runCtx.runToken, child.pid)
          this.attachChildToLock(agent.id, runId, child)
        },
        onStdoutText: (text) => {
          combinedOutput += text
          this.emitRunStream({
            runId,
            agentId: agent.id,
            chunk: text,
            stream: 'stdout'
          })
          onStreamChunk?.(text, 'stdout')
        },
        onStderrText: (text) => {
          combinedOutput += text
          this.emitRunStream({
            runId,
            agentId: agent.id,
            chunk: text,
            stream: 'stderr'
          })
          onStreamChunk?.(text, 'stderr')
        },
        isAborted: () => Boolean(lockEntry?.abortRequested)
      }).then((res) => {
        if (lockEntry?.abortRequested) {
          finalize('interrupted', lockEntry.abortReason || 'Interrompido pelo usuário.')
          return
        }
        if (res.spawnError) {
          finalize('error', res.spawnError)
          return
        }
        if (res.exitCode !== 0 && res.exitCode !== null) {
          finalize('error', `Processo encerrado com código ${res.exitCode}`)
          return
        }
        if (isModelUnavailableOutput(combinedOutput)) {
          finalize('error')
          return
        }
        finalize('completed')
      })
    })

    return {
      ok: true,
      run: savedRunning,
      completionPromise
    }
  }

  stopAgentRun(
    agentId: string,
    runId?: string,
    reason = 'Interrompido pelo usuário.'
  ): boolean {
    const active = this.activeByAgent.get(agentId)
    if (!active) return false
    if (runId && active.runId !== runId) return false

    active.abortRequested = true
    active.abortReason = reason

    const nowIso = new Date().toISOString()
    const existing = agentStorage.getRun(agentId, active.runId)
    if (existing && existing.status === 'running') {
      const durationMs = Math.max(0, Date.parse(nowIso) - Date.parse(existing.startedAt))
      const updated = agentStorage.updateRun(agentId, active.runId, (prev) => ({
        ...prev,
        status: 'interrupted',
        finishedAt: nowIso,
        durationMs,
        summary: reason,
        error: reason
      }))
      const agent = agentStorage.getAgent(agentId)
      if (agent && updated) {
        this.emitRunUpdated(agent, updated)
      }
    }

    if (active.child && !active.child.killed) {
      try {
        active.child.kill('SIGTERM')
      } catch {
        // ignore
      }
    }

    this.activeByAgent.delete(agentId)
    return true
  }

  shutdownAll(): void {
    const activeIds = Array.from(this.activeByAgent.keys())
    for (const agentId of activeIds) {
      this.stopAgentRun(agentId, undefined, 'Interrompido ao fechar o app.')
    }
  }

  openRunAsChat(agentId: string, runId: string): ChatSession {
    const agent = agentStorage.getAgent(agentId)
    if (!agent) {
      throw new Error(`Agente não encontrado: ${agentId}`)
    }
    const run = agentStorage.getRun(agentId, runId)
    if (!run) {
      throw new Error(`Execução não encontrada: ${runId}`)
    }

    const sessions = storageManager.getSessions()
    if (run.linkedChatSessionId) {
      const existing = sessions.find((s) => s.id === run.linkedChatSessionId)
      if (existing) {
        return existing
      }
    }

    const byRunId = sessions.find(
      (s) => s.agentProfileId === agentId && s.agentRunId === runId
    )
    if (byRunId) {
      agentStorage.updateRun(agentId, runId, (prev) => ({
        ...prev,
        linkedChatSessionId: byRunId.id
      }))
      return byRunId
    }

    const nowIso = new Date().toISOString()
    const cleanPromptTitle = run.prompt.replace(/\s+/g, ' ').trim()
    const shortTitle =
      cleanPromptTitle.length > 36
        ? `${cleanPromptTitle.slice(0, 36)}...`
        : cleanPromptTitle || agent.name

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}-1`,
      role: 'user',
      content: run.prompt,
      timestamp: run.startedAt || nowIso
    }

    const assistantContent =
      (run.output && run.output.trim()) ||
      run.error ||
      run.summary ||
      '(Sem saída registrada nesta execução)'

    const assistantMsg: ChatMessage = {
      id: `assistant-${Date.now()}-2`,
      role: 'assistant',
      content: assistantContent,
      timestamp: run.finishedAt || nowIso,
      agentId: run.cliId,
      agentName: `${agent.emoji} ${agent.name}`,
      isError: run.status === 'error'
    }

    const newSession: ChatSession = {
      id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: shortTitle,
      createdAt: nowIso,
      updatedAt: nowIso,
      agentProfileId: agent.id,
      agentRunId: run.id,
      titleEditedByUser: true,
      workingDirectory: run.cwd,
      messages: [userMsg, assistantMsg]
    }

    const nextSessions = [newSession, ...sessions]
    storageManager.saveSessions(nextSessions)

    const updatedRun = agentStorage.updateRun(agentId, runId, (prev) => ({
      ...prev,
      linkedChatSessionId: newSession.id
    }))
    if (updatedRun) {
      this.emitRunUpdated(agent, updatedRun)
    }

    return newSession
  }
}

export const agentExecutionService = new AgentExecutionService()
