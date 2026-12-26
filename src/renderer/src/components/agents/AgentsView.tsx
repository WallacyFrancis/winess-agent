import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentRunRecord,
  ChatAttachment,
  ChatSession,
  ChatSettings,
  CliModelsCacheMap,
  Project,
  SkillRecord,
  PermissionsSettings
} from '../../types'
import { ToastVariant } from '../Toast'
import { PendingAttachment } from '../shared/AttachmentComposerBar'
import { AgentEmptyState } from './AgentEmptyState'
import { AgentCard } from './AgentCard'
import { AgentEditor } from './AgentEditor'
import { AgentDetail } from './AgentDetail'
import { deriveAgentDescription } from './agentUtils'

export type AgentsSubView = 'list' | 'create' | 'detail'
export type AgentsFilterMode = 'all' | 'with_routine' | 'without_routine'

function isEditableTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}

export interface AgentsViewProps {
  customAgents: AgentProfile[]
  cliAgents: AgentInfo[]
  defaultCliId: AgentId
  projects: Project[]
  activeProject?: Project | null
  skills?: SkillRecord[]
  globalPermissions?: PermissionsSettings
  onSyncAgentSkills?: (agentId: string, linkedSkillIds: string[]) => Promise<void>
  modelsCache: CliModelsCacheMap
  sessions: ChatSession[]
  selectedAgentId: string | null
  subView: AgentsSubView
  runsByAgent: Record<string, AgentRunRecord[]>
  liveOutputs: Record<string, string>
  onChangeSubView: (view: AgentsSubView, agentId?: string | null) => void
  onRefreshModels: (cliId?: AgentId) => Promise<void> | void
  onSaveAgent: (draft: Partial<AgentProfile> & { id?: string }) => Promise<AgentProfile>
  onDeleteAgent: (agentId: string) => Promise<void>
  onToggleRoutine: (agentId: string, enabled: boolean) => Promise<void>
  onQuickChangeModel: (
    agentId: string,
    modelId: string,
    modelLabel?: string
  ) => Promise<AgentProfile | void>
  onRunAgentNow: (
    agentId: string,
    promptOverride?: string
  ) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>
  onStopAgentRun: (agentId: string, runId?: string) => Promise<boolean>
  onOpenRunAsChat: (agentId: string, runId: string) => Promise<ChatSession>
  onSendAgentChatMessage: (
    agent: AgentProfile,
    sessionId: string,
    prompt: string,
    attachments?: PendingAttachment[]
  ) => Promise<void>
  onCreateAgentChatSession: (agent: AgentProfile) => Promise<ChatSession>
  onDeleteAgentChatSession: (sessionId: string) => Promise<void>
  onAbortPrompt: () => Promise<void> | void
  isChatStreaming: boolean
  chatSettings?: ChatSettings
  onOpenAttachment?: (attachment: ChatAttachment) => void
  onToast?: (
    message: string,
    variant?: ToastVariant,
    actionLabel?: string,
    onAction?: () => void
  ) => void
  renderDetail?: (props: {
    agent: AgentProfile
    runs: AgentRunRecord[]
    initialTabOverride?: 'chat' | 'runs' | 'config' | null
    onClearTabOverride: () => void
  }) => React.ReactNode
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  customAgents,
  cliAgents,
  defaultCliId,
  projects,
  activeProject,
  skills = [],
  globalPermissions,
  onSyncAgentSkills,
  modelsCache,
  sessions,
  selectedAgentId,
  subView,
  runsByAgent,
  liveOutputs,
  onChangeSubView,
  onRefreshModels,
  onSaveAgent,
  onDeleteAgent,
  onToggleRoutine,
  onQuickChangeModel,
  onRunAgentNow,
  onStopAgentRun,
  onOpenRunAsChat,
  onSendAgentChatMessage,
  onCreateAgentChatSession,
  onDeleteAgentChatSession,
  onAbortPrompt,
  isChatStreaming,
  chatSettings,
  onOpenAttachment,
  onToast,
  renderDetail
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [filterMode, setFilterMode] = useState<AgentsFilterMode>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [createDraft, setCreateDraft] = useState<Partial<AgentProfile> | undefined>(undefined)
  const [initialTabOverride, setInitialTabOverride] = useState<
    'chat' | 'runs' | 'config' | null
  >(null)

