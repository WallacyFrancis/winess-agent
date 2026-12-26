import { ChildProcess } from 'child_process'
import fs from 'fs'
import path from 'path'
import os from 'os'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentQuotaStatus,
  EffectivePermissions,
  SendPromptPayload,
  StreamEvent
} from '../../renderer/src/types'
import { getEnhancedPathEnv, scanLocalAgents } from '../scanner'
import { storageManager } from '../storage'
import { agentStorage } from '../agents/storage'
import { isModelUnavailableOutput, modelDiscoveryService } from '../agents/models'
import {
  buildAgentCliInvocation,
  buildAgentPrompt,
  buildAttachmentsSection,
  getAttachmentDirectories
} from '../agents/prompt'
import { agentExecutionService, resolveAgentCwd } from '../agents/executor'
import {
  buildCliPermissionFlags,
  buildPermissionsConstraintsSection,
  resolveRunEffectivePermissions
} from '../permissions'
import { buildSkillsSection, getApplicableSkillDirectories } from '../skills/prompt'
import { notificationService } from '../notifications'
import { ExecutionFileCapture } from '../library/capture'
import { KanbanChangesCaptureSession, kanbanChangesService } from '../kanban/changes'
import { pluginRunRegistry, RunContextSource } from '../plugins/run-registry'
import { runTrackedCliSubprocess } from '../usage/collector'
import { resolveVaultEnvForRun } from '../vault'
import {
  isActiveAgentId,
  isRetiredProvider,
  RETIRED_KIMIKA_AGENT_ID,
  RETIRED_KIMIKA_ERROR_MESSAGE,
  resolveFallbackAgentId,
  sortAgentsByPriority
} from '../../shared/agents'

const QUOTA_ERROR_PATTERNS: RegExp[] = [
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
  /out\s+of\s+credits/i
]

export function isQuotaOrRateLimitError(text: string): boolean {
  return QUOTA_ERROR_PATTERNS.some((regex) => regex.test(text))
}

export class AgentRunner {
  private activeProcesses = new Map<string, ChildProcess>()
  private abortedRequests = new Set<string>()
  private requestToAgentProfileId = new Map<string, string>()
  private quotaState = new Map<AgentId, AgentQuotaStatus>()
  private cachedAgents: AgentInfo[] = []

  async refreshAgents(): Promise<AgentInfo[]> {
    const config = storageManager.getConfig()
    const scanned = await scanLocalAgents(config?.enabledAgents)
    this.cachedAgents = scanned.map((agent) => {
      const existingQuota = this.quotaState.get(agent.id)
      if (!agent.available) {
        return { ...agent, quotaStatus: 'unavailable' }
      }
      return {
        ...agent,
        enabled: config ? config.enabledAgents.includes(agent.id) : agent.available,
        quotaStatus: existingQuota && existingQuota !== 'unavailable' ? existingQuota : 'ready'
      }
    })
    return this.cachedAgents
  }

  getAgentsSnapshot(): AgentInfo[] {
    const config = storageManager.getConfig()
    return this.cachedAgents.map((agent) => ({
      ...agent,
      enabled: config ? config.enabledAgents.includes(agent.id) : agent.enabled,
      quotaStatus: !agent.available
        ? 'unavailable'
        : this.quotaState.get(agent.id) || agent.quotaStatus || 'ready'
    }))
  }

  resetQuotas(): AgentInfo[] {
    this.quotaState.clear()
    for (const agent of this.cachedAgents) {
      if (agent.available) {
        this.quotaState.set(agent.id, 'ready')
      }
    }
    return this.getAgentsSnapshot()
  }

  markAgentQuotaStatus(agentId: AgentId, status: AgentQuotaStatus): void {
    this.quotaState.set(agentId, status)
  }

  getActiveProcessIds(): string[] {
    return Array.from(this.activeProcesses.keys())
  }

  shutdownAll(): void {
    for (const requestId of Array.from(this.activeProcesses.keys())) {
      this.abortedRequests.add(requestId)
      const proc = this.activeProcesses.get(requestId)
      if (proc && !proc.killed) {
        try {
          proc.kill('SIGTERM')
        } catch {
          // Ignora erros ao encerrar subprocesso que já terminou
        }
      }
      this.activeProcesses.delete(requestId)
    }
  }

  abortRequest(requestId: string): boolean {
    this.abortedRequests.add(requestId)
    const profileId = this.requestToAgentProfileId.get(requestId)
    if (profileId) {
      this.requestToAgentProfileId.delete(requestId)
      const stopped = agentExecutionService.stopAgentRun(profileId)
      if (stopped) return true
    }

    const proc = this.activeProcesses.get(requestId)
    if (proc && !proc.killed) {
      proc.kill('SIGTERM')
      this.activeProcesses.delete(requestId)
      return true
    }
    return false
  }

