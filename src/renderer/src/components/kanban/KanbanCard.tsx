import React from 'react'
import { Pause } from 'lucide-react'
import { SHORTCUT_DEFAULTS, canonicalizeShortcutAccelerator } from '../../../../shared/settings'
import { AgentId, AgentInfo, AgentProfile, KanbanCard as KanbanCardType } from '../../types'
import { useShortcutsConfig } from '../shortcuts/useShortcut'
import {
  formatAcceleratorText,
  isActionDisabledBySingleKeyToggle,
  matchShortcutEvent,
  resolveEffectiveAccelerator
} from '../shortcuts/shortcutsUtils'
import { DueChip } from './DueChip'
import { ReminderBell } from './ReminderBell'
import {
  formatRelativeAgo,
  formatRunningDuration,
  getPriorityMeta
} from './kanbanUtils'

interface KanbanCardProps {
  card: KanbanCardType
  projectName?: string
  showProjectTag?: boolean
  isCompletedColumn?: boolean
  isSelected?: boolean
  isGhost?: boolean
  isOverlay?: boolean
  showDropBefore?: boolean
  showDropAfter?: boolean
  now: number
  agents: AgentInfo[]
  customAgents?: AgentProfile[]
  defaultAgentId: AgentId
  onOpenCard: (card: KanbanCardType) => void
  onRunCard: (card: KanbanCardType) => void
  onOpenChat: (card: KanbanCardType) => void
  onDeleteCard: (card: KanbanCardType) => void
  dragAttributes?: React.HTMLAttributes<HTMLElement>
  dragListeners?: Record<string, unknown>
  setNodeRef?: (node: HTMLElement | null) => void
  style?: React.CSSProperties
}

