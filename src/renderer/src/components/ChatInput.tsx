import React, { useEffect, useRef, useState } from 'react'
import { Square } from 'lucide-react'
import { AgentId, AgentInfo, ChatSendKey, CliModelsCacheMap, RoutingMode } from '../types'
import { resolveModelOption } from '../constants/models'
import { ModelSelectorModal } from './ModelSelectorModal'
import {
  AttachmentComposerBar,
  PendingAttachment,
  extractDroppedAttachments,
  extractPastedImageAttachments,
  hasClipboardImage,
  pickPendingAttachments
} from './shared/AttachmentComposerBar'
import { DEFAULT_AGENT_PRIORITY, sortAgentsByPriority } from '../../../shared/agents'

interface ChatInputProps {
  agents: AgentInfo[]
  routingMode: RoutingMode
  selectedAgentId: AgentId
  selectedModels?: Partial<Record<AgentId, string>>
  hiddenModels?: Partial<Record<AgentId, string[]>>
  modelsCache?: CliModelsCacheMap
  onRefreshModels?: (agentId?: AgentId) => Promise<void> | void
  agentPriority?: readonly AgentId[]
  sendKey?: ChatSendKey
  projectName?: string
  isRunning: boolean
  isCentered?: boolean
  disabled?: boolean
  disabledPlaceholder?: string
  disabledTooltip?: string
  warningBanner?: React.ReactNode
  initialAttachments?: PendingAttachment[]
  onConsumedInitialAttachments?: () => void
  onErrorToast?: (msg: string) => void
  onToggleMode: (mode: RoutingMode) => void
  onSelectAgent: (agentId: AgentId, modelId?: string) => void
  onSendPrompt: (prompt: string, attachments?: PendingAttachment[]) => void
  onAbortPrompt: () => void
}

