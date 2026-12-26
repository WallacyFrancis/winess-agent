import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentRunRecord,
  ChatAttachment,
  ChatSession,
  ChatSettings,
  CliModelOption,
  CliModelsCacheMap,
  MachineIdentity,
  PluginRecord,
  Project,
  SkillRecord,
  PermissionsSettings
} from '../../types'
import { isModelAvailableInCache, resolveModelOption } from '../../constants/models'
import { ToastVariant } from '../Toast'
import { PendingAttachment } from '../shared/AttachmentComposerBar'
import { AgentModelPopover } from './AgentModelPopover'
import { AgentRunsTab } from './AgentRunsTab'
import { AgentChatTab } from './AgentChatTab'
import { AgentEditor } from './AgentEditor'
import { getEffortLabel } from './agentUtils'

export type AgentDetailTabId = 'chat' | 'runs' | 'config'

interface AgentDetailProps {
  agent: AgentProfile
  runs: AgentRunRecord[]
  liveOutputs: Record<string, string>
  cliAgents: AgentInfo[]
  defaultCliId: AgentId
  projects: Project[]
  skills?: SkillRecord[]
  globalPermissions?: PermissionsSettings
  plugins?: PluginRecord[]
  currentMachine?: MachineIdentity | null
  onSyncAgentSkills?: (agentId: string, linkedSkillIds: string[]) => Promise<void>
  modelsCache: CliModelsCacheMap
  sessions: ChatSession[]
  isChatStreaming: boolean
  chatSettings?: ChatSettings
  initialTabOverride?: AgentDetailTabId | null
  onClearTabOverride?: () => void
  onRefreshModels: (cliId: AgentId) => Promise<void> | void
  onQuickChangeModel: (
    agentId: string,
    modelId: string,
    modelLabel?: string
  ) => Promise<AgentProfile | void>
  onToggleRoutine: (agentId: string, enabled: boolean) => Promise<void>
  onRunNow: (
    agentId: string,
    promptOverride?: string
  ) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>
  onStopRun: (agentId: string, runId?: string) => Promise<boolean>
  onOpenRunAsChat: (agentId: string, runId: string) => Promise<ChatSession>
  onSaveAgent: (draft: Partial<AgentProfile> & { id?: string }) => Promise<AgentProfile>
  onDeleteAgent: (agentId: string) => Promise<void>
  onSendChatMessage: (
    agent: AgentProfile,
    sessionId: string,
    prompt: string,
    attachments?: PendingAttachment[]
  ) => Promise<void>
  onCreateChatSession: (agent: AgentProfile) => Promise<ChatSession>
  onDeleteChatSession: (sessionId: string) => Promise<void>
  onAbortChatPrompt: () => Promise<void> | void
  onOpenAttachment?: (attachment: ChatAttachment) => void
  onToast?: (
    message: string,
    variant?: ToastVariant,
    actionLabel?: string,
    onAction?: () => void
  ) => void
}

