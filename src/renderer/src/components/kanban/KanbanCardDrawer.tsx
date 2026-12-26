import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Copy, Link2, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { MoreButton } from './MoreButton'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  ChatSession,
  CliModelsCacheMap,
  KanbanBoard,
  KanbanCard,
  KanbanPriority,
  Project,
  WinessConfig
} from '../../types'
import { getDynamicModelsForProvider, resolveModelOption } from '../../constants/models'
import {
  findCardColumn,
  formatDueLabel,
  formatDueRemaining,
  formatRelativeAgo,
  formatRunningDuration,
  moveCardToColumnEnd,
  PRIORITY_OPTIONS
} from './kanbanUtils'
import { EmojiPicker } from './EmojiPicker'
import { DueDatePicker } from './DueDatePicker'
import { ReminderBell } from './ReminderBell'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { isActiveAgentId, resolveFallbackAgentId } from '../../../../shared/agents'
import { KanbanCardChangesSection } from './KanbanCardChangesSection'

interface KanbanCardDrawerProps {
  card: KanbanCard
  board: KanbanBoard
  project: Project
  config: WinessConfig | null
  agents: AgentInfo[]
  customAgents?: AgentProfile[]
  modelsCache?: CliModelsCacheMap
  onRefreshModels?: (agentId?: AgentId) => Promise<void> | void
  sessions: ChatSession[]
  now: number
  onUpdateCard: (updater: (prev: KanbanCard) => KanbanCard, immediate?: boolean) => void
  onUpdateBoard: (updater: (prev: KanbanBoard) => KanbanBoard, immediate?: boolean) => void
  onDuplicateCard: (card: KanbanCard) => void
  onCopyLink: (card: KanbanCard) => void
  onMoveCard: (card: KanbanCard, columnId: string) => void
  onDeleteCard: (card: KanbanCard) => void
  onOpenChat: (card: KanbanCard) => void
  onRunAgent: (card: KanbanCard) => void
  onStopAgent: (card: KanbanCard) => void
  onSendAdjustment: (card: KanbanCard, text: string) => void
  onApproveAndComplete: (card: KanbanCard) => void
  onSelectAgentModel?: (agentId: AgentId, modelId: string) => void
  onClose: () => void
}

function renderSimpleMarkdown(text: string): React.ReactNode {
  if (!text.trim()) {
    return (
      <span className="text-[var(--faint)] italic">
        Clique para adicionar uma descrição em Markdown…
      </span>
    )
  }

  const lines = text.split('\n')
  const elements: React.ReactNode[] = []
  let listBuffer: string[] = []

  const formatInline = (line: string): React.ReactNode[] => {
    const tokens = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
    return tokens.map((tok, i) => {
      if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
        return (
          <code
            key={i}
            className="font-mono text-[11.5px] bg-[var(--raise)] px-[5px] py-[1px] rounded-[4px] text-[var(--text)]"
          >
            {tok.slice(1, -1)}
          </code>
        )
      }
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
        return (
          <b key={i} className="text-[var(--text)] font-medium">
            {tok.slice(2, -2)}
          </b>
        )
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>
    })
  }

  const flushList = (keyPrefix: string): void => {
    if (listBuffer.length === 0) return
    elements.push(
      <ul key={`ul-${keyPrefix}`} className="list-disc ml-[16px] mt-[4px] space-y-0.5">
        {listBuffer.map((item, idx) => (
          <li key={idx}>{formatInline(item)}</li>
        ))}
      </ul>
    )
    listBuffer = []
  }

  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      listBuffer.push(trimmed.slice(2))
    } else {
      flushList(String(idx))
      if (trimmed) {
        elements.push(
          <p key={`p-${idx}`} className={elements.length > 0 ? 'mt-1.5' : ''}>
            {formatInline(line)}
          </p>
        )
      }
    }
  })
  flushList('end')

  return <>{elements}</>
}