  private resolveProjectId(payload: SendPromptPayload): string | null {
    if (payload.projectId && payload.projectId.trim()) {
      return payload.projectId.trim()
    }
    if (payload.kanbanProjectId && payload.kanbanProjectId.trim()) {
      return payload.kanbanProjectId.trim()
    }
    const cwd = (payload.overrideWorkingDirectory || payload.workingDirectory)?.trim()
    if (!cwd) return null
    try {
      const resolvedCwd = path.resolve(cwd)
      const projects = storageManager.getProjects()
      const match = projects.find((p) => p.path && path.resolve(p.path) === resolvedCwd)
      return match ? match.id : null
    } catch {
      return null
    }
  }

  private buildContextualPrompt(payload: SendPromptPayload): string {
    const chatSettings = storageManager.getChatSettings()
    const projectId = chatSettings.includeProjectSkills ? this.resolveProjectId(payload) : undefined
    const skillsSection = buildSkillsSection({ projectId })
    const recentHistory = payload.history.slice(-chatSettings.contextMessages)

    const historyLines =
      recentHistory.length > 0
        ? recentHistory
            .map((msg) => {
              if (msg.role === 'user') return `User: ${msg.content}`
              if (msg.role === 'router') return `System (Router): ${msg.content}`
              return `Assistant (${msg.agentName || 'Agent'}): ${msg.content}`
            })
            .join('\n\n')
        : 'No previous messages in this session.'

    // Chat livre e de projeto: aplica o padrão global de permissões.
    const effective = resolveRunEffectivePermissions(null)
    const promptCwd =
      (payload.overrideWorkingDirectory || payload.workingDirectory)?.trim() || os.homedir()
    const sections: string[] = [buildPermissionsConstraintsSection(effective, { cwd: promptCwd })]

    if (chatSettings.includeMemory) {
      const memoryContent = storageManager.getMemory().trim()
      sections.push(
        ['<WINESS_LONG_TERM_MEMORY>', memoryContent, '</WINESS_LONG_TERM_MEMORY>'].join('\n')
      )
    }

    if (skillsSection) {
      sections.push(skillsSection)
    }

    sections.push(['<WINESS_SESSION_HISTORY>', historyLines, '</WINESS_SESSION_HISTORY>'].join('\n'))

    const attachmentsSection =
      effective.actions.readFiles === 'deny' ? '' : buildAttachmentsSection(payload.attachments)
    if (attachmentsSection) {
      sections.push(attachmentsSection)
    }
    sections.push(['<USER_REQUEST>', payload.prompt, '</USER_REQUEST>'].join('\n'))

    return sections.join('\n\n')
  }

  private buildCliInvocation(
    agent: AgentInfo,
    fullPrompt: string,
    selectedModel?: string,
    extraDirs: string[] = [],
    permissions: EffectivePermissions = resolveRunEffectivePermissions(null)
  ): { ok: boolean; executable: string; args: string[]; useStdin: boolean; error?: string } {
    const executable = agent.resolvedPath || agent.command
    if (isRetiredProvider(agent.id, executable)) {
      return {
        ok: false,
        executable,
        args: [],
        useStdin: false,
        error: RETIRED_KIMIKA_ERROR_MESSAGE
      }
    }

    const baseName = path.basename(executable).toLowerCase()
    const normalizedModel = selectedModel?.trim()
    const hasCustomModel = Boolean(normalizedModel && normalizedModel !== 'default')

    if (agent.id === 'gemini' || baseName.startsWith('gemini')) {
      const args = ['-p', fullPrompt]
      if (hasCustomModel && normalizedModel) {
        args.push('--model', normalizedModel)
      }
      args.push(...buildCliPermissionFlags('gemini', permissions))
      for (const dirPath of extraDirs) {
        args.push('--include-directories', dirPath)
      }
      return {
        ok: true,
        executable,
        args,
        useStdin: false
      }
    }

    if (agent.id === 'codex' || baseName.startsWith('codex')) {
      const args = ['exec', '--skip-git-repo-check']
      if (hasCustomModel && normalizedModel) {
        args.push('--model', normalizedModel)
      }
      args.push(...buildCliPermissionFlags('codex', permissions))
      for (const dirPath of extraDirs) {
        args.push('--add-dir', dirPath)
      }
      args.push(fullPrompt)
      return {
        ok: true,
        executable,
        args,
        useStdin: false
      }
    }

    if (agent.id === 'cursor') {
      if (baseName.includes('cursor-agent') || baseName === 'agent') {
        const args = ['-p', fullPrompt]
        if (hasCustomModel && normalizedModel && normalizedModel !== 'auto') {
          args.push('--model', normalizedModel)
        }
        return {
          ok: true,
          executable,
          args,
          useStdin: false
        }
      }
      return {
        ok: true,
        executable,
        args: ['--status'],
        useStdin: false
      }
    }

    if (agent.id === 'antigravity') {
      const args = ['-p', fullPrompt]
      if (hasCustomModel && normalizedModel) {
        args.push('--model', normalizedModel)
      }
      args.push(...buildCliPermissionFlags('antigravity', permissions))
      for (const dirPath of extraDirs) {
        args.push('--add-dir', dirPath)
      }
      return {
        ok: true,
        executable,
        args,
        useStdin: false
      }
    }

    if (agent.id === 'claude' || baseName.startsWith('claude')) {
      const args = ['-p', fullPrompt]
      if (hasCustomModel && normalizedModel) {
        args.push('--model', normalizedModel)
      }
      // --add-dir é variádico: as flags de ferramentas vêm depois e abrem novas opções.
      const [modeFlag, modeValue, ...toolFlags] = buildCliPermissionFlags('claude', permissions)
      args.push(modeFlag, modeValue)
      for (const dirPath of extraDirs) {
        args.push('--add-dir', dirPath)
      }
      args.push(...toolFlags)
      return {
        ok: true,
        executable,
        args,
        useStdin: false
      }
    }

    const args: string[] = []
    if (hasCustomModel && normalizedModel) {
      args.push('--model', normalizedModel)
    }
    args.push(fullPrompt)
    return {
      ok: true,
      executable,
      args,
      useStdin: false
    }
  }