export const ChatInput: React.FC<ChatInputProps> = ({
  agents,
  routingMode,
  selectedAgentId,
  selectedModels,
  hiddenModels,
  modelsCache,
  onRefreshModels,
  agentPriority = DEFAULT_AGENT_PRIORITY,
  sendKey = 'enter',
  projectName,
  isRunning,
  disabled = false,
  disabledPlaceholder,
  disabledTooltip,
  warningBanner,
  initialAttachments,
  onConsumedInitialAttachments,
  onErrorToast,
  onToggleMode,
  onSelectAgent,
  onSendPrompt,
  onAbortPrompt
}) => {
  const [input, setInput] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [isDragOver, setIsDragOver] = useState(false)
  const dragDepthRef = useRef(0)

  useEffect(() => {
    if (!initialAttachments || initialAttachments.length === 0) return
    setPendingAttachments((prev) => {
      const existingIds = new Set(prev.map((a) => a.id))
      const existingLibIds = new Set(
        prev.map((a) => a.existingLibraryItemId).filter((v): v is string => Boolean(v))
      )
      const next = [...prev]
      for (const item of initialAttachments) {
        if (existingIds.has(item.id)) continue
        if (item.existingLibraryItemId && existingLibIds.has(item.existingLibraryItemId)) continue
        next.push(item)
      }
      return next
    })
    onConsumedInitialAttachments?.()
  }, [initialAttachments, onConsumedInitialAttachments])

  const enabledAgents = sortAgentsByPriority(
    agents.filter((a) => a.available && a.enabled),
    agentPriority
  )

  const readyQueue = enabledAgents.filter((a) => a.quotaStatus !== 'exhausted')
  const autoActiveAgent =
    enabledAgents.find((a) => a.quotaStatus === 'running') ||
    readyQueue.find((a) => a.id === selectedAgentId) ||
    readyQueue[0] ||
    enabledAgents[0]

  const manualActiveAgent =
    enabledAgents.find((a) => a.id === selectedAgentId) || enabledAgents[0]

  const isAuto = routingMode === 'AUTO'
  const displayAgent = isAuto ? autoActiveAgent : manualActiveAgent
  const activeModelOption = displayAgent
    ? resolveModelOption(modelsCache, displayAgent.id, selectedModels?.[displayAgent.id])
    : null

  const appendAttachments = (items: PendingAttachment[]): void => {
    if (items.length === 0) return
    setPendingAttachments((prev) => [...prev, ...items])
  }

  const handleRemoveAttachment = (id: string): void => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id))
  }

  const handlePickAttachments = async (): Promise<void> => {
    if (disabled || isRunning) return
    const picked = await pickPendingAttachments(onErrorToast)
    appendAttachments(picked)
  }

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>): void => {
    if (disabled || isRunning) return
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current += 1
    setIsDragOver(true)
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    if (disabled || isRunning) return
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
    if (disabled || isRunning) return
    const dropped = await extractDroppedAttachments(e.dataTransfer, onErrorToast)
    appendAttachments(dropped)
  }

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>): Promise<void> => {
    if (disabled || isRunning) return
    if (!hasClipboardImage(e.clipboardData)) return
    e.preventDefault()
    const pasted = await extractPastedImageAttachments(e.clipboardData, onErrorToast)
    appendAttachments(pasted)
  }

  const canSend = !disabled && !isRunning && (input.trim().length > 0 || pendingAttachments.length > 0)

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (disabled || isRunning) return
    const trimmed = input.trim()
    if (!trimmed && pendingAttachments.length === 0) return
    const attachmentsToSend = pendingAttachments.length > 0 ? pendingAttachments : undefined
    onSendPrompt(trimmed, attachmentsToSend)
    setInput('')
    setPendingAttachments([])
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.nativeEvent.isComposing) return
    const shouldSend =
      sendKey === 'ctrl-enter'
        ? e.key === 'Enter' && (e.ctrlKey || e.metaKey)
        : e.key === 'Enter' && !e.shiftKey
    if (shouldSend) {
      e.preventDefault()
      if (!disabled) {
        handleSubmit(e)
      }
    }
  }

  const placeholderText = disabled
    ? disabledPlaceholder || 'Localize a pasta para continuar'
    : projectName
      ? `Peça algo em ${projectName}…`
      : 'Pergunte qualquer coisa…'

  return (
    <>
      <form onSubmit={handleSubmit} className="px-[40px] pt-[8px] pb-[22px] shrink-0">
        {warningBanner && (
          <div className="max-w-[700px] mx-auto mb-2.5">{warningBanner}</div>
        )}

        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={`composer-field max-w-[700px] mx-auto bg-[var(--field)] border rounded-[16px] pt-[12px] pr-[12px] pb-[10px] pl-[16px] flex flex-col transition-colors ${
            isDragOver && !disabled && !isRunning
              ? 'border-[var(--accent)] ring-1 ring-[var(--accent-soft)]'
              : 'border-[var(--fieldline)]'
          }`}
        >
          <AttachmentComposerBar
            attachments={pendingAttachments}
            onRemove={handleRemoveAttachment}
            disabled={isRunning || disabled}
          />

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => void handlePaste(e)}
            placeholder={placeholderText}
            disabled={isRunning || disabled}
            className={`w-full min-h-[40px] max-h-[160px] bg-transparent text-[14px] text-[var(--text)] placeholder-[var(--faint)] resize-none focus:outline-none leading-[1.5] ${
              disabled ? 'opacity-60 cursor-not-allowed' : 'disabled:opacity-50'
            }`}
          />

          <div className="flex items-center gap-[6px] mt-1">
            {/* Attach Button */}
            <button
              type="button"
              onClick={() => void handlePickAttachments()}
              disabled={isRunning || disabled}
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

            {/* Auto / Manual Chip */}
            <button
              type="button"
              onClick={() => onToggleMode(isAuto ? 'MANUAL' : 'AUTO')}
              title={isAuto ? 'Modo automático (clique para Manual)' : 'Modo manual (clique para Auto)'}
              aria-label="Modo de roteamento"
              className="flex items-center gap-[6px] text-[12px] text-[var(--muted)] px-[9px] py-[4px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer select-none"
            >
              <b className="font-medium text-[var(--text)]">{isAuto ? 'Auto' : 'Manual'}</b>
              <svg
                className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 10l4 4 4-4" />
              </svg>
            </button>

            {/* Model Selector Chip */}
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              aria-label="Escolher provedor e modelo ativo"
              className="flex items-center gap-[6px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] px-[9px] py-[4px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer select-none min-w-0"
            >
              <svg
                className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
                <path d="M10 2v4M14 2v4M10 18v4M14 18v4M2 10h4M2 14h4M18 10h4M18 14h4" />
              </svg>
              <span className="truncate max-w-[240px]">
                {displayAgent
                  ? `${displayAgent.command || displayAgent.id} · ${
                      activeModelOption?.label || 'Padrão da CLI'
                    }`
                  : 'Nenhum provedor ativo'}
              </span>
              <svg
                className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 10l4 4 4-4" />
              </svg>
            </button>

            {/* Send / Stop Round Button */}
            {isRunning ? (
              <button
                type="button"
                onClick={onAbortPrompt}
                title="Parar execução"
                aria-label="Parar execução"
                className="ml-auto w-[30px] h-[30px] rounded-full bg-rose-500 hover:bg-rose-400 text-white grid place-items-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                title={
                  disabled
                    ? disabledTooltip ||
                      'A pasta deste projeto não foi encontrada. Localize a pasta para continuar.'
                    : 'Enviar mensagem'
                }
                aria-label="Enviar mensagem"
                className="ml-auto w-[30px] h-[30px] rounded-full bg-[var(--text)] text-[var(--bg)] grid place-items-center transition-opacity disabled:opacity-40 disabled:cursor-not-allowed shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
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

        <div className="max-w-[700px] mx-auto mt-[8px] text-[11px] text-[var(--faint)] text-center select-none">
          {sendKey === 'ctrl-enter'
            ? 'Ctrl+Enter envia · Enter quebra linha'
            : 'Enter envia · Shift+Enter quebra linha'}
        </div>
      </form>

      <ModelSelectorModal
        isOpen={isModalOpen}
        enabledAgents={enabledAgents}
        currentAgentId={displayAgent?.id || selectedAgentId}
        selectedModels={selectedModels}
        hiddenModels={hiddenModels}
        modelsCache={modelsCache}
        onRefreshModels={onRefreshModels}
        onClose={() => setIsModalOpen(false)}
        onConfirm={(agentId, modelId) => onSelectAgent(agentId, modelId)}
      />
    </>
  )
}