export const KanbanCardDrawer: React.FC<KanbanCardDrawerProps> = ({
  card,
  board,
  project,
  config,
  agents,
  customAgents = [],
  modelsCache,
  onRefreshModels,
  sessions,
  now,
  onUpdateCard,
  onUpdateBoard,
  onDuplicateCard,
  onCopyLink,
  onMoveCard,
  onDeleteCard,
  onOpenChat,
  onRunAgent,
  onStopAgent,
  onSendAdjustment,
  onApproveAndComplete,
  onSelectAgentModel,
  onClose
}) => {
  const drawerRef = useRef<HTMLElement>(null)
  const emojiBtnRef = useRef<HTMLButtonElement>(null)
  const dueBtnRef = useRef<HTMLButtonElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const descTextareaRef = useRef<HTMLTextAreaElement>(null)
  const labelInputRef = useRef<HTMLInputElement>(null)
  const checklistInputRef = useRef<HTMLInputElement>(null)
  const adjustmentInputRef = useRef<HTMLInputElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState(card.title)
  const [isEditingDesc, setIsEditingDesc] = useState(false)
  const [descDraft, setDescDraft] = useState(card.description)

  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [duePickerOpen, setDuePickerOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [moveSubmenuOpen, setMoveSubmenuOpen] = useState(false)

  const [isAddingLabel, setIsAddingLabel] = useState(false)
  const [newLabelValue, setNewLabelValue] = useState('')
  const [newChecklistText, setNewChecklistText] = useState('')

  const [showAdjustmentBox, setShowAdjustmentBox] = useState(false)
  const [adjustmentText, setAdjustmentText] = useState('')
  const [isRefreshingModels, setIsRefreshingModels] = useState(false)

  useEffect(() => {
    setTitleDraft(card.title)
  }, [card.id, card.title])

  useEffect(() => {
    setDescDraft(card.description)
  }, [card.id, card.description])

  useEffect(() => {
    if (isEditingTitle) {
      setTimeout(() => {
        titleInputRef.current?.focus()
        titleInputRef.current?.select()
      }, 0)
    }
  }, [isEditingTitle])

  useEffect(() => {
    if (isEditingDesc) {
      setTimeout(() => {
        descTextareaRef.current?.focus()
      }, 0)
    }
  }, [isEditingDesc])

  useEffect(() => {
    if (isAddingLabel) {
      setTimeout(() => {
        labelInputRef.current?.focus()
      }, 0)
    }
  }, [isAddingLabel])

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent): void => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [])

  // Escape & Focus trap inside drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (emojiPickerOpen || duePickerOpen) return
      if (e.key === 'Escape') {
        if (moreMenuOpen) {
          e.preventDefault()
          setMoreMenuOpen(false)
          return
        }
        if (isEditingTitle) {
          e.preventDefault()
          setIsEditingTitle(false)
          setTitleDraft(card.title)
          return
        }
        if (isEditingDesc) {
          e.preventDefault()
          setIsEditingDesc(false)
          return
        }
        if (isAddingLabel) {
          e.preventDefault()
          setIsAddingLabel(false)
          setNewLabelValue('')
          return
        }
        e.preventDefault()
        onClose()
      } else if (e.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    emojiPickerOpen,
    duePickerOpen,
    moreMenuOpen,
    isEditingTitle,
    isEditingDesc,
    isAddingLabel,
    card.title,
    onClose
  ])

  const currentColumn = findCardColumn(board, card.id) || board.columns[0]
  const selectedCustomProfile = card.customAgentId
    ? customAgents.find((a) => a.id === card.customAgentId) || null
    : null
  const effectiveAgentId: AgentId =
    selectedCustomProfile?.cliId || card.agentId || resolveFallbackAgentId(config, agents)
  const enabledAgentsList = useMemoAgents(agents, config?.enabledAgents)
  const providerModels = getDynamicModelsForProvider(modelsCache, effectiveAgentId)
  const selectedModelId = selectedCustomProfile
    ? selectedCustomProfile.modelId || 'default'
    : config?.selectedModels?.[effectiveAgentId] || 'default'
  const activeModelOption = resolveModelOption(
    modelsCache,
    effectiveAgentId,
    selectedModelId,
    selectedCustomProfile?.modelLabel
  )
  const showScopeOverrideWarning = Boolean(
    selectedCustomProfile && selectedCustomProfile.scopeProjectId !== project.id
  )

  const linkedSession = useMemoLinkedSession(sessions, card)
  const lastAssistantMessages = linkedSession
    ? linkedSession.messages.filter((m) => m.role === 'assistant').slice(-2)
    : []

  const doneCount = card.checklist.filter((i) => i.done).length
  const totalCount = card.checklist.length
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0

  const commitTitle = (): void => {
    const trimmed = titleDraft.trim()
    setIsEditingTitle(false)
    if (trimmed && trimmed !== card.title) {
      onUpdateCard((prev) => ({ ...prev, title: trimmed }), true)
    } else {
      setTitleDraft(card.title)
    }
  }

  const commitDesc = (): void => {
    setIsEditingDesc(false)
    if (descDraft !== card.description) {
      onUpdateCard((prev) => ({ ...prev, description: descDraft }), true)
    }
  }

  const handleAddLabel = (): void => {
    const trimmed = newLabelValue.trim().toLowerCase()
    if (!trimmed) {
      setIsAddingLabel(false)
      setNewLabelValue('')
      return
    }
    if (!card.labels.includes(trimmed)) {
      onUpdateCard((prev) => ({ ...prev, labels: [...prev.labels, trimmed] }), true)
    }
    setNewLabelValue('')
    setIsAddingLabel(false)
  }

  const handleRemoveLabel = (label: string): void => {
    onUpdateCard(
      (prev) => ({
        ...prev,
        labels: prev.labels.filter((l) => l !== label)
      }),
      true
    )
  }

  const handleAddChecklistItem = (): void => {
    const trimmed = newChecklistText.trim()
    if (!trimmed) return
    const item = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: trimmed,
      done: false
    }
    onUpdateCard(
      (prev) => ({
        ...prev,
        checklist: [...prev.checklist, item]
      }),
      true
    )
    setNewChecklistText('')
    checklistInputRef.current?.focus()
  }

  const handleToggleChecklistItem = (itemId: string): void => {
    onUpdateCard(
      (prev) => ({
        ...prev,
        checklist: prev.checklist.map((i) =>
          i.id === itemId ? { ...i, done: !i.done } : i
        )
      }),
      true
    )
  }

  const handleDeleteChecklistItem = (itemId: string): void => {
    onUpdateCard(
      (prev) => ({
        ...prev,
        checklist: prev.checklist.filter((i) => i.id !== itemId)
      }),
      true
    )
  }

  const handleSubmitAdjustment = (): void => {
    const trimmed = adjustmentText.trim()
    if (!trimmed) return
    setAdjustmentText('')
    setShowAdjustmentBox(false)
    onSendAdjustment(card, trimmed)
  }

  const hasExecutionOrSession =
    card.agentStatus !== 'idle' || Boolean(card.linkedSessionId)

  return (
    <>
      {/* Scrim */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 z-30 bg-[rgba(5,5,7,.45)]"
      />

      {/* Drawer */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Detalhes da tarefa ${card.title}`}
        className="absolute top-0 right-0 bottom-0 z-40 w-[440px] max-w-full bg-[var(--panel)] border-l border-[var(--line)] shadow-winess-drawer flex flex-col min-h-0 text-[var(--text)]"
      >
        {/* Drawer Header */}
        <div className="flex items-center gap-[8px] h-[44px] pl-[20px] pr-[12px] border-b border-[var(--line)] text-[12px] text-[var(--faint)] shrink-0">
          <span className="font-mono text-[11.5px]">
            {project.name} · #{card.number}
          </span>
          <span className="flex-1" />

          {/* Open Linked Chat (↗) */}
          <button
            type="button"
            onClick={() => onOpenChat(card)}
            title="Abrir chat ligado"
            aria-label="Abrir chat ligado"
            className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <svg
              className="w-[14px] h-[14px] stroke-current fill-none stroke-[1.75]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 17L17 7M9 7h8v8" />
            </svg>
          </button>

          {/* More menu (⋯) */}
          <div ref={moreMenuRef} className="relative">
            <MoreButton
              active={moreMenuOpen}
              onClick={() => {
                setMoreMenuOpen((prev) => !prev)
                setMoveSubmenuOpen(false)
              }}
              aria-label="Mais opções"
              title="Mais opções"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              className="cursor-pointer"
            />

            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 z-50 w-[188px] p-[5px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false)
                    onDuplicateCard(card)
                  }}
                  className="w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                >
                  <Copy className="w-[14px] h-[14px] text-[var(--muted)]" strokeWidth={1.6} />
                  <span>Duplicar</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false)
                    onCopyLink(card)
                  }}
                  className="w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                >
                  <Link2 className="w-[14px] h-[14px] text-[var(--muted)]" strokeWidth={1.6} />
                  <span>Copiar link</span>
                </button>
                <div className="relative">
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={moveSubmenuOpen}
                    onClick={() => setMoveSubmenuOpen((prev) => !prev)}
                    className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer ${
                      moveSubmenuOpen ? 'bg-[var(--sel)]' : ''
                    }`}
                  >
                    <ArrowRight className="w-[14px] h-[14px] text-[var(--muted)]" strokeWidth={1.6} />
                    <span>Mover para…</span>
                    <ChevronRight className="w-[13px] h-[13px] ml-auto text-[var(--faint)]" />
                  </button>
                  {moveSubmenuOpen && (
                    <div
                      role="menu"
                      aria-label="Mover para"
                      className="absolute right-full top-0 mr-1 z-50 w-[176px] max-h-[260px] overflow-y-auto p-[5px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl"
                    >
                      {board.columns.map((col) => {
                        const isCurrent = col.cardIds.includes(card.id)
                        return (
                          <button
                            key={col.id}
                            type="button"
                            role="menuitem"
                            disabled={isCurrent}
                            onClick={() => {
                              setMoreMenuOpen(false)
                              setMoveSubmenuOpen(false)
                              onMoveCard(card, col.id)
                            }}
                            className={`w-full flex items-center gap-[8px] h-[30px] px-[9px] rounded-[6px] text-[13px] ${
                              isCurrent
                                ? 'text-[var(--faint)] cursor-default'
                                : 'text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer'
                            }`}
                          >
                            {col.emoji && <span className="emo text-[12px]">{col.emoji}</span>}
                            <span className="truncate">{col.title}</span>
                            {isCurrent && <Check className="w-[13px] h-[13px] ml-auto" />}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
                <div className="my-[4px] h-px bg-[var(--line)]" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false)
                    onDeleteCard(card)
                  }}
                  className="w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--red-text)] hover:bg-[var(--sel)] cursor-pointer"
                >
                  <Trash2 className="w-[14px] h-[14px] text-[var(--red-text)]" strokeWidth={1.6} />
                  <span>Excluir tarefa</span>
                </button>
              </div>
            )}
          </div>

          {/* Close (X) */}
          <button
            type="button"
            onClick={onClose}
            title="Fechar (Esc)"
            aria-label="Fechar gaveta"
            className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <X className="w-[14px] h-[14px]" strokeWidth={1.75} />
          </button>
        </div>

        {/* Drawer Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-[20px] pt-[14px] pb-[12px]">
          {/* Emoji + Editable Title */}
          <div className="flex items-center gap-[10px] mt-[2px]">
            <button
              ref={emojiBtnRef}
              type="button"
              onClick={() => setEmojiPickerOpen((prev) => !prev)}
              title="Alterar emoji"
              aria-label="Alterar emoji da tarefa"
              className={`w-[40px] h-[40px] rounded-[8px] grid place-items-center text-[26px] shrink-0 transition-colors cursor-pointer ${
                emojiPickerOpen
                  ? 'bg-[var(--sel)] shadow-[0_0_0_1px_var(--line)]'
                  : 'hover:bg-[var(--hover)]'
              }`}
            >
              <i className="emo">{card.emoji || '📄'}</i>
            </button>

            {isEditingTitle ? (
              <input
                ref={titleInputRef}
                type="text"
                value={titleDraft}
                aria-label="Título da tarefa"
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitTitle()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setIsEditingTitle(false)
                    setTitleDraft(card.title)
                  }
                }}
                className="flex-1 h-[36px] px-[8px] rounded-[7px] bg-[var(--field)] border border-[var(--accent-focus)] text-[17px] font-semibold tracking-[-0.015em] text-[var(--text)] focus:outline-none min-w-0"
              />
            ) : (
              <div
                tabIndex={0}
                role="button"
                aria-label="Editar título da tarefa"
                onClick={() => setIsEditingTitle(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    setIsEditingTitle(true)
                  }
                }}
                className="group/title flex-1 text-[17px] font-semibold tracking-[-0.015em] leading-[1.35] px-[8px] py-[4px] rounded-[7px] hover:bg-[var(--hover)] flex items-center gap-[8px] cursor-pointer min-w-0"
              >
                <span className="truncate flex-1">{card.title}</span>
                <svg
                  className="w-[13px] h-[13px] text-[var(--faint)] opacity-0 group-hover/title:opacity-100 transition-opacity shrink-0 stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M15.5 4.5l4 4L8 20H4v-4z" />
                </svg>
              </div>
            )}
          </div>

          {/* Properties Grid */}
          <div className="grid grid-cols-[96px_1fr] gap-y-[2px] mt-[10px] mb-[6px] text-[12.5px] items-center">
            {/* Projeto */}
            <span className="text-[var(--faint)]">Projeto</span>
            <div className="flex items-center gap-[6px] min-h-[28px]">
              <span className="inline-flex items-center gap-[7px] px-[8px] py-[3px] rounded-[6px] bg-[var(--hover)] text-[var(--text)] font-mono text-[12px]">
                {project.name}
              </span>
            </div>

            {/* Status (= column) */}
            <span className="text-[var(--faint)]">Status</span>
            <div className="flex items-center gap-[6px] min-h-[28px]">
              <InlineSelect
                ariaLabel="Status da tarefa"
                value={currentColumn?.id || ''}
                onChange={(targetColId) => {
                  onUpdateBoard(
                    (prev) => moveCardToColumnEnd(prev, card.id, targetColId),
                    true
                  )
                }}
                options={board.columns.map((col) => ({
                  value: col.id,
                  label: `${col.emoji ? `${col.emoji} ` : ''}${col.title}`
                }))}
              />
            </div>

            {/* Prazo */}
            <span className="text-[var(--faint)]">Prazo</span>
            <div className="flex items-center gap-[8px] min-h-[28px] flex-wrap">
              <button
                ref={dueBtnRef}
                type="button"
                aria-label="Prazo da tarefa"
                onClick={() => setDuePickerOpen((prev) => !prev)}
                className={`inline-flex items-center gap-[7px] px-[8px] py-[3px] rounded-[6px] text-[12.5px] transition-colors cursor-pointer ${
                  duePickerOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--text)] ring-1 ring-[var(--accent-focus)]'
                    : 'bg-[var(--hover)] text-[var(--text)] hover:bg-[var(--sel)]'
                }`}
              >
                <i className="emo text-[12px]">📅</i>
                <span>
                  {card.dueAt
                    ? formatDueLabel(card.dueAt, card.dueHasTime ?? true, now, 'drawer')
                    : 'Sem prazo'}
                </span>
              </button>
              {card.dueAt &&
                card.dueReminder &&
                currentColumn.id !== board.columns[board.columns.length - 1]?.id && (
                  <ReminderBell />
                )}
              {card.dueAt && (
                <span className="text-[11.5px] text-[var(--faint)]">
                  {formatDueRemaining(card.dueAt, now)}
                </span>
              )}
            </div>

            {/* Prioridade */}
            <span className="text-[var(--faint)]">Prioridade</span>
            <div className="flex items-center gap-[6px] min-h-[28px]">
              <InlineSelect
                ariaLabel="Prioridade da tarefa"
                value={card.priority}
                onChange={(val) => {
                  const nextP = val as KanbanPriority
                  onUpdateCard((prev) => ({ ...prev, priority: nextP }), true)
                }}
                options={PRIORITY_OPTIONS.map((p) => ({
                  value: p.id,
                  label: p.label
                }))}
              />
            </div>

            {/* Etiquetas */}
            <span className="text-[var(--faint)]">Etiquetas</span>
            <div className="flex items-center gap-[6px] min-h-[28px] flex-wrap">
              {card.labels.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 text-[11px] leading-[18px] px-[6px] rounded-[5px] bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)]"
                >
                  <span>{label}</span>
                  <button
                    type="button"
                    aria-label={`Remover etiqueta ${label}`}
                    onClick={() => handleRemoveLabel(label)}
                    className="text-[var(--faint)] hover:text-[var(--text)] cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
              {isAddingLabel ? (
                <input
                  ref={labelInputRef}
                  type="text"
                  value={newLabelValue}
                  placeholder="etiqueta…"
                  aria-label="Nova etiqueta"
                  onChange={(e) => setNewLabelValue(e.target.value)}
                  onBlur={handleAddLabel}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddLabel()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setIsAddingLabel(false)
                      setNewLabelValue('')
                    }
                  }}
                  className="h-[20px] w-[90px] px-1.5 rounded-[5px] bg-[var(--field)] border border-[var(--accent-focus)] text-[11px] text-[var(--text)] focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  aria-label="Adicionar etiqueta"
                  title="Adicionar etiqueta"
                  onClick={() => setIsAddingLabel(true)}
                  className="w-[22px] h-[22px] rounded-[6px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  <Plus className="w-[12px] h-[12px]" />
                </button>
              )}
            </div>

            {/* Agente */}
            <span className="text-[var(--faint)] self-start pt-[5px]">Agente</span>
            <div className="flex flex-col gap-[4px] min-h-[28px] py-[1px]">
              <div className="flex items-center gap-[6px] flex-wrap">
                {card.agentStatus === 'running' && (
                  <span className="kanban-live-dot mx-[2px]" />
                )}
                <InlineSelect
                  ariaLabel="Agente responsável"
                  value={
                    selectedCustomProfile
                      ? `custom:${selectedCustomProfile.id}`
                      : effectiveAgentId
                  }
                  onChange={(val) => {
                    if (val.startsWith('custom:')) {
                      const customId = val.slice('custom:'.length)
                      const profile = customAgents.find((a) => a.id === customId)
                      if (profile) {
                        const opt = resolveModelOption(
                          modelsCache,
                          profile.cliId,
                          profile.modelId,
                          profile.modelLabel
                        )
                        onUpdateCard(
                          (prev) => ({
                            ...prev,
                            customAgentId: profile.id,
                            agentId: profile.cliId,
                            agentModel: opt.label
                          }),
                          true
                        )
                      }
                    } else {
                      const nextAgent = val as AgentId
                      onUpdateCard(
                        (prev) => {
                          const copy = { ...prev, agentId: nextAgent }
                          delete copy.customAgentId
                          return copy
                        },
                        true
                      )
                    }
                  }}
                  className="max-w-[260px]"
                  options={[
                    ...customAgents.map(
                      (ca): InlineSelectOption => ({
                        value: `custom:${ca.id}`,
                        label: `${ca.emoji || '🤖'} ${ca.name}`,
                        group: 'Agentes criados'
                      })
                    ),
                    ...enabledAgentsList.map(
                      (ag): InlineSelectOption => ({
                        value: ag.id,
                        label: ag.name,
                        group: customAgents.length > 0 ? 'CLIs locais' : undefined
                      })
                    )
                  ]}
                />
                {card.agentStatus === 'running' && (
                  <span className="text-[var(--faint)] text-[12px]">
                    · rodando {formatRunningDuration(card.agentStartedAt, now)}
                  </span>
                )}
              </div>

              {showScopeOverrideWarning && (
                <div
                  role="note"
                  className="inline-flex items-center gap-[5px] text-[11px] text-[var(--amber-text)] bg-[var(--amber-soft)] border border-[var(--amber-line)] px-[7px] py-[1px] rounded-[5px] self-start"
                >
                  <span>vai rodar em {project.name}</span>
                </div>
              )}
            </div>

            {/* Modelo */}
            <span className="text-[var(--faint)]">Modelo</span>
            <div className="flex items-center gap-[6px] min-h-[28px] flex-wrap">
              <div className="inline-flex items-center gap-[6px] px-[8px] py-[3px] rounded-[6px] bg-[var(--hover)] text-[var(--text)] text-[12px]">
                <svg
                  className="w-[12px] h-[12px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                  <path d="M10 2v4M14 2v4M10 18v4M14 18v4M2 10h4M2 14h4M18 10h4M18 14h4" />
                </svg>
                {onSelectAgentModel || selectedCustomProfile ? (
                  <InlineSelect
                    ariaLabel="Modelo do agente"
                    value={selectedModelId}
                    onChange={(nextModelId) => {
                      const resolved = resolveModelOption(
                        modelsCache,
                        effectiveAgentId,
                        nextModelId
                      )
                      if (selectedCustomProfile) {
                        void window.winessAPI.agentsQuickModel({
                          agentId: selectedCustomProfile.id,
                          modelId: nextModelId,
                          modelLabel: resolved.label
                        })
                        onUpdateCard(
                          (prev) => ({
                            ...prev,
                            agentModel: resolved.label
                          }),
                          true
                        )
                      } else if (onSelectAgentModel) {
                        onSelectAgentModel(effectiveAgentId, nextModelId)
                      }
                    }}
                    className="h-[22px] px-[4px] text-[12px] max-w-[230px]"
                    options={[
                      ...providerModels.map((m) => ({
                        value: m.id,
                        label: `${effectiveAgentId === 'antigravity' ? 'agy' : effectiveAgentId} · ${m.label}`
                      })),
                      ...(!providerModels.some((m) => m.id === selectedModelId) &&
                      selectedModelId !== 'default'
                        ? [
                            {
                              value: selectedModelId,
                              label: `${effectiveAgentId === 'antigravity' ? 'agy' : effectiveAgentId} · ${activeModelOption.label}`
                            }
                          ]
                        : [])
                    ]}
                  />
                ) : (
                  <span>
                    {effectiveAgentId === 'antigravity' ? 'agy' : effectiveAgentId} ·{' '}
                    {card.agentModel || activeModelOption.label}
                  </span>
                )}
              </div>

              {onRefreshModels && (
                <button
                  type="button"
                  disabled={isRefreshingModels}
                  title="Atualizar lista de modelos do CLI"
                  aria-label="Atualizar modelos do agente"
                  onClick={async () => {
                    if (isRefreshingModels) return
                    setIsRefreshingModels(true)
                    try {
                      await onRefreshModels(effectiveAgentId)
                    } finally {
                      setIsRefreshingModels(false)
                    }
                  }}
                  className="w-[24px] h-[24px] rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--muted)] hover:text-[var(--text)] grid place-items-center transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-[11px] h-[11px] ${
                      isRefreshingModels ? 'animate-spin text-[var(--accent-text)]' : ''
                    }`}
                  />
                </button>
              )}
            </div>
          </div>

          {/* Descrição Section */}
          <div className="border-t border-[var(--line)] pt-[11px] pb-[9px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[7px]">
              <span>Descrição</span>
              <span className="ml-auto font-normal">Markdown</span>
            </div>

            {isEditingDesc ? (
              <textarea
                ref={descTextareaRef}
                rows={4}
                value={descDraft}
                aria-label="Descrição da tarefa"
                placeholder="Descreva a tarefa em Markdown…"
                onChange={(e) => setDescDraft(e.target.value)}
                onBlur={commitDesc}
                className="w-full rounded-[8px] bg-[var(--field)] border border-[var(--accent-focus)] p-2.5 text-[13px] text-[var(--text)] leading-[1.6] focus:outline-none resize-y"
              />
            ) : (
              <div
                tabIndex={0}
                role="button"
                aria-label="Editar descrição"
                onClick={() => setIsEditingDesc(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    setIsEditingDesc(true)
                  }
                }}
                className="text-[13px] text-[var(--muted)] leading-[1.6] rounded-[7px] p-1.5 -mx-1.5 hover:bg-[var(--hover)] cursor-pointer min-h-[36px]"
              >
                {renderSimpleMarkdown(card.description)}
              </div>
            )}
          </div>

          {/* Checklist Section */}
          <div className="border-t border-[var(--line)] pt-[11px] pb-[9px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[7px]">
              <span>Checklist</span>
              <span className="ml-auto font-normal">
                {doneCount}/{totalCount}
              </span>
            </div>

            <div className="h-[3px] rounded-[3px] bg-[var(--hover)] -mt-[2px] mb-[8px] overflow-hidden">
              <i
                className="block h-full bg-[var(--accent)] transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex flex-col gap-0.5">
              {card.checklist.map((item) => (
                <div
                  key={item.id}
                  className={`group/ci flex items-center gap-[9px] text-[13px] min-h-[25px] py-0.5 ${
                    item.done
                      ? 'text-[var(--faint)] line-through decoration-[var(--line-strong)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.done}
                    onClick={() => handleToggleChecklistItem(item.id)}
                    className={`w-[14px] h-[14px] rounded-[4px] border-[1.5px] shrink-0 grid place-items-center transition-colors cursor-pointer ${
                      item.done
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                        : 'border-[var(--faint)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {item.done && <Check className="w-[10px] h-[10px] stroke-[2.5]" />}
                  </button>
                  <span className="flex-1 truncate">{item.text}</span>
                  <button
                    type="button"
                    aria-label={`Remover item ${item.text}`}
                    onClick={() => handleDeleteChecklistItem(item.id)}
                    className="opacity-0 group-hover/ci:opacity-100 text-[var(--faint)] hover:text-[var(--red)] px-1 transition-opacity cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}

              {/* Add Checklist Item Input */}
              <div className="flex items-center gap-[9px] h-[26px] mt-1">
                <Plus className="w-[13px] h-[13px] text-[var(--faint)] shrink-0" />
                <input
                  ref={checklistInputRef}
                  type="text"
                  value={newChecklistText}
                  placeholder="Adicionar item…"
                  aria-label="Adicionar item ao checklist"
                  onChange={(e) => setNewChecklistText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddChecklistItem()
                    }
                  }}
                  className="flex-1 bg-transparent text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Chat ligado Section */}
          <div className="border-t border-[var(--line)] pt-[11px] pb-[9px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[7px]">
              <span>Chat ligado</span>
              {linkedSession && (
                <button
                  type="button"
                  onClick={() => onOpenChat(card)}
                  className="ml-auto text-[var(--accent-text)] font-medium hover:underline cursor-pointer"
                >
                  Abrir chat ↗
                </button>
              )}
            </div>

            {!linkedSession ? (
              <div className="text-[12.5px] text-[var(--faint)]">
                Nenhum chat ligado ainda
              </div>
            ) : lastAssistantMessages.length === 0 ? (
              <div className="text-[12.5px] text-[var(--muted)]">
                Chat ligado ({linkedSession.title}) — aguardando resposta do agente.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {lastAssistantMessages.map((msg) => (
                  <div key={msg.id} className="flex flex-col gap-[2px] pb-[8px]">
                    <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)]">
                      <span className="w-[16px] h-[16px] rounded-[5px] bg-[var(--accent-soft)] grid place-items-center after:content-[''] after:w-[5px] after:h-[5px] after:rounded-full after:bg-[var(--accent)]" />
                      <b className="text-[var(--muted)] font-medium">
                        {msg.agentName || 'Antigravity'}
                      </b>
                      <span className="ml-auto">
                        {formatRelativeAgo(msg.timestamp, now)}
                      </span>
                    </div>
                    <p className="text-[13px] leading-[1.55] text-[var(--text)] pl-[24px] line-clamp-3 break-words">
                      {msg.content}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Inline Adjustment Box (shown when "Pedir ajustes" is clicked) */}
            {showAdjustmentBox && (
              <div className="flex items-center gap-[8px] mt-[6px] h-[36px] pl-[12px] pr-[6px] rounded-[12px] bg-[var(--field)] border border-[var(--accent-focus)] text-[12.5px]">
                <input
                  ref={adjustmentInputRef}
                  type="text"
                  value={adjustmentText}
                  placeholder="Descreva os ajustes para o agente…"
                  aria-label="Pedir ajustes ao agente"
                  onChange={(e) => setAdjustmentText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleSubmitAdjustment()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setShowAdjustmentBox(false)
                    }
                  }}
                  className="flex-1 bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={handleSubmitAdjustment}
                  aria-label="Enviar ajustes"
                  className="w-[24px] h-[24px] rounded-full bg-[var(--text)] text-[var(--bg)] grid place-items-center cursor-pointer"
                >
                  <svg
                    className="w-[12px] h-[12px] stroke-current fill-none stroke-[2]"
                    viewBox="0 0 24 24"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 19V5M6 11l6-6 6 6" />
                  </svg>
                </button>
              </div>
            )}
          </div>

          <KanbanCardChangesSection project={project} card={card} />
        </div>

        {/* Drawer Footer */}
        <div className="flex items-center gap-[8px] px-[20px] py-[12px] border-t border-[var(--line)] bg-[var(--panel)] shrink-0">
          {!hasExecutionOrSession ? (
            <button
              type="button"
              onClick={() => onRunAgent(card)}
              className="inline-flex items-center justify-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
            >
              <svg className="w-[11px] h-[11px] fill-current stroke-none" viewBox="0 0 24 24">
                <path d="M7 4.5v15l13-7.5z" />
              </svg>
              <span>Executar com agente</span>
            </button>
          ) : (
            <>
              {card.agentStatus === 'running' && (
                <button
                  type="button"
                  onClick={() => onStopAgent(card)}
                  className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
                >
                  <svg
                    className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6]"
                    viewBox="0 0 24 24"
                  >
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                  <span>Parar</span>
                </button>
              )}

              <span className="flex-1" />

              <button
                type="button"
                onClick={() => {
                  setShowAdjustmentBox(true)
                  setTimeout(() => {
                    adjustmentInputRef.current?.focus()
                  }, 0)
                }}
                className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
              >
                <span>Pedir ajustes</span>
              </button>

              <button
                type="button"
                onClick={() => onApproveAndComplete(card)}
                className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
              >
                <Check className="w-[13px] h-[13px]" />
                <span>Aprovar e concluir</span>
              </button>
            </>
          )}
        </div>

        {/* EmojiPicker Popover */}
        {emojiPickerOpen && (
          <EmojiPicker
            anchorRect={emojiBtnRef.current?.getBoundingClientRect() || null}
            onSelect={(emoji) =>
              onUpdateCard((prev) => ({ ...prev, emoji }), true)
            }
            onRemove={() =>
              onUpdateCard((prev) => {
                const next = { ...prev }
                delete next.emoji
                return next
              }, true)
            }
            onClose={() => setEmojiPickerOpen(false)}
          />
        )}

        {/* DueDatePicker Popover */}
        {duePickerOpen && (
          <DueDatePicker
            dueAt={card.dueAt}
            dueHasTime={card.dueHasTime}
            dueReminder={card.dueReminder}
            onReminderChange={(dueReminder) => {
              onUpdateCard((prev) => {
                const copy = { ...prev, dueReminder }
                if (!dueReminder) delete copy.dueReminder
                return copy
              }, true)
            }}
            anchorRect={dueBtnRef.current?.getBoundingClientRect() || null}
            onChange={(nextDueAt, nextHasTime) => {
              onUpdateCard((prev) => {
                const copy = { ...prev }
                if (nextDueAt) {
                  copy.dueAt = nextDueAt
                  copy.dueHasTime = nextHasTime ?? true
                } else {
                  delete copy.dueAt
                  delete copy.dueHasTime
                  delete copy.dueReminder
                }
                return copy
              }, true)
            }}
            onClose={() => setDuePickerOpen(false)}
          />
        )}
      </aside>
    </>
  )
}

function useMemoAgents(agents: AgentInfo[], enabledIds?: AgentId[]): AgentInfo[] {
  const available = agents.filter((a) => a.available && isActiveAgentId(a.id))
  const enabled = available.filter(
    (a) => a.enabled || (enabledIds && enabledIds.includes(a.id))
  )
  return enabled.length > 0 ? enabled : available
}

function useMemoLinkedSession(
  sessions: ChatSession[],
  card: KanbanCard
): ChatSession | undefined {
  if (card.linkedSessionId) {
    const found = sessions.find((s) => s.id === card.linkedSessionId)
    if (found) return found
  }
  return sessions.find((s) => s.kanbanCardId === card.id)
}