  private resolveExecutionQueue(preferredAgentId?: AgentId): {
    mode: 'AUTO' | 'MANUAL'
    queue: AgentInfo[]
  } {
    const config = storageManager.getConfig()
    const snapshot = this.getAgentsSnapshot().filter((a) => isActiveAgentId(a.id))
    const mode = config?.routingMode || 'AUTO'

    const explicitAgent = preferredAgentId
      ? snapshot.find((a) => a.id === preferredAgentId && a.available && a.enabled)
      : undefined

    if (mode === 'MANUAL') {
      const selected =
        explicitAgent ||
        snapshot.find((a) => a.id === config?.selectedAgentId) ||
        snapshot.find((a) => a.available && a.enabled)
      return {
        mode: 'MANUAL',
        queue: selected ? [selected] : []
      }
    }

    const enabledAvailable = sortAgentsByPriority(
      snapshot.filter((a) => a.available && a.enabled),
      config?.agentPriority
    )

    const readyQueue = enabledAvailable.filter((a) => a.quotaStatus !== 'exhausted')
    const targetPreferredId = explicitAgent?.id || config?.selectedAgentId
    if (targetPreferredId) {
      const idx = readyQueue.findIndex((a) => a.id === targetPreferredId)
      if (idx > 0) {
        const [preferred] = readyQueue.splice(idx, 1)
        readyQueue.unshift(preferred)
      } else if (idx === -1 && explicitAgent) {
        readyQueue.unshift(explicitAgent)
      }
    }

    return {
      mode: 'AUTO',
      queue: readyQueue.length > 0 ? readyQueue : enabledAvailable
    }
  }

  /**
   * Executes a prompt for a custom AgentProfile (either from AgentChatTab or from a Kanban card).
   * Enforces strict model validation, concurrency locking, prompt composition, and zero failover.
   */
  private async executeAgentProfilePrompt(
    profile: AgentProfile,
    payload: SendPromptPayload,
    emitStream: (event: StreamEvent) => void
  ): Promise<void> {
    const agentDisplayName = `${profile.emoji} ${profile.name}`.trim()
    const isKanbanRun = Boolean(payload.kanbanCardId)

    // If invoked from a Kanban card, delegate to AgentExecutionService so the run is logged in <agentId>.jsonl with trigger='kanban'
    if (isKanbanRun) {
      const overrideCwd = payload.overrideWorkingDirectory || payload.workingDirectory
      this.requestToAgentProfileId.set(payload.requestId, profile.id)

      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'start',
        agentId: profile.cliId,
        agentName: agentDisplayName
      })