export const AgentDetail: React.FC<AgentDetailProps> = ({
  agent,
  runs,
  liveOutputs,
  cliAgents,
  defaultCliId,
  projects,
  skills = [],
  globalPermissions,
  plugins: pluginsProp,
  currentMachine: currentMachineProp,
  onSyncAgentSkills,
  modelsCache,
  sessions,
  isChatStreaming,
  chatSettings,
  initialTabOverride,
  onClearTabOverride,
  onRefreshModels,
  onQuickChangeModel,
  onToggleRoutine,
  onRunNow,
  onStopRun,
  onOpenRunAsChat,
  onSaveAgent,
  onDeleteAgent,
  onSendChatMessage,
  onCreateChatSession,
  onDeleteChatSession,
  onAbortChatPrompt,
  onOpenAttachment,
  onToast
}) => {
  const modelBtnRef = useRef<HTMLButtonElement>(null)
  const runNowPopoverRef = useRef<HTMLDivElement>(null)

  // Rule 1: Opens on 'runs' if agent.routine !== null; opens on 'chat' if agent.routine === null
  const computeDefaultTab = (a: AgentProfile): AgentDetailTabId =>
    a.routine !== null ? 'runs' : 'chat'

  const [activeTab, setActiveTab] = useState<AgentDetailTabId>(() =>
    initialTabOverride || computeDefaultTab(agent)
  )
  const [activeChatSessionId, setActiveChatSessionId] = useState<string | null>(null)
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false)
  const [manualPromptPopoverOpen, setManualPromptPopoverOpen] = useState(false)
  const [manualPromptDraft, setManualPromptDraft] = useState('')
  const [isTriggeringRun, setIsTriggeringRun] = useState(false)
  const [loadedPlugins, setLoadedPlugins] = useState<PluginRecord[]>([])
  const [loadedMachine, setLoadedMachine] = useState<MachineIdentity | null>(null)

  const allPlugins = pluginsProp ?? loadedPlugins
  const effectiveMachine = currentMachineProp !== undefined ? currentMachineProp : loadedMachine

  useEffect(() => {
    if (pluginsProp !== undefined) return
    let active = true
    void window.winessAPI?.plugins
      ?.list()
      .then((list) => {
        if (active && Array.isArray(list)) setLoadedPlugins(list)
      })
      .catch(() => {})
    const unsub = window.winessAPI?.plugins?.onChanged?.((list) => {
      if (active && Array.isArray(list)) setLoadedPlugins(list)
    })
    return () => {
      active = false
      unsub?.()
    }
  }, [pluginsProp])

  useEffect(() => {
    if (currentMachineProp !== undefined) return
    let active = true
    void window.winessAPI?.plugins
      ?.getMachine()
      .then((m) => {
        if (active) setLoadedMachine(m)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [currentMachineProp])

  const linkedPlugins = useMemo(() => {
    const ids = agent.pluginIds || []
    if (ids.length === 0) return []
    return allPlugins.filter((p) => ids.includes(p.id))
  }, [agent.pluginIds, allPlugins])

  const prevAgentIdRef = useRef<string>(agent.id)

  useEffect(() => {
    if (initialTabOverride) {
      setActiveTab(initialTabOverride)
      onClearTabOverride?.()
      prevAgentIdRef.current = agent.id
      return
    }
    if (prevAgentIdRef.current !== agent.id) {
      prevAgentIdRef.current = agent.id
      setActiveTab(computeDefaultTab(agent))
      setActiveChatSessionId(null)
    }
  }, [agent.id, agent.routine, initialTabOverride, onClearTabOverride])

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent): void => {
      if (
        runNowPopoverRef.current &&
        !runNowPopoverRef.current.contains(e.target as Node)
      ) {
        setManualPromptPopoverOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [])

  const modelOption = resolveModelOption(
    modelsCache,
    agent.cliId,
    agent.modelId,
    agent.modelLabel
  )
  const isModelValid = isModelAvailableInCache(modelsCache, agent.cliId, agent.modelId)

  const scopeProject = agent.scopeProjectId
    ? projects.find((p) => p.id === agent.scopeProjectId)
    : null

  const activeRun = runs.find((r) => r.status === 'running') || null
  const isRunning = Boolean(activeRun)

  const handleSelectModel = async (m: CliModelOption): Promise<void> => {
    await onQuickChangeModel(agent.id, m.id, m.label)
    onToast?.('Modelo atualizado para as próximas execuções', 'info')
  }

  const triggerManualExecution = async (promptOverride?: string): Promise<void> => {
    if (isTriggeringRun) return
    setIsTriggeringRun(true)
    setActiveTab('runs')
    try {
      const res = await onRunNow(agent.id, promptOverride)
      if (!res.ok && res.error) {
        onToast?.(res.error, 'error')
      }
    } finally {
      setIsTriggeringRun(false)
    }
  }

  const handleRunNowClick = (): void => {
    const routinePrompt = agent.routine?.prompt?.trim()
    if (routinePrompt) {
      void triggerManualExecution(routinePrompt)
    } else {
      setManualPromptPopoverOpen((prev) => !prev)
    }
  }

  const handleConfirmManualPrompt = (): void => {
    const trimmed = manualPromptDraft.trim()
    if (!trimmed) return
    setManualPromptPopoverOpen(false)
    setManualPromptDraft('')
    void triggerManualExecution(trimmed)
  }

  const handleOpenRunAsChatInternal = async (runId: string): Promise<void> => {
    try {
      const chatSession = await onOpenRunAsChat(agent.id, runId)
      setActiveChatSessionId(chatSession.id)
      setActiveTab('chat')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao abrir execução como chat.'
      onToast?.(msg, 'error')
    }
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Detail Header (.dhead) */}
      <div className="flex items-start gap-[14px] pt-[20px] px-[28px] pb-[14px] shrink-0 select-none">
        <div className="w-[56px] h-[56px] rounded-[12px] bg-[var(--sel)] grid place-items-center text-[30px] shrink-0 emo">
          {agent.emoji || '🤖'}
        </div>

        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold tracking-[-0.025em] leading-[1.25] text-[var(--text)] truncate">
            {agent.name}
          </h1>

          {/* Metadata Row (.dmeta) */}
          <div className="flex items-center gap-[6px] mt-[6px] flex-wrap">
            {/* Clickable Model Chip */}
            <button
              ref={modelBtnRef}
              type="button"
              aria-label={`Trocar modelo atual (${modelOption.label})`}
              onClick={() => setModelPopoverOpen((prev) => !prev)}
              className={`inline-flex items-center gap-[6px] px-[8px] py-[3px] rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[12px] transition-colors cursor-pointer ${
                !isModelValid ? 'text-[var(--red-text)]' : 'text-[var(--text)]'
              }`}
            >
              <span className="text-[10px] text-[var(--faint)]">◇</span>
              <span className="truncate max-w-[220px]">{modelOption.label}</span>
              <svg
                className="w-[12px] h-[12px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 10l4 4 4-4" />
              </svg>
            </button>

            {/* Scope Chip */}
            <span className="inline-flex items-center gap-[5px] text-[11.5px] text-[var(--muted)] px-[8px] py-[2px] rounded-full bg-[var(--hover)] border border-[var(--line)] whitespace-nowrap">
              {scopeProject ? (
                <>
                  <i className="emo text-[11px]">📁</i>
                  <span>{scopeProject.name}</span>
                </>
              ) : (
                <span>Nenhum · home</span>
              )}
            </span>

            {/* Effort Chip */}
            <span className="inline-flex items-center gap-[5px] text-[11.5px] text-[var(--muted)] px-[8px] py-[2px] rounded-full bg-[var(--hover)] border border-[var(--line)] whitespace-nowrap">
              {getEffortLabel(agent.effort)}
            </span>

            {agent.mode === 'manual' && (
              <span className="inline-flex items-center gap-[5px] text-[11.5px] text-[var(--muted)] px-[8px] py-[2px] rounded-full bg-[var(--hover)] border border-[var(--line)] whitespace-nowrap">
                Manual
              </span>
            )}

            {linkedPlugins.map((plugin) => (
              <span
                key={plugin.id}
                title={`Plugin MCP: ${plugin.name}`}
                className="inline-flex items-center gap-[4px] text-[11.5px] text-[var(--muted)] px-[8px] py-[2px] rounded-full bg-[var(--hover)] border border-[var(--line)] whitespace-nowrap"
              >
                <i className="emo text-[11px]">{plugin.icon || '🔌'}</i>
                <span className="max-w-[120px] truncate">{plugin.name}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Right Actions (.dacts) */}
        <div className="ml-auto flex items-center gap-[10px] pt-[8px] shrink-0">
          {agent.routine && (
            <div className="text-[12px] text-[var(--muted)] flex items-center gap-[8px]">
              <span>Rotina</span>
              <button
                type="button"
                role="switch"
                aria-checked={agent.routine.enabled}
                aria-label={agent.routine.enabled ? 'Pausar rotina' : 'Ativar rotina'}
                onClick={() => void onToggleRoutine(agent.id, !agent.routine?.enabled)}
                className={`w-[26px] h-[15px] rounded-full relative shrink-0 transition-colors cursor-pointer ${
                  agent.routine.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
                }`}
              >
                <span
                  className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
                    agent.routine.enabled ? 'left-[13px]' : 'left-[2px]'
                  }`}
                />
              </button>
            </div>
          )}

          {isRunning && (
            <button
              type="button"
              onClick={() => void onStopRun(agent.id, activeRun?.id)}
              className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
            >
              <Square className="w-[11px] h-[11px] fill-current" />
              <span>Parar</span>
            </button>
          )}

          <div ref={runNowPopoverRef} className="relative">
            <button
              type="button"
              disabled={isTriggeringRun}
              onClick={handleRunNowClick}
              className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-[12px] h-[12px] fill-current" />
              <span>Executar agora</span>
            </button>

            {manualPromptPopoverOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-[320px] p-3 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl flex flex-col gap-2">
                <div className="text-[12px] font-medium text-[var(--text)]">
                  Prompt para execução manual
                </div>
                <input
                  type="text"
                  value={manualPromptDraft}
                  onChange={(e) => setManualPromptDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && manualPromptDraft.trim()) {
                      e.preventDefault()
                      handleConfirmManualPrompt()
                    } else if (e.key === 'Escape') {
                      setManualPromptPopoverOpen(false)
                    }
                  }}
                  placeholder="Descreva o que o agente deve executar…"
                  aria-label="Prompt para execução manual"
                  className="h-[30px] px-2.5 rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setManualPromptPopoverOpen(false)}
                    className="h-[26px] px-2.5 rounded-[6px] bg-[var(--hover)] text-[11.5px] text-[var(--muted)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!manualPromptDraft.trim()}
                    onClick={handleConfirmManualPrompt}
                    className="h-[26px] px-2.5 rounded-[6px] bg-[var(--accent)] text-white text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                  >
                    Executar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabs (.tabs) — Exact order: Chat | Execuções | Configuração */}
      <div
        role="tablist"
        aria-label="Abas do agente"
        className="flex items-end gap-[20px] px-[28px] h-[42px] border-b border-[var(--line)] shrink-0 select-none"
      >
        {(
          [
            { id: 'chat', label: 'Chat' },
            { id: 'runs', label: 'Execuções' },
            { id: 'config', label: 'Configuração' }
          ] as Array<{ id: AgentDetailTabId; label: string }>
        ).map((tab) => {
          const isOn = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isOn}
              onClick={() => setActiveTab(tab.id)}
              className={`pb-[11px] text-[13px] border-b-[1.5px] -mb-[1px] transition-colors cursor-pointer ${
                isOn
                  ? 'text-[var(--text)] border-[var(--accent)] font-medium'
                  : 'text-[var(--faint)] border-transparent hover:text-[var(--muted)]'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Body */}
      {activeTab === 'runs' && (
        <AgentRunsTab
          agent={agent}
          runs={runs}
          liveOutputs={liveOutputs}
          onOpenRunAsChat={handleOpenRunAsChatInternal}
        />
      )}

      {activeTab === 'chat' && (
        <AgentChatTab
          agent={agent}
          sessions={sessions}
          projects={projects}
          modelsCache={modelsCache}
          activeChatSessionId={activeChatSessionId}
          isStreaming={isChatStreaming}
          chatSettings={chatSettings}
          onSelectChatSession={(sid) => setActiveChatSessionId(sid)}
          onCreateChatSession={async () => {
            const created = await onCreateChatSession(agent)
            setActiveChatSessionId(created.id)
            return created
          }}
          onDeleteChatSession={async (sid) => {
            await onDeleteChatSession(sid)
            if (activeChatSessionId === sid) {
              setActiveChatSessionId(null)
            }
          }}
          onSendPrompt={async (sid, prompt, attachments) => {
            await onSendChatMessage(agent, sid, prompt, attachments)
          }}
          onAbortPrompt={onAbortChatPrompt}
          onQuickChangeModel={handleSelectModel}
          onRefreshModels={onRefreshModels}
          onErrorToast={(msg) => onToast?.(msg, 'error')}
          onOpenAttachment={onOpenAttachment}
        />
      )}

      {activeTab === 'config' && (
        <AgentEditor
          mode="edit"
          initialDraft={agent}
          cliAgents={cliAgents}
          defaultCliId={defaultCliId}
          projects={projects}
          skills={skills}
          globalPermissions={globalPermissions}
          plugins={allPlugins}
          currentMachine={effectiveMachine}
          onSyncAgentSkills={onSyncAgentSkills}
          modelsCache={modelsCache}
          onRefreshModels={onRefreshModels}
          onSave={async (draft) => {
            const saved = await onSaveAgent({ ...draft, id: agent.id })
            onToast?.('Alterações salvas', 'info')
            return saved
          }}
          onSaveAndTest={async (draft, promptOverride) => {
            const saved = await onSaveAgent({ ...draft, id: agent.id })
            setActiveTab('runs')
            const res = await onRunNow(saved.id, promptOverride)
            if (!res.ok && res.error) {
              onToast?.(res.error, 'error')
            }
          }}
          onDelete={async (aid) => {
            await onDeleteAgent(aid)
          }}
        />
      )}

      {modelPopoverOpen && (
        <AgentModelPopover
          cliId={agent.cliId}
          currentModelId={agent.modelId}
          modelsCache={modelsCache}
          anchorRect={modelBtnRef.current?.getBoundingClientRect() || null}
          onSelectModel={(m) => void handleSelectModel(m)}
          onRefreshModels={onRefreshModels}
          onClose={() => setModelPopoverOpen(false)}
        />
      )}
    </div>
  )
}
