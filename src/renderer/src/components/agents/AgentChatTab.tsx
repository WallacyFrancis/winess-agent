import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Square, Trash2 } from 'lucide-react'
import {
  AgentId,
  AgentProfile,
  ChatAttachment,
  ChatSession,
  ChatSettings,
  CliModelOption,
  CliModelsCacheMap,
  Project
} from '../../types'
import { resolveModelOption } from '../../constants/models'
import { MessageItem } from '../MessageItem'
import {
  AttachmentComposerBar,
  PendingAttachment,
  extractDroppedAttachments,
  extractPastedImageAttachments,
  hasClipboardImage,
  pickPendingAttachments
} from '../shared/AttachmentComposerBar'
import { InlineSelect } from '../shared/InlineSelect'
import { AgentModelPopover } from './AgentModelPopover'
import { deriveAgentDescription } from './agentUtils'

interface AgentChatTabProps {
  agent: AgentProfile
  sessions: ChatSession[]
  projects: Project[]
  modelsCache: CliModelsCacheMap
  activeChatSessionId: string | null
  isStreaming: boolean
  chatSettings?: ChatSettings
  onSelectChatSession: (sessionId: string) => void
  onCreateChatSession: () => Promise<ChatSession>
  onDeleteChatSession: (sessionId: string) => Promise<void>
  onSendPrompt: (
    sessionId: string,
    prompt: string,
    attachments?: PendingAttachment[]
  ) => Promise<void>
  onAbortPrompt: () => Promise<void> | void
  onQuickChangeModel: (model: CliModelOption) => Promise<void>
  onRefreshModels: (cliId: AgentId) => Promise<void> | void
  onErrorToast?: (msg: string) => void
  onOpenAttachment?: (attachment: ChatAttachment) => void
}