  const selectedAgent = useMemo(
    () => customAgents.find((a) => a.id === selectedAgentId) || null,
    [customAgents, selectedAgentId]
  )

  useEffect(() => {
    if (subView !== 'list') return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (isEditableTarget(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [subView])

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return customAgents.filter((agent) => {
      if (filterMode === 'with_routine' && !agent.routine) return false
      if (filterMode === 'without_routine' && agent.routine !== null) return false
      if (!q) return true
      const desc = deriveAgentDescription(agent).toLowerCase()
      return (
        agent.name.toLowerCase().includes(q) ||
        desc.includes(q) ||
        agent.modelId.toLowerCase().includes(q) ||
        (agent.modelLabel && agent.modelLabel.toLowerCase().includes(q))
      )
    })
  }, [customAgents, filterMode, searchQuery])

  const handleStartCreate = (preset?: Partial<AgentProfile>): void => {
    setCreateDraft(preset)
    onChangeSubView('create', null)
  }

  const handleSaveNewAgent = async (
    draft: Partial<AgentProfile> & { id?: string }
  ): Promise<AgentProfile> => {
    const saved = await onSaveAgent(draft)
    setCreateDraft(undefined)
    setInitialTabOverride(null)
    onChangeSubView('detail', saved.id)
    onToast?.(`Agente "${saved.name}" salvo`, 'info')
    return saved
  }

  const handleSaveAndTestNewAgent = async (
    draft: Partial<AgentProfile> & { id?: string },
    promptOverride?: string,
    linkedSkillIds?: string[]
  ): Promise<void> => {
    const saved = await onSaveAgent(draft)
    if (linkedSkillIds && linkedSkillIds.length > 0 && onSyncAgentSkills) {
      await onSyncAgentSkills(saved.id, linkedSkillIds)
    }
    setCreateDraft(undefined)
    setInitialTabOverride('runs')
    onChangeSubView('detail', saved.id)
    const res = await onRunAgentNow(saved.id, promptOverride)
    if (!res.ok && res.error) {
      onToast?.(res.error, 'error')
    }
  }

  if (subView === 'create') {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        <AgentEditor
          mode="create"
          initialDraft={createDraft}
          cliAgents={cliAgents}
          defaultCliId={defaultCliId}
          projects={projects}
          skills={skills}
          globalPermissions={globalPermissions}
          onSyncAgentSkills={onSyncAgentSkills}
          modelsCache={modelsCache}
          onRefreshModels={(cid) => onRefreshModels(cid)}
          onSave={handleSaveNewAgent}
          onSaveAndTest={handleSaveAndTestNewAgent}
          onCancel={() => {
            setCreateDraft(undefined)
            onChangeSubView('list', null)
          }}
        />
      </main>
    )
  }