      const startRes = await agentExecutionService.startAgentRun({
        agent: profile,
        trigger: 'kanban',
        promptOverride: payload.prompt,
        overrideCwd,
        history: payload.history,
        attachments: payload.attachments,
        linkedChatSessionId: payload.sessionId,
        kanbanCardId: payload.kanbanCardId,
        kanbanProjectId: payload.kanbanProjectId,
        onStreamChunk: (chunk, stream) => {
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: stream,
            agentId: profile.cliId,
            agentName: agentDisplayName,
            chunk
          })
        }
      })

      if (!startRes.ok) {
        this.requestToAgentProfileId.delete(payload.requestId)
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          errorCode: startRes.error?.startsWith('Modelo indisponível')
            ? 'MODEL_UNAVAILABLE'
            : undefined,
          chunk: startRes.error || 'Falha ao executar agente.'
        })
        return
      }

      if (startRes.completionPromise) {
        const finalRun = await startRes.completionPromise
        this.requestToAgentProfileId.delete(payload.requestId)
        if (finalRun.status === 'error') {
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'error',
            agentId: profile.cliId,
            agentName: agentDisplayName,
            errorCode: finalRun.error?.startsWith('Modelo indisponível')
              ? 'MODEL_UNAVAILABLE'
              : undefined,
            chunk: finalRun.error || finalRun.summary || 'Erro durante a execução do agente.'
          })
          return
        }
      } else {
        this.requestToAgentProfileId.delete(payload.requestId)
      }

      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'done',
        agentId: profile.cliId,
        agentName: agentDisplayName,
        exitCode: 0
      })
      return
    }

    // Specialist Chat tab execution (AgentChatTab)
    if (agentExecutionService.isAgentRunning(profile.id)) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: profile.cliId,
        agentName: agentDisplayName,
        chunk: 'Este agente já está em execução no momento.'
      })
      return
    }

    agentExecutionService.reserveLock(profile.id, payload.requestId)

    try {
      if (isRetiredProvider(profile.cliId)) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          chunk: RETIRED_KIMIKA_ERROR_MESSAGE
        })
        return
      }

      const cwdRes = resolveAgentCwd(
        profile,
        payload.overrideWorkingDirectory || payload.workingDirectory
      )
      if (!cwdRes.ok) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          errorCode: 'CWD_NOT_FOUND',
          chunk: cwdRes.error || 'Pasta do projeto de escopo não encontrada.'
        })
        return
      }

      const modelRes = await modelDiscoveryService.validateModelForAgent(
        profile.cliId,
        profile.modelId
      )
      if (!modelRes.valid) {
        const errMsg =
          modelRes.error ||
          (profile.modelId ? `Modelo indisponível: ${profile.modelId}` : 'Modelo indisponível')
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          errorCode: 'MODEL_UNAVAILABLE',
          chunk: errMsg
        })
        return
      }

      const cliInfo =
        this.cachedAgents.find((a) => a.id === profile.cliId) ||
        (await agentExecutionService.resolveCliInfo(profile.cliId))

      if (!cliInfo || !cliInfo.available || !cliInfo.resolvedPath) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          chunk: `CLI "${profile.cliId}" não encontrado ou indisponível no sistema.`
        })
        return
      }

      const resolvedProjectId = this.resolveProjectId(payload)
      const fullPrompt = buildAgentPrompt({
        agent: profile,
        userRequest: payload.prompt,
        cwd: cwdRes.cwd,
        projectId: resolvedProjectId,
        history: payload.history,
        attachments: payload.attachments
      })

      const invocation = buildAgentCliInvocation(
        cliInfo,
        profile,
        fullPrompt,
        cwdRes.cwd,
        resolvedProjectId,
        payload.attachments
      )
      if (!invocation.ok) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          chunk: invocation.error || 'Falha ao montar comando do CLI.'
        })
        return
      }

      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'start',
        agentId: profile.cliId,
        agentName: agentDisplayName
      })

      const enhancedPath = getEnhancedPathEnv()
      const fileCapture = new ExecutionFileCapture()
      await fileCapture.start(cwdRes.cwd)

      const isProfileRunAborted = (): boolean =>
        this.abortedRequests.has(payload.requestId) ||
        agentExecutionService.getActiveRunId(profile.id) !== payload.requestId

      if (isProfileRunAborted()) {
        fileCapture.cancel()
        this.abortedRequests.delete(payload.requestId)
        return
      }

      const runCtx = pluginRunRegistry.register({
        agentId: profile.id,
        projectId: resolvedProjectId,
        source: 'agent',
        onLog: (message) => {
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'stderr',
            agentId: profile.cliId,
            agentName: agentDisplayName,
            chunk: `${message}\n`
          })
        }
      })

      const vaultRun = resolveVaultEnvForRun({
        cliId: profile.cliId,
        agentProfile: profile
      })
      if (vaultRun.warning) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'stderr',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          chunk: `[Aviso] ${vaultRun.warning}\n`
        })
      }

      let stdoutPreview = ''
      try {
        const res = await runTrackedCliSubprocess({
          cliId: profile.cliId,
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
          userPrompt: payload.prompt,
          requestedModel: profile.modelId,
          origin: 'agente',
          requestId: payload.requestId,
          projectId: resolvedProjectId,
          sessionId: payload.sessionId,
          agentProfileId: profile.id,
          agentProfileName: agentDisplayName,
          onChildSpawned: (child) => {
            if (isProfileRunAborted()) {
              try {
                child.kill('SIGTERM')
              } catch {
                // ignore
              }
              return
            }
            pluginRunRegistry.attachPid(runCtx.runToken, child.pid)
            this.activeProcesses.set(payload.requestId, child)
            agentExecutionService.attachChildToLock(profile.id, payload.requestId, child)
          },
          onStdoutText: (text) => {
            if (stdoutPreview.length < 300) {
              stdoutPreview += text
            }
            emitStream({
              requestId: payload.requestId,
              sessionId: payload.sessionId,
              type: 'stdout',
              agentId: profile.cliId,
              agentName: agentDisplayName,
              chunk: text
            })
          },
          onStderrText: (text) => {
            emitStream({
              requestId: payload.requestId,
              sessionId: payload.sessionId,
              type: 'stderr',
              agentId: profile.cliId,
              agentName: agentDisplayName,
              chunk: text
            })
          },
          isAborted: () => this.abortedRequests.has(payload.requestId)
        })

        const wasAborted = this.abortedRequests.has(payload.requestId)
        this.activeProcesses.delete(payload.requestId)
        this.abortedRequests.delete(payload.requestId)

        await fileCapture.finish({
          sessionId: payload.sessionId,
          projectId: resolvedProjectId,
          model: res.usageRecord.model || profile.modelId,
          cli: profile.cliId
        })

        if (res.spawnError) {
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'error',
            agentId: profile.cliId,
            agentName: agentDisplayName,
            chunk: res.spawnError
          })
          if (!wasAborted) {
            notificationService.notifyEvent(
              {
                kind: 'cli_error',
                agentName: profile.name,
                previewText: res.spawnError
              },
              { kind: 'agent', agentId: profile.id, tab: 'chat' }
            )
          }
          return
        }

        if (
          res.exitCode !== 0 &&
          res.exitCode !== null &&
          isModelUnavailableOutput(res.combinedOutput)
        ) {
          const unavailableMsg =
            profile.modelId && profile.modelId !== 'default'
              ? `Modelo indisponível: ${profile.modelId}`
              : 'Modelo indisponível'
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'error',
            agentId: profile.cliId,
            agentName: agentDisplayName,
            errorCode: 'MODEL_UNAVAILABLE',
            chunk: unavailableMsg
          })
          if (!wasAborted) {
            notificationService.notifyEvent(
              {
                kind: 'cli_error',
                agentName: profile.name,
                previewText: unavailableMsg
              },
              { kind: 'agent', agentId: profile.id, tab: 'chat' }
            )
          }
          return
        }

        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'done',
          agentId: profile.cliId,
          agentName: agentDisplayName,
          exitCode: res.exitCode
        })
        if (!wasAborted) {
          if (res.exitCode !== 0 && res.exitCode !== null) {
            notificationService.notifyEvent(
              {
                kind: 'cli_error',
                agentName: profile.name,
                previewText: res.combinedOutput || `Processo encerrado com código ${res.exitCode}`
              },
              { kind: 'agent', agentId: profile.id, tab: 'chat' }
            )
          } else {
            notificationService.notifyEvent(
              {
                kind: 'agent_finished',
                agentName: profile.name,
                previewText: stdoutPreview
              },
              { kind: 'agent', agentId: profile.id, tab: 'chat' }
            )
          }
        }
      } finally {
        this.activeProcesses.delete(payload.requestId)
        this.abortedRequests.delete(payload.requestId)
        pluginRunRegistry.unregister(runCtx.runToken)
        fileCapture.cancel()
      }
    } finally {
      agentExecutionService.releaseLock(profile.id, payload.requestId)
    }
  }

  async executePrompt(
    payload: SendPromptPayload,
    emitStream: (event: StreamEvent) => void,
    emitStatusUpdate: (agents: AgentInfo[]) => void
  ): Promise<void> {
    if (this.cachedAgents.length === 0) {
      await this.refreshAgents()
    }

    if (payload.agentProfileId) {
      const profile = agentStorage.getAgent(payload.agentProfileId)
      if (!profile) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: isActiveAgentId(payload.agentId)
            ? payload.agentId
            : resolveFallbackAgentId(storageManager.getConfig()),
          agentName: 'Winess Agent',
          chunk: `Agente não encontrado: ${payload.agentProfileId}`
        })
        return
      }
      await this.executeAgentProfilePrompt(profile, payload, emitStream)
      return
    }

    if (isRetiredProvider(payload.agentId)) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: RETIRED_KIMIKA_AGENT_ID,
        agentName: 'Kimika (legado)',
        chunk: RETIRED_KIMIKA_ERROR_MESSAGE
      })
      return
    }

    const { mode, queue } = this.resolveExecutionQueue(payload.agentId)

    if (queue.length === 0) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: resolveFallbackAgentId(storageManager.getConfig()),
        agentName: 'Winess Router',
        chunk: 'No local agent is available or enabled. Please check your configuration in the Setup Wizard.'
      })
      return
    }

    const cwd = (payload.overrideWorkingDirectory || payload.workingDirectory)?.trim() || os.homedir()
    let isDir = false
    try {
      isDir = fs.existsSync(cwd) && fs.statSync(cwd).isDirectory()
    } catch {
      isDir = false
    }

    if (!isDir) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: queue[0]?.id || resolveFallbackAgentId(storageManager.getConfig()),
        agentName: queue[0]?.name || 'Winess Router',
        errorCode: 'CWD_NOT_FOUND',
        chunk: `Diretório de trabalho não encontrado: "${cwd}". Execução cancelada.`
      })
      return
    }

    const config = storageManager.getConfig()
    const primaryAgent = queue[0]
    const explicitModel =
      payload.model ||
      (primaryAgent ? config?.selectedModels?.[primaryAgent.id] : undefined)

    // Pre-execution model check when an explicit model is configured (Section 6.4)
    if (primaryAgent && explicitModel && explicitModel !== 'default') {
      const modelRes = await modelDiscoveryService.validateModelForAgent(
        primaryAgent.id,
        explicitModel
      )
      if (!modelRes.valid) {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: primaryAgent.id,
          agentName: primaryAgent.name,
          errorCode: 'MODEL_UNAVAILABLE',
          chunk: modelRes.error || `Modelo indisponível: ${explicitModel}`
        })
        return
      }
    }

    const chatStartedAt = Date.now()
    const resolvedProjectId = this.resolveProjectId(payload)
    const projectLabel = resolvedProjectId
      ? storageManager.getProjects().find((p) => p.id === resolvedProjectId)?.name
      : undefined
    const sessionTarget = {
      kind: 'session' as const,
      sessionId: payload.sessionId,
      projectId: resolvedProjectId ?? undefined
    }

    const fullPrompt = this.buildContextualPrompt(payload)

    let kanbanChangesCapture: KanbanChangesCaptureSession | null = null
    if (payload.kanbanCardId && resolvedProjectId) {
      try {
        kanbanChangesCapture = await kanbanChangesService.beginCapture(
          resolvedProjectId,
          payload.kanbanCardId,
          cwd
        )
      } catch (err) {
        console.warn('[Winess Runner] Falha ao iniciar captura de mudanças:', err)
      }
    }
    const finishKanbanChangesCapture = async (): Promise<void> => {
      if (!kanbanChangesCapture) return
      const session = kanbanChangesCapture
      kanbanChangesCapture = null
      try {
        await session.finish()
      } catch (err) {
        console.warn('[Winess Runner] Falha ao finalizar captura de mudanças:', err)
      }
    }

    for (let attempt = 0; attempt < queue.length; attempt++) {
      const currentAgent = queue[attempt]
      const nextAgent = queue[attempt + 1]

      this.markAgentQuotaStatus(currentAgent.id, 'running')
      emitStatusUpdate(this.getAgentsSnapshot())

      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'start',
        agentId: currentAgent.id,
        agentName: currentAgent.name
      })

      if (payload.simulateQuotaErrorOnFirstAgent && attempt === 0) {
        await new Promise((r) => setTimeout(r, 450))
        this.markAgentQuotaStatus(currentAgent.id, 'exhausted')
        emitStatusUpdate(this.getAgentsSnapshot())

        if (mode === 'AUTO' && !payload.disableFailover && nextAgent) {
          const notice = `[Winess Router: Quota limit reached on Agent ${currentAgent.name}. Routing to Agent ${nextAgent.name}...]`
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'failover',
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            failoverFrom: currentAgent.id,
            failoverTo: nextAgent.id,
            notice
          })
          continue
        } else {
          await finishKanbanChangesCapture()
          const errMsg = `HTTP 429: Rate limit exceeded on agent ${currentAgent.name}. (${mode} mode with no fallback agent available).`
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'error',
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            chunk: errMsg
          })
          notificationService.notifyEvent(
            {
              kind: 'cli_error',
              agentName: currentAgent.name,
              contextLabel: projectLabel,
              previewText: errMsg
            },
            sessionTarget
          )
          return
        }
      }

      const result = await this.runSingleAgentSubprocess(
        currentAgent,
        fullPrompt,
        payload,
        emitStream
      )

      if (result.modelUnavailableError) {
        await finishKanbanChangesCapture()
        this.markAgentQuotaStatus(currentAgent.id, 'ready')
        emitStatusUpdate(this.getAgentsSnapshot())
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: currentAgent.id,
          agentName: currentAgent.name,
          errorCode: 'MODEL_UNAVAILABLE',
          chunk: result.modelUnavailableError
        })
        if (!result.aborted) {
          notificationService.notifyEvent(
            {
              kind: 'cli_error',
              agentName: currentAgent.name,
              contextLabel: projectLabel,
              previewText: result.modelUnavailableError
            },
            sessionTarget
          )
        }
        return
      }

      if (result.quotaExhausted) {
        this.markAgentQuotaStatus(currentAgent.id, 'exhausted')
        emitStatusUpdate(this.getAgentsSnapshot())

        if (mode === 'AUTO' && !payload.disableFailover && nextAgent) {
          const notice = `[Winess Router: Quota limit reached on Agent ${currentAgent.name}. Routing to Agent ${nextAgent.name}...]`
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'failover',
            agentId: currentAgent.id,
            agentName: currentAgent.name,
            failoverFrom: currentAgent.id,
            failoverTo: nextAgent.id,
            notice
          })
          continue
        }

        await finishKanbanChangesCapture()
        const errMsg =
          result.errorSummary ||
          `Quota/usage limit reached on agent ${currentAgent.name} and no fallback agent is available.`
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'error',
          agentId: currentAgent.id,
          agentName: currentAgent.name,
          chunk: errMsg
        })
        if (!result.aborted) {
          notificationService.notifyEvent(
            {
              kind: 'cli_error',
              agentName: currentAgent.name,
              contextLabel: projectLabel,
              previewText: errMsg
            },
            sessionTarget
          )
        }
        return
      }

      await finishKanbanChangesCapture()
      this.markAgentQuotaStatus(currentAgent.id, 'ready')
      emitStatusUpdate(this.getAgentsSnapshot())

      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'done',
        agentId: currentAgent.id,
        agentName: currentAgent.name,
        exitCode: result.exitCode
      })
      if (!result.aborted) {
        if (result.errorSummary || (result.exitCode !== 0 && result.exitCode !== null)) {
          notificationService.notifyEvent(
            {
              kind: 'cli_error',
              agentName: currentAgent.name,
              contextLabel: projectLabel,
              previewText:
                result.errorSummary || `Processo encerrado com código ${result.exitCode}`
            },
            sessionTarget
          )
        } else {
          notificationService.notifyEvent(
            {
              kind: 'chat_completed',
              durationMs: Date.now() - chatStartedAt,
              agentName: currentAgent.name,
              contextLabel: projectLabel,
              previewText: result.previewText
            },
            sessionTarget
          )
        }
      }
      return
    }
  }

  private async runSingleAgentSubprocess(
    agent: AgentInfo,
    fullPrompt: string,
    payload: SendPromptPayload,
    emitStream: (event: StreamEvent) => void
  ): Promise<{
    exitCode: number | null
    quotaExhausted: boolean
    errorSummary?: string
    modelUnavailableError?: string
    previewText?: string
    aborted?: boolean
  }> {
    const config = storageManager.getConfig()
    const cwd =
      (payload.overrideWorkingDirectory || payload.workingDirectory)?.trim() || os.homedir()
    let isDir = false
    try {
      isDir = fs.existsSync(cwd) && fs.statSync(cwd).isDirectory()
    } catch {
      isDir = false
    }
    if (!isDir) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: agent.id,
        agentName: agent.name,
        errorCode: 'CWD_NOT_FOUND',
        chunk: `Diretório de trabalho não encontrado: "${cwd}".`
      })
      return {
        exitCode: 1,
        quotaExhausted: false,
        errorSummary: `Diretório de trabalho não encontrado: "${cwd}".`
      }
    }

    const enhancedPath = getEnhancedPathEnv()
    const chatSettings = storageManager.getChatSettings()
    const resolvedProjectId = chatSettings.includeProjectSkills
      ? this.resolveProjectId(payload)
      : undefined
    const resolvedModel =
      (agent.id === (payload.agentId || config?.selectedAgentId) ? payload.model : undefined) ||
      config?.selectedModels?.[agent.id]
    const skillDirs = getApplicableSkillDirectories({
      projectId: resolvedProjectId
    })
    const attachmentDirs = getAttachmentDirectories(payload.attachments)
    const effectivePermissions = resolveRunEffectivePermissions(null)
    // Sem permissão de leitura nenhum diretório extra é exposto à CLI.
    const extraDirs =
      effectivePermissions.actions.readFiles === 'deny'
        ? []
        : Array.from(new Set([...skillDirs, ...attachmentDirs]))
    const invocation = this.buildCliInvocation(
      agent,
      fullPrompt,
      resolvedModel,
      extraDirs,
      effectivePermissions
    )
    if (!invocation.ok) {
      const errMsg = invocation.error || 'Falha ao montar comando do CLI.'
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'error',
        agentId: agent.id,
        agentName: agent.name,
        chunk: errMsg
      })
      return {
        exitCode: 1,
        quotaExhausted: false,
        errorSummary: errMsg
      }
    }

    const fileCapture = new ExecutionFileCapture()
    await fileCapture.start(cwd)

    const runSource: RunContextSource = payload.kanbanCardId
      ? 'kanban'
      : resolvedProjectId
        ? 'project-chat'
        : 'chat'

    const runCtx = pluginRunRegistry.register({
      projectId: resolvedProjectId,
      source: runSource,
      onLog: (message) => {
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'stderr',
          agentId: agent.id,
          agentName: agent.name,
          chunk: `${message}\n`
        })
      }
    })

    const vaultRun = resolveVaultEnvForRun({
      cliId: agent.id
    })
    if (vaultRun.warning) {
      emitStream({
        requestId: payload.requestId,
        sessionId: payload.sessionId,
        type: 'stderr',
        agentId: agent.id,
        agentName: agent.name,
        chunk: `[Aviso] ${vaultRun.warning}\n`
      })
    }

    let stdoutPreview = ''
    try {
      const res = await runTrackedCliSubprocess({
        cliId: agent.id,
        executable: invocation.executable,
        plainArgs: invocation.args,
        cwd,
        env: {
          ...process.env,
          ...vaultRun.env,
          PATH: enhancedPath,
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          WINESS_RUN_TOKEN: runCtx.runToken
        },
        useStdin: invocation.useStdin,
        stdinText: fullPrompt,
        inputText: fullPrompt,
        userPrompt: payload.prompt,
        requestedModel: resolvedModel,
        origin: payload.kanbanCardId ? 'kanban' : 'chat',
        requestId: payload.requestId,
        projectId: resolvedProjectId,
        sessionId: payload.sessionId,
        kanbanCardId: payload.kanbanCardId,
        onChildSpawned: (child) => {
          pluginRunRegistry.attachPid(runCtx.runToken, child.pid)
          this.activeProcesses.set(payload.requestId, child)
        },
        onStdoutText: (text) => {
          if (stdoutPreview.length < 300) {
            stdoutPreview += text
          }
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'stdout',
            agentId: agent.id,
            agentName: agent.name,
            chunk: text
          })
        },
        onStderrText: (text) => {
          emitStream({
            requestId: payload.requestId,
            sessionId: payload.sessionId,
            type: 'stderr',
            agentId: agent.id,
            agentName: agent.name,
            chunk: text
          })
        },
        shouldKillOnOutput: (chunk, combined) =>
          isQuotaOrRateLimitError(chunk) || isQuotaOrRateLimitError(combined),
        isAborted: () => this.abortedRequests.has(payload.requestId)
      })

      const wasAborted = this.abortedRequests.has(payload.requestId)
      this.activeProcesses.delete(payload.requestId)
      this.abortedRequests.delete(payload.requestId)

      await fileCapture.finish({
        sessionId: payload.sessionId,
        projectId: resolvedProjectId,
        model: res.usageRecord.model || resolvedModel,
        cli: agent.id
      })

      if (res.spawnError) {
        if (isQuotaOrRateLimitError(res.spawnError)) {
          return {
            exitCode: 1,
            quotaExhausted: true,
            errorSummary: res.spawnError,
            aborted: wasAborted
          }
        }
        emitStream({
          requestId: payload.requestId,
          sessionId: payload.sessionId,
          type: 'stderr',
          agentId: agent.id,
          agentName: agent.name,
          chunk: `\n[Error spawning subprocess ${agent.command}: ${res.spawnError}]\n`
        })
        return {
          exitCode: 1,
          quotaExhausted: false,
          errorSummary: res.spawnError,
          aborted: wasAborted
        }
      }

      if (
        res.exitCode !== 0 &&
        res.exitCode !== null &&
        isModelUnavailableOutput(res.combinedOutput)
      ) {
        const unavailableMsg =
          resolvedModel && resolvedModel !== 'default'
            ? `Modelo indisponível: ${resolvedModel}`
            : 'Modelo indisponível'
        return {
          exitCode: res.exitCode,
          quotaExhausted: false,
          modelUnavailableError: unavailableMsg,
          aborted: wasAborted
        }
      }

      if (res.killedByHook || isQuotaOrRateLimitError(res.combinedOutput)) {
        return {
          exitCode: res.exitCode,
          quotaExhausted: true,
          errorSummary: res.combinedOutput.trim(),
          aborted: wasAborted
        }
      }

      return {
        exitCode: res.exitCode,
        quotaExhausted: false,
        previewText: stdoutPreview,
        aborted: wasAborted
      }
    } finally {
      this.activeProcesses.delete(payload.requestId)
      this.abortedRequests.delete(payload.requestId)
      pluginRunRegistry.unregister(runCtx.runToken)
      fileCapture.cancel()
    }
  }
}

export const agentRunner = new AgentRunner()