export const AgentChatTab: React.FC<AgentChatTabProps> = ({
  agent,
  sessions,
  projects,
  modelsCache,
  activeChatSessionId,
  isStreaming,
  chatSettings,
  onSelectChatSession,
  onCreateChatSession,
  onDeleteChatSession,
  onSendPrompt,
  onAbortPrompt,
  onQuickChangeModel,
  onRefreshModels,
  onErrorToast,
  onOpenAttachment
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const modelBtnRef = useRef<HTMLButtonElement>(null)
  const dragDepthRef = useRef(0)
  const [input, setInput] = useState('')
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false)
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [isDragOver, setIsDragOver] = useState(false)

  const agentSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.agentProfileId === agent.id && !s.kanbanCardId)
        .sort(
          (a, b) =>
            new Date(b.updatedAt || b.createdAt).getTime() -
            new Date(a.updatedAt || a.createdAt).getTime()
        ),
    [sessions, agent.id]
  )

  const currentSession = useMemo(() => {
    if (activeChatSessionId) {
      const match = agentSessions.find((s) => s.id === activeChatSessionId)
      if (match) return match
    }
    return agentSessions[0] || null
  }, [agentSessions, activeChatSessionId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: document.documentElement.dataset.reduceMotion === 'true' ? 'auto' : 'smooth'
    })
  }, [currentSession?.messages])

  const modelOption = resolveModelOption(
    modelsCache,
    agent.cliId,
    agent.modelId,
    agent.modelLabel
  )
  const scopeProject = agent.scopeProjectId
    ? projects.find((p) => p.id === agent.scopeProjectId)
    : null

  const appendAttachments = (items: PendingAttachment[]): void => {
    if (items.length === 0) return
    setPendingAttachments((prev) => [...prev, ...items])
  }

  const handleRemoveAttachment = (id: string): void => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id))
  }

  const handlePickAttachments = async (): Promise<void> => {
    if (isStreaming) return
    const picked = await pickPendingAttachments(onErrorToast)
    appendAttachments(picked)
  }

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>): void => {
    if (isStreaming) return
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current += 1
    setIsDragOver(true)
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    if (isStreaming) return
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>): void => {
    if (!isDragOver) return
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragOver(false)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDragOver(false)
    if (isStreaming) return
    const dropped = await extractDroppedAttachments(e.dataTransfer, onErrorToast)
    appendAttachments(dropped)
  }

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>): Promise<void> => {
    if (isStreaming) return
    if (!hasClipboardImage(e.clipboardData)) return
    e.preventDefault()
    const pasted = await extractPastedImageAttachments(e.clipboardData, onErrorToast)
    appendAttachments(pasted)
  }

  const canSend = !isStreaming && (input.trim().length > 0 || pendingAttachments.length > 0)

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (isStreaming) return
    const trimmed = input.trim()
    if (!trimmed && pendingAttachments.length === 0) return
    const attachmentsToSend = pendingAttachments.length > 0 ? pendingAttachments : undefined
    setInput('')
    setPendingAttachments([])

    let targetSession = currentSession
    if (!targetSession) {
      targetSession = await onCreateChatSession()
    }
    await onSendPrompt(targetSession.id, trimmed, attachmentsToSend)
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Compact Session Switcher Bar */}
      <div className="flex items-center gap-[8px] px-[28px] py-[8px] border-b border-[var(--line)] bg-[var(--bg)] shrink-0 text-[12px]">
        <span className="text-[var(--faint)]">Conversa:</span>
        {agentSessions.length > 0 ? (
          <InlineSelect
            ariaLabel="Selecionar conversa do agente"
            value={currentSession?.id || ''}
            onChange={(val) => onSelectChatSession(val)}
            className="max-w-[280px] text-[12px]"
            options={agentSessions.map((s) => ({
              value: s.id,
              label: s.title
            }))}
          />
        ) : (
          <span className="text-[var(--muted)]">Nova conversa com {agent.name}</span>
        )}

        <button
          type="button"
          onClick={() => void onCreateChatSession()}
          className="inline-flex items-center gap-1 h-[26px] px-2.5 rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] text-[11.5px] transition-colors cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          <span>Nova conversa</span>
        </button>

        {currentSession && (
          <button
            type="button"
            title="Excluir esta conversa"
            aria-label="Excluir conversa do agente"
            onClick={() => void onDeleteChatSession(currentSession.id)}
            className="ml-auto w-[26px] h-[26px] rounded-[6px] grid place-items-center text-[var(--faint)] hover:text-[var(--red-text)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-[28px] pt-[24px] pb-[10px]">
        {!currentSession || currentSession.messages.length === 0 ? (
          <div className="max-w-[640px] mx-auto my-8 rounded-[12px] bg-[var(--raise)] border border-[var(--line)] p-6 text-center flex flex-col items-center gap-2.5 select-none">
            <div className="w-[48px] h-[48px] rounded-[12px] bg-[var(--sel)] grid place-items-center text-[26px] emo">
              {agent.emoji || '🤖'}
            </div>
            <h3 className="text-[15px] font-semibold text-[var(--text)]">{agent.name}</h3>
            <p className="text-[12.5px] text-[var(--muted)] max-w-[460px] leading-[1.5]">
              {deriveAgentDescription(agent)}
            </p>
            <div className="flex items-center gap-2 flex-wrap justify-center mt-1 text-[11.5px] text-[var(--faint)]">
              <span className="px-2 py-0.5 rounded-full bg-[var(--hover)] border border-[var(--line)] font-mono">
                ◇ {modelOption.label}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--hover)] border border-[var(--line)]">
                {scopeProject ? `📁 ${scopeProject.name}` : 'Nenhum · pasta home'}
              </span>
              {agent.knowledge.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--hover)] border border-[var(--line)]">
                  {agent.knowledge.length}{' '}
                  {agent.knowledge.length === 1 ? 'referência anexada' : 'referências anexadas'}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="max-w-[700px] w-full mx-auto flex flex-col gap-[24px]">
            {currentSession.messages.map((msg) => (
              <MessageItem
                key={msg.id}
                message={msg}
                onOpenAttachment={onOpenAttachment}
                showMessageTimestamps={chatSettings?.showMessageTimestamps ?? true}
                wrapCodeBlocks={chatSettings?.wrapCodeBlocks ?? true}
                showProviderInResponses={chatSettings?.showProviderInResponses ?? true}
              />
            ))}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Specialist Composer */}
      <form onSubmit={(e) => void handleSubmit(e)} className="px-[28px] pt-[8px] pb-[18px] shrink-0">
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={`composer-field max-w-[700px] mx-auto bg-[var(--field)] border rounded-[16px] pt-[12px] pr-[12px] pb-[10px] pl-[16px] flex flex-col transition-colors ${
            isDragOver && !isStreaming
              ? 'border-[var(--accent)] ring-1 ring-[var(--accent-soft)]'
              : 'border-[var(--fieldline)]'
          }`}
        >
          <AttachmentComposerBar
            attachments={pendingAttachments}
            onRemove={handleRemoveAttachment}
            disabled={isStreaming}
          />

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              const sendKey = chatSettings?.sendKey ?? 'enter'
              const shouldSend =
                sendKey === 'ctrl-enter'
                  ? e.key === 'Enter' && (e.ctrlKey || e.metaKey)
                  : e.key === 'Enter' && !e.shiftKey
              if (shouldSend) {
                e.preventDefault()
                void handleSubmit(e)
              }
            }}
            onPaste={(e) => void handlePaste(e)}
            placeholder={`Converse com ${agent.name}…`}
            aria-label={`Mensagem para ${agent.name}`}
            disabled={isStreaming}
            className="w-full min-h-[38px] max-h-[150px] bg-transparent text-[13.5px] text-[var(--text)] placeholder-[var(--faint)] resize-none focus:outline-none leading-[1.5] disabled:opacity-50"
          />

          <div className="flex items-center gap-[6px] mt-1">
            {/* Attach Button */}
            <button
              type="button"
              onClick={() => void handlePickAttachments()}
              disabled={isStreaming}
              title="Anexar arquivo"
              aria-label="Anexar arquivo"
              className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <svg
                className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 11l-8 8a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7" />
              </svg>
            </button>

            <button
              ref={modelBtnRef}
              type="button"
              onClick={() => setModelPopoverOpen((prev) => !prev)}
              className="inline-flex items-center gap-[6px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] px-[9px] py-[4px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] transition-colors cursor-pointer select-none"
            >
              <span className="text-[10px] text-[var(--faint)]">◇</span>
              <span className="truncate max-w-[220px]">{modelOption.label}</span>
              <svg
                className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 10l4 4 4-4" />
              </svg>
            </button>

            <span className="text-[11.5px] text-[var(--faint)] px-2">
              {agent.mode === 'manual' ? 'Modo Manual' : 'Modo Auto'}
            </span>

            {isStreaming ? (
              <button
                type="button"
                onClick={() => void onAbortPrompt()}
                title="Parar execução"
                aria-label="Parar execução"
                className="ml-auto w-[30px] h-[30px] rounded-full bg-rose-500 hover:bg-rose-400 text-white grid place-items-center transition-colors shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                title="Enviar mensagem"
                aria-label="Enviar mensagem"
                className="ml-auto w-[30px] h-[30px] rounded-full bg-[var(--text)] text-[var(--bg)] grid place-items-center transition-opacity disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
              >
                <svg
                  className="w-[15px] h-[15px] stroke-current fill-none stroke-[2]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </form>

      {modelPopoverOpen && (
        <AgentModelPopover
          cliId={agent.cliId}
          currentModelId={agent.modelId}
          modelsCache={modelsCache}
          anchorRect={modelBtnRef.current?.getBoundingClientRect() || null}
          onSelectModel={(m) => void onQuickChangeModel(m)}
          onRefreshModels={onRefreshModels}
          onClose={() => setModelPopoverOpen(false)}
        />
      )}
    </div>
  )
}