  if (subView === 'detail' && selectedAgent) {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        {renderDetail ? (
          renderDetail({
            agent: selectedAgent,
            runs: runsByAgent[selectedAgent.id] || [],
            initialTabOverride,
            onClearTabOverride: () => setInitialTabOverride(null)
          })
        ) : (
          <AgentDetail
            agent={selectedAgent}
            runs={runsByAgent[selectedAgent.id] || []}
            liveOutputs={liveOutputs}
            cliAgents={cliAgents}
            defaultCliId={defaultCliId}
            projects={projects}
            skills={skills}
            globalPermissions={globalPermissions}
            onSyncAgentSkills={onSyncAgentSkills}
            modelsCache={modelsCache}
            sessions={sessions}
            isChatStreaming={isChatStreaming}
            chatSettings={chatSettings}
            initialTabOverride={initialTabOverride}
            onClearTabOverride={() => setInitialTabOverride(null)}
            onRefreshModels={(cid) => onRefreshModels(cid)}
            onQuickChangeModel={onQuickChangeModel}
            onToggleRoutine={onToggleRoutine}
            onRunNow={onRunAgentNow}
            onStopRun={onStopAgentRun}
            onOpenRunAsChat={onOpenRunAsChat}
            onSaveAgent={onSaveAgent}
            onDeleteAgent={async (aid) => {
              await onDeleteAgent(aid)
              onChangeSubView('list', null)
            }}
            onSendChatMessage={onSendAgentChatMessage}
            onCreateChatSession={onCreateAgentChatSession}
            onDeleteChatSession={onDeleteAgentChatSession}
            onAbortChatPrompt={onAbortPrompt}
            onOpenAttachment={onOpenAttachment}
            onToast={onToast}
          />
        )}
      </main>
    )
  }

  if (customAgents.length === 0) {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        <AgentEmptyState
          defaultCliId={defaultCliId}
          activeProject={activeProject}
          projects={projects}
          onSelectTemplate={(preset) => handleStartCreate(preset)}
          onCreateBlank={() => handleStartCreate(undefined)}
        />
      </main>
    )
  }

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)] select-none">
      {/* Header (.bhead) */}
      <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0">
        <div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Agentes
          </h1>
          <div className="text-[12px] text-[var(--muted)] mt-[1px]">
            {customAgents.length} {customAgents.length === 1 ? 'agente' : 'agentes'}
          </div>
        </div>

        <span className="flex-1" />

        {/* Segmented Filter: Todos | Com rotina | Sem rotina */}
        <div
          role="tablist"
          aria-label="Filtrar agentes"
          className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]"
        >
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'with_routine', label: 'Com rotina' },
              { id: 'without_routine', label: 'Sem rotina' }
            ] as Array<{ id: AgentsFilterMode; label: string }>
          ).map((tab) => {
            const isOn = filterMode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isOn}
                onClick={() => setFilterMode(tab.id)}
                className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                  isOn
                    ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Search Field (.sfield) */}
        <div className="flex items-center gap-[7px] w-[200px] h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[var(--faint)] text-[12.5px] focus-within:border-[var(--accent)]">
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchQuery('')
                e.currentTarget.blur()
              }
            }}
            placeholder="Buscar agentes"
            aria-label="Buscar agentes"
            className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
          />
          <span className="ml-auto font-mono text-[10.5px] text-[var(--faint)]">/</span>
        </div>

        {/* + Novo agente */}
        <button
          type="button"
          onClick={() => handleStartCreate(undefined)}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
        >
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Novo agente</span>
        </button>
      </div>

      {/* Cards Grid (.agrid) */}
      <div className="flex-1 overflow-y-auto">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-[14px] pt-[20px] px-[28px] pb-[24px] content-start">
          {filteredAgents.map((agent) => {
            const runs = runsByAgent[agent.id] || []
            const latestRun = runs[0] || null
            const isRunning = runs.some((r) => r.status === 'running')

            return (
              <AgentCard
                key={agent.id}
                agent={agent}
                projects={projects}
                modelsCache={modelsCache}
                latestRun={latestRun}
                isRunning={isRunning}
                onOpen={(a) => {
                  setInitialTabOverride(null)
                  onChangeSubView('detail', a.id)
                }}
                onToggleRoutine={(aid, en) => void onToggleRoutine(aid, en)}
              />
            )
          })}

          {/* Ghost Card (.acard.ghost) */}
          <button
            type="button"
            onClick={() => handleStartCreate(undefined)}
            className="min-h-[214px] rounded-[12px] p-[16px] bg-transparent border border-dashed border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover)] flex flex-col items-center justify-center gap-[8px] text-[var(--faint)] transition-colors cursor-pointer"
          >
            <div className="w-[32px] h-[32px] rounded-[8px] border border-dashed border-[var(--fieldline)] grid place-items-center text-[var(--muted)]">
              <svg
                className="w-[16px] h-[16px] stroke-current fill-none stroke-[1.6]"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </div>
            <b className="font-medium text-[var(--muted)] text-[13px]">Novo agente</b>
          </button>
        </div>
      </div>
    </main>
  )
}