function getShortModelLabel(model?: string): string {
  if (!model || model === 'default' || model === 'Default (CLI)') return 'Default'
  return model
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  card,
  projectName,
  showProjectTag = false,
  isCompletedColumn = false,
  isSelected = false,
  isGhost = false,
  isOverlay = false,
  showDropBefore = false,
  showDropAfter = false,
  now,
  agents,
  customAgents = [],
  defaultAgentId,
  onOpenCard,
  onRunCard,
  onOpenChat,
  onDeleteCard,
  dragAttributes,
  dragListeners,
  setNodeRef,
  style
}) => {
  const { settings: shortcutsSettings, isRecording: isRecordingShortcut } = useShortcutsConfig()
  const runCardShortcutText = !isActionDisabledBySingleKeyToggle('kanban.runCard', shortcutsSettings)
    ? (() => {
        const eff = resolveEffectiveAccelerator('kanban.runCard', shortcutsSettings)
        return eff ? formatAcceleratorText(eff) : null
      })()
    : null

  const customProfile = card.customAgentId
    ? customAgents.find((a) => a.id === card.customAgentId) || null
    : null
  const effectiveAgentId = customProfile?.cliId || card.agentId || defaultAgentId
  const agentInfo = agents.find((a) => a.id === effectiveAgentId)
  const agentDisplayName = customProfile
    ? `${customProfile.emoji} ${customProfile.name}`
    : agentInfo?.name || 'Antigravity'

  const doneChecklistCount = card.checklist.filter((item) => item.done).length
  const totalChecklistCount = card.checklist.length
  const priorityMeta = getPriorityMeta(card.priority)

  const hasMetaRow =
    (showProjectTag && Boolean(projectName)) ||
    Boolean(card.dueAt) ||
    card.labels.length > 0 ||
    totalChecklistCount > 0 ||
    card.priority !== 'none'

  const isInterrupted = card.agentStatus === 'error' && card.lastError === 'Interrompido'
  const isHardError = card.agentStatus === 'error' && !isInterrupted && !isCompletedColumn

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.target !== e.currentTarget) return
    if (isRecordingShortcut) return

    if (e.key === 'Enter') {
      e.preventDefault()
      onOpenCard(card)
      return
    }

    const runDisabled = isActionDisabledBySingleKeyToggle('kanban.runCard', shortcutsSettings)
    const runAccel = resolveEffectiveAccelerator('kanban.runCard', shortcutsSettings)
    if (!runDisabled && runAccel && matchShortcutEvent(runAccel, e).matched) {
      if (card.agentStatus !== 'running') {
        e.preventDefault()
        onRunCard(card)
      }
      return
    }

    const deleteAccel = resolveEffectiveAccelerator('kanban.deleteCard', shortcutsSettings)
    const isDeleteDefault =
      deleteAccel !== null &&
      canonicalizeShortcutAccelerator(deleteAccel) ===
        canonicalizeShortcutAccelerator(SHORTCUT_DEFAULTS['kanban.deleteCard'])
    const matchesBackspaceFallback =
      isDeleteDefault &&
      e.key === 'Backspace' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey

    if (
      (deleteAccel && matchShortcutEvent(deleteAccel, e).matched) ||
      matchesBackspaceFallback
    ) {
      e.preventDefault()
      onDeleteCard(card)
      return
    }

    const dndKeyDown = (
      dragListeners as { onKeyDown?: (ev: React.KeyboardEvent<HTMLDivElement>) => void } | undefined
    )?.onKeyDown
    dndKeyDown?.(e)
  }

  let borderAndBgClasses = 'bg-[var(--raise)] border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover-strong)]'
  if (isCompletedColumn) {
    borderAndBgClasses = 'bg-transparent border-[var(--line)] hover:border-[var(--line-strong)]'
  }
  if (isHardError) {
    borderAndBgClasses = 'bg-[var(--raise)] border-[var(--red-line)] hover:bg-[var(--hover-strong)]'
  }
  if (isSelected) {
    borderAndBgClasses =
      'bg-[var(--raise)] border-[var(--accent-focus)] ring-1 ring-[var(--accent-ring)]'
  }
  if (isGhost) {
    borderAndBgClasses = 'bg-[var(--raise)] border-[var(--line)] border-dashed opacity-35 shadow-none'
  }
  if (isOverlay) {
    borderAndBgClasses =
      'bg-[var(--drag-card)] border-[var(--line-strong)] shadow-winess-drag rotate-[1.5deg] scale-[1.02] opacity-95 pointer-events-none'
  }

  const modelChip = (
    <span className="ml-auto shrink-0 inline-flex items-center gap-[3px] text-[10px] px-[5px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] font-mono">
      <svg
        className="w-[10px] h-[10px] stroke-current fill-none stroke-[1.6]"
        viewBox="0 0 24 24"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="6" y="6" width="12" height="12" rx="2" />
        <path d="M10 2v4M14 2v4M10 18v4M14 18v4M2 10h4M2 14h4M18 10h4M18 14h4" />
      </svg>
      <span>{getShortModelLabel(card.agentModel)}</span>
    </span>
  )

  return (
    <div className="relative">
      {showDropBefore && <div className="kanban-drop-line mb-[6px]" aria-hidden="true" />}

      <div
        ref={setNodeRef}
        style={style}
        {...dragAttributes}
        {...(dragListeners as React.HTMLAttributes<HTMLDivElement>)}
        tabIndex={0}
        role="button"
        aria-label={card.title}
        onClick={() => {
          onOpenCard(card)
        }}
        onKeyDown={handleKeyDown}
        className={`group/card rounded-[8px] border pt-[11px] pr-[10px] pb-[10px] pl-[11px] flex flex-col gap-[8px] relative transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer select-none ${borderAndBgClasses}`}
      >
        {/* Row 1: Emoji + Title */}
        <div
          className={`flex gap-[7px] items-start text-[13px] leading-[1.4] ${
            isCompletedColumn
              ? 'text-[var(--muted)] font-normal'
              : 'text-[var(--text)] font-medium'
          }`}
        >
          {card.emoji && <i className="emo text-[13px] mt-[2px] shrink-0">{card.emoji}</i>}
          <span className="line-clamp-3 break-words min-w-0 flex-1">{card.title}</span>
        </div>

        {/* Row 2: Metadata (Project tag, Priority, Due date, Labels, Checklist count) */}
        {hasMetaRow && (
          <div className="flex items-center gap-[6px] flex-wrap text-[11.5px] text-[var(--faint)]">
            {showProjectTag && projectName && (
              <span className="font-mono text-[10.5px] text-[var(--faint)] inline-flex items-center gap-[5px]">
                <i className="w-[5px] h-[5px] rounded-full bg-[var(--faint)] inline-block" />
                <span>{projectName}</span>
              </span>
            )}

            {card.priority !== 'none' && (
              <span
                title={`Prioridade: ${priorityMeta.label}`}
                aria-label={`Prioridade: ${priorityMeta.label}`}
                className="inline-flex items-center justify-center w-[16px] h-[18px] rounded-[4px]"
              >
                <svg
                  className="w-[12px] h-[12px]"
                  viewBox="0 0 16 16"
                  fill="none"
                  style={{ color: priorityMeta.color }}
                >
                  <rect x="2" y="10" width="2.5" height="4" rx="0.75" fill="currentColor" />
                  <rect
                    x="6.5"
                    y="6.5"
                    width="2.5"
                    height="7.5"
                    rx="0.75"
                    fill={card.priority === 'low' ? 'var(--line-strong)' : 'currentColor'}
                  />
                  <rect
                    x="11"
                    y="3"
                    width="2.5"
                    height="11"
                    rx="0.75"
                    fill={
                      card.priority === 'high' || card.priority === 'urgent'
                        ? 'currentColor'
                        : 'var(--line-strong)'
                    }
                  />
                </svg>
              </span>
            )}

            {card.dueAt && card.dueReminder && !isCompletedColumn && <ReminderBell />}
            {card.dueAt && (
              <DueChip
                dueAt={card.dueAt}
                dueHasTime={card.dueHasTime}
                isCompleted={isCompletedColumn}
                now={now}
              />
            )}

            {card.labels.map((label) => (
              <span
                key={label}
                className="text-[11px] leading-[18px] px-[6px] rounded-[5px] bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)]"
              >
                {label}
              </span>
            ))}

            {totalChecklistCount > 0 && (
              <span className="ml-auto inline-flex items-center gap-[5px] text-[11px] text-[var(--faint)]">
                <svg
                  className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 6h11M9 12h11M9 18h11M4.5 6l.01 0M4.5 12l.01 0M4.5 18l.01 0" />
                </svg>
                <span>
                  {doneChecklistCount}/{totalChecklistCount}
                </span>
              </span>
            )}
          </div>
        )}

        {/* Agent execution status */}
        {!isCompletedColumn && card.agentStatus === 'running' && (
          <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--muted)] pt-[8px] border-t border-[var(--line)] whitespace-nowrap">
            <span className="kanban-live-dot" />
            <span className="truncate min-w-0">
              <b className="font-medium text-[var(--text)]">{agentDisplayName}</b> · rodando{' '}
              {formatRunningDuration(card.agentStartedAt, now)}
            </span>
            {modelChip}
          </div>
        )}

        {!isCompletedColumn && card.agentStatus === 'done' && (
          <>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--muted)] pt-[8px] border-t border-[var(--line)] whitespace-nowrap">
              <svg
                className="w-[13px] h-[13px] text-[var(--green)] stroke-current fill-none stroke-[1.6] shrink-0"
                viewBox="0 0 24 24"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              <span className="truncate min-w-0">
                Terminou {formatRelativeAgo(card.agentFinishedAt, now)}
              </span>
              {modelChip}
            </div>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--accent-text)] font-medium -mt-[2px]">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenChat(card)
                }}
                className="inline-flex items-center gap-[6px] hover:underline cursor-pointer"
              >
                <svg
                  className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 5h14v10H9l-4 4z" />
                </svg>
                <span>Abrir chat</span>
              </button>
            </div>
          </>
        )}

        {!isCompletedColumn && card.agentStatus === 'error' && isInterrupted && (
          <>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--muted)] pt-[8px] border-t border-[var(--line)] whitespace-nowrap">
              <Pause className="w-[12px] h-[12px] text-[var(--faint)] shrink-0" />
              <span className="truncate min-w-0 text-[var(--muted)]">Interrompido</span>
              {modelChip}
            </div>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--muted)] -mt-[2px]">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onRunCard(card)
                }}
                className="hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Executar de novo
              </button>
              <span className="text-[var(--faint)]">·</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenChat(card)
                }}
                className="hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Abrir chat
              </button>
            </div>
          </>
        )}

        {!isCompletedColumn && card.agentStatus === 'error' && !isInterrupted && (
          <>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--red-text)] pt-[8px] border-t border-[var(--line)] whitespace-nowrap">
              <span className="w-[7px] h-[7px] rounded-full bg-[var(--red)] opacity-85 shrink-0" />
              <span className="truncate min-w-0">
                <b className="font-medium text-[var(--red-text)]">Erro</b>{' '}
                {formatRelativeAgo(card.agentFinishedAt, now)}
              </span>
              {modelChip}
            </div>
            <div className="flex items-center gap-[6px] text-[11.5px] text-[var(--red-text)] -mt-[2px]">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onRunCard(card)
                }}
                className="inline-flex items-center gap-[5px] hover:underline cursor-pointer"
              >
                <svg
                  className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4" />
                </svg>
                <span>Tentar de novo</span>
              </button>
              <span className="text-[var(--faint)]">·</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenChat(card)
                }}
                className="text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Abrir chat
              </button>
            </div>
          </>
        )}

        {/* Footer action: Executar com agente */}
        {!isCompletedColumn && card.agentStatus === 'idle' && (
          <div className="pt-[7px] border-t border-[var(--line)] flex items-center">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onRunCard(card)
              }}
              className="w-full flex items-center gap-[6px] text-[11.5px] text-[var(--muted)] group-hover/card:text-[var(--accent-text)] hover:bg-[var(--accent-soft)] px-[6px] py-[4px] -mx-[6px] -my-[3px] rounded-[6px] font-medium transition-colors cursor-pointer"
            >
              <svg
                className="w-[10.5px] h-[10.5px] fill-current stroke-none shrink-0"
                viewBox="0 0 24 24"
              >
                <path d="M7 4.5v15l13-7.5z" />
              </svg>
              <span>Executar com agente</span>
              <span className="flex-1" />
              {runCardShortcutText && (
                <span className="font-mono text-[10px] opacity-60">
                  {runCardShortcutText}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {showDropAfter && <div className="kanban-drop-line mt-[6px]" aria-hidden="true" />}
    </div>
  )
}
