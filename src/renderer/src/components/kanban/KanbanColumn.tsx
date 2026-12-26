import React, { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { Cog, Eye } from 'lucide-react'
import { MoreButton } from './MoreButton'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  KanbanCard as KanbanCardType,
  KanbanColumn as KanbanColumnType,
  KanbanColumnColor,
  KanbanColumnRole
} from '../../types'
import { getColumnColorMeta } from './kanbanUtils'
import { KanbanCard } from './KanbanCard'
import { ColumnMenu } from './ColumnMenu'
import { EmojiPicker } from './EmojiPicker'

export interface CardWithProject {
  card: KanbanCardType
  projectId: string
  projectName: string
}

interface SortableCardItemProps {
  item: CardWithProject
  columnId: string
  readOnly: boolean
  showProjectTag: boolean
  isFinalColumn: boolean
  isSelected: boolean
  isGhost: boolean
  showDropBefore: boolean
  showDropAfter: boolean
  now: number
  agents: AgentInfo[]
  customAgents?: AgentProfile[]
  defaultAgentId: AgentId
  onOpenCard: (card: KanbanCardType, projectId: string) => void
  onRunCard: (card: KanbanCardType, projectId: string) => void
  onOpenChat: (card: KanbanCardType, projectId: string) => void
  onDeleteCard: (card: KanbanCardType, projectId: string) => void
}

const SortableCardItem: React.FC<SortableCardItemProps> = ({
  item,
  columnId,
  readOnly,
  showProjectTag,
  isFinalColumn,
  isSelected,
  isGhost,
  showDropBefore,
  showDropAfter,
  now,
  agents,
  customAgents,
  defaultAgentId,
  onOpenCard,
  onRunCard,
  onOpenChat,
  onDeleteCard
}) => {
  const { attributes, listeners, setNodeRef } = useSortable({
    id: item.card.id,
    disabled: readOnly,
    data: {
      type: 'card',
      card: item.card,
      columnId,
      projectId: item.projectId
    }
  })

  return (
    <KanbanCard
      card={item.card}
      projectName={item.projectName}
      showProjectTag={showProjectTag}
      isCompletedColumn={isFinalColumn}
      isSelected={isSelected}
      isGhost={isGhost}
      showDropBefore={showDropBefore}
      showDropAfter={showDropAfter}
      now={now}
      agents={agents}
      customAgents={customAgents}
      defaultAgentId={defaultAgentId}
      onOpenCard={(c) => onOpenCard(c, item.projectId)}
      onRunCard={(c) => onRunCard(c, item.projectId)}
      onOpenChat={(c) => onOpenChat(c, item.projectId)}
      onDeleteCard={(c) => onDeleteCard(c, item.projectId)}
      setNodeRef={setNodeRef}
      dragAttributes={attributes}
      dragListeners={listeners}
    />
  )
}

interface KanbanColumnProps {
  column: KanbanColumnType
  colIndex: number
  totalColumns: number
  items: CardWithProject[]
  isFinalColumn: boolean
  headerOnly?: boolean
  readOnly?: boolean
  showProjectTag?: boolean
  selectedCardId?: string
  externalCreateTrigger?: number
  now: number
  agents: AgentInfo[]
  customAgents?: AgentProfile[]
  defaultAgentId: AgentId
  isDropTarget?: boolean
  isColumnGhost?: boolean
  showColDropBefore?: boolean
  showColDropAfter?: boolean
  activeDragCardId?: string | null
  dropOverCardId?: string | null
  dropPosition?: 'before' | 'after' | null
  onRenameColumn: (columnId: string, newTitle: string) => void
  onChangeColumnEmoji: (columnId: string, emoji?: string) => void
  onChangeColumnColor: (columnId: string, color: KanbanColumnColor) => void
  onChangeColumnRole: (columnId: string, role?: KanbanColumnRole) => void
  onMoveColumnLeft: (columnId: string) => void
  onMoveColumnRight: (columnId: string) => void
  onRequestDeleteColumn: (column: KanbanColumnType) => void
  onCreateCard: (columnId: string, title: string) => KanbanCardType | void
  onOpenCard: (card: KanbanCardType, projectId: string) => void
  onRunCard: (card: KanbanCardType, projectId: string) => void
  onOpenChat: (card: KanbanCardType, projectId: string) => void
  onDeleteCard: (card: KanbanCardType, projectId: string) => void
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  colIndex,
  totalColumns,
  items,
  isFinalColumn,
  headerOnly = false,
  readOnly = false,
  showProjectTag = false,
  selectedCardId,
  externalCreateTrigger = 0,
  now,
  agents,
  customAgents = [],
  defaultAgentId,
  isDropTarget = false,
  isColumnGhost = false,
  showColDropBefore = false,
  showColDropAfter = false,
  activeDragCardId = null,
  dropOverCardId = null,
  dropPosition = null,
  onRenameColumn,
  onChangeColumnEmoji,
  onChangeColumnColor,
  onChangeColumnRole,
  onMoveColumnLeft,
  onMoveColumnRight,
  onRequestDeleteColumn,
  onCreateCard,
  onOpenCard,
  onRunCard,
  onOpenChat,
  onDeleteCard
}) => {
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(column.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null)
  const [emojiAnchorRect, setEmojiAnchorRect] = useState<DOMRect | null>(null)

  const [isCreatingCard, setIsCreatingCard] = useState(false)
  const [newCardTitle, setNewCardTitle] = useState('')
  const [showAllCompleted, setShowAllCompleted] = useState(false)

  const renameInputRef = useRef<HTMLInputElement>(null)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const newCardTextareaRef = useRef<HTMLTextAreaElement>(null)
  const prevTriggerRef = useRef<number>(externalCreateTrigger)

  const {
    attributes: colAttributes,
    listeners: colListeners,
    setNodeRef: setColSortableRef
  } = useSortable({
    id: column.id,
    disabled: readOnly || isRenaming,
    data: {
      type: 'column',
      column
    }
  })

  const { setNodeRef: setDroppableListRef } = useDroppable({
    id: `col-drop-${column.id}`,
    disabled: readOnly,
    data: {
      type: 'column-drop',
      columnId: column.id
    }
  })

  useEffect(() => {
    if (externalCreateTrigger > prevTriggerRef.current) {
      prevTriggerRef.current = externalCreateTrigger
      setIsCreatingCard(true)
      setNewCardTitle('')
      setTimeout(() => {
        newCardTextareaRef.current?.focus()
      }, 0)
    }
  }, [externalCreateTrigger])

  useEffect(() => {
    if (isRenaming) {
      setRenameValue(column.title)
      setTimeout(() => {
        renameInputRef.current?.focus()
        renameInputRef.current?.select()
      }, 0)
    }
  }, [isRenaming, column.title])

  useEffect(() => {
    if (isCreatingCard) {
      newCardTextareaRef.current?.focus()
    }
  }, [isCreatingCard])

  const commitRename = (): void => {
    const trimmed = renameValue.trim().slice(0, 40)
    setIsRenaming(false)
    if (trimmed && trimmed !== column.title) {
      onRenameColumn(column.id, trimmed)
    } else {
      setRenameValue(column.title)
    }
  }

  const handleCreateCardSubmit = (keepOpen: boolean): void => {
    const trimmed = newCardTitle.trim()
    if (!trimmed) {
      setIsCreatingCard(false)
      setNewCardTitle('')
      return
    }
    onCreateCard(column.id, trimmed)
    if (keepOpen) {
      setNewCardTitle('')
      setTimeout(() => {
        newCardTextareaRef.current?.focus()
      }, 0)
    } else {
      setIsCreatingCard(false)
      setNewCardTitle('')
    }
  }

  const colorMeta = getColumnColorMeta(column.color)
  const visibleItems =
    isFinalColumn && !showAllCompleted && items.length > 5 ? items.slice(0, 5) : items
  const sortableCardIds = useMemoIds(visibleItems)

  return (
    <div
      className={`relative flex ${
        headerOnly ? 'h-auto' : 'h-full'
      } min-w-[240px] w-[272px] flex-1 max-w-[310px] shrink-0`}
    >
      {showColDropBefore && (
        <div className="kanban-col-drop-line mr-[3px] my-1 shrink-0" aria-hidden="true" />
      )}

      <section
        ref={setColSortableRef}
        aria-label={`Coluna ${column.title}`}
        className={`group/col flex-1 flex flex-col min-w-0 min-h-0 ${
          headerOnly ? 'h-auto pb-0' : 'h-full pb-[8px]'
        } rounded-[10px] px-[4px] transition-colors ${
          isDropTarget
            ? 'bg-[var(--accent-tint)] ring-1 ring-inset ring-[var(--accent-ring)]'
            : ''
        } ${isColumnGhost ? 'opacity-40' : ''}`}
      >
        {/* Column Header */}
        <div
          ref={headerRef}
          className="flex items-center gap-[7px] px-[2px] h-[34px] text-[12.5px] text-[var(--muted)] font-medium shrink-0"
        >
          <div
            {...(!isRenaming && !readOnly ? colAttributes : {})}
            {...(!isRenaming && !readOnly
              ? (colListeners as React.HTMLAttributes<HTMLDivElement>)
              : {})}
            aria-label={`Coluna ${column.title}`}
            className={`flex items-center gap-[7px] min-w-0 flex-1 h-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-[6px] ${
              !isRenaming && !readOnly ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
          >
            {column.emoji && <i className="emo text-[13px] shrink-0">{column.emoji}</i>}

            {isRenaming ? (
              <input
                ref={renameInputRef}
                type="text"
                maxLength={40}
                value={renameValue}
                aria-label="Renomear coluna"
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitRename()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setIsRenaming(false)
                    setRenameValue(column.title)
                  }
                }}
                className="h-[24px] px-[7px] rounded-[5px] bg-[var(--field)] border border-[var(--accent-focus)] ring-2 ring-[var(--accent-ring)] text-[12.5px] font-medium text-[var(--text)] focus:outline-none min-w-0 w-[140px]"
              />
            ) : (
              <span
                onDoubleClick={() => {
                  if (!readOnly) {
                    setIsRenaming(true)
                  }
                }}
                title={readOnly ? 'Selecione um projeto para editar' : 'Duplo clique para renomear'}
                style={{
                  background: colorMeta.pillBg,
                  color: colorMeta.pillText
                }}
                className="text-[12.5px] font-medium px-[7px] py-[1px] rounded-[5px] whitespace-nowrap truncate max-w-[165px]"
              >
                {column.title}
              </span>
            )}

            <span className="text-[11.5px] text-[var(--faint)] font-normal shrink-0">
              {items.length}
            </span>

            {column.role === 'running' && (
              <span
                title="Papel: Em execução"
                aria-label="Papel: Em execução"
                className="text-[var(--faint)] inline-flex items-center shrink-0"
              >
                <Cog className="w-[12.5px] h-[12.5px]" />
              </span>
            )}

            {column.role === 'review' && (
              <span
                title="Papel: Revisão"
                aria-label="Papel: Revisão"
                className="text-[var(--faint)] inline-flex items-center shrink-0"
              >
                <Eye className="w-[12.5px] h-[12.5px]" />
              </span>
            )}
          </div>

          {/* ⋯ button */}
          <div className="ml-auto flex gap-[2px] shrink-0">
            <MoreButton
              ref={moreBtnRef}
              disabled={readOnly}
              onPointerDown={(e) => e.stopPropagation()}
              title={
                readOnly
                  ? 'Selecione um projeto para editar'
                  : `Opções da coluna ${column.title}`
              }
              aria-label={`Opções da coluna ${column.title}`}
              active={menuOpen}
              onClick={(e) => {
                e.stopPropagation()
                if (readOnly) return
                const rect = e.currentTarget.getBoundingClientRect()
                setAnchorRect(rect)
                setMenuOpen((prev) => !prev)
              }}
              className={
                menuOpen
                  ? 'opacity-100'
                  : readOnly
                    ? 'opacity-0 group-hover/col:opacity-40 cursor-not-allowed'
                    : 'opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100 cursor-pointer'
              }
            />
          </div>
        </div>

        {/* Cards List */}
        {(!headerOnly || isCreatingCard) && (
          <div
            ref={setDroppableListRef}
            className="flex-1 overflow-y-auto min-h-[48px] flex flex-col gap-[8px] mt-[6px] pr-[1px]"
          >
            <SortableContext items={sortableCardIds} strategy={verticalListSortingStrategy}>
              {visibleItems.map((item) => {
                const isCardGhost = activeDragCardId === item.card.id
                const showBefore =
                  dropOverCardId === item.card.id &&
                  dropPosition === 'before' &&
                  activeDragCardId !== item.card.id
                const showAfter =
                  dropOverCardId === item.card.id &&
                  dropPosition === 'after' &&
                  activeDragCardId !== item.card.id

                return (
                  <SortableCardItem
                    key={item.card.id}
                    item={item}
                    columnId={column.id}
                    readOnly={readOnly}
                    showProjectTag={showProjectTag}
                    isFinalColumn={isFinalColumn}
                    isSelected={selectedCardId === item.card.id}
                    isGhost={isCardGhost}
                    showDropBefore={showBefore}
                    showDropAfter={showAfter}
                    now={now}
                    agents={agents}
                    customAgents={customAgents}
                    defaultAgentId={defaultAgentId}
                    onOpenCard={onOpenCard}
                    onRunCard={onRunCard}
                    onOpenChat={onOpenChat}
                    onDeleteCard={onDeleteCard}
                  />
                )
              })}
            </SortableContext>

            {/* Drop indicator when targeting an empty column */}
            {isDropTarget && visibleItems.length === 0 && activeDragCardId && (
              <div className="kanban-drop-line my-1" aria-hidden="true" />
            )}

            {/* Inline Create Card Textarea */}
            {isCreatingCard && !readOnly && (
              <div className="rounded-[8px] bg-[var(--raise)] border border-[var(--accent-focus)] ring-2 ring-[var(--accent-ring)] p-[10px] flex flex-col gap-1.5">
                <textarea
                  ref={newCardTextareaRef}
                  rows={2}
                  value={newCardTitle}
                  placeholder="Título da tarefa…"
                  aria-label={`Nova tarefa em ${column.title}`}
                  onChange={(e) => setNewCardTitle(e.target.value)}
                  onBlur={() => handleCreateCardSubmit(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleCreateCardSubmit(true)
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setIsCreatingCard(false)
                      setNewCardTitle('')
                    }
                  }}
                  className="w-full bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--faint)] resize-none focus:outline-none leading-[1.4]"
                />
                <div className="text-[10.5px] text-[var(--faint)] flex items-center justify-between">
                  <span>Enter cria · Esc cancela</span>
                </div>
              </div>
            )}

            {/* Footer links in column */}
            {!isFinalColumn && !isCreatingCard && !readOnly && (
              <button
                type="button"
                onClick={() => {
                  setIsCreatingCard(true)
                  setNewCardTitle('')
                }}
                className="flex items-center gap-[7px] px-[8px] py-[7px] text-[12px] text-[var(--faint)] hover:text-[var(--muted)] rounded-[7px] hover:bg-[var(--hover)] transition-colors text-left cursor-pointer"
              >
                <svg
                  className="w-[12px] h-[12px] stroke-current fill-none stroke-[1.6] shrink-0"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Adicionar tarefa</span>
              </button>
            )}

            {isFinalColumn && items.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAllCompleted((prev) => !prev)}
                className="flex items-center gap-[7px] px-[8px] py-[7px] text-[12px] text-[var(--faint)] hover:text-[var(--muted)] rounded-[7px] hover:bg-[var(--hover)] transition-colors text-left cursor-pointer"
              >
                <span>
                  {showAllCompleted && items.length > 5
                    ? 'Mostrar menos'
                    : 'Ver todas as concluídas'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Column Menu Popover */}
        {menuOpen && (
          <ColumnMenu
            column={column}
            colIndex={colIndex}
            totalColumns={totalColumns}
            anchorRect={anchorRect}
            onRename={() => setIsRenaming(true)}
            onChangeEmoji={() => {
              const rect =
                headerRef.current?.getBoundingClientRect() ||
                moreBtnRef.current?.getBoundingClientRect() ||
                null
              setEmojiAnchorRect(rect)
              setMenuOpen(false)
              setEmojiPickerOpen(true)
            }}
            onChangeColor={(color) => onChangeColumnColor(column.id, color)}
            onChangeRole={(role) => onChangeColumnRole(column.id, role)}
            onMoveLeft={() => onMoveColumnLeft(column.id)}
            onMoveRight={() => onMoveColumnRight(column.id)}
            onDelete={() => onRequestDeleteColumn(column)}
            onClose={() => setMenuOpen(false)}
          />
        )}

        {/* Column Emoji Picker Popover */}
        {emojiPickerOpen && (
          <EmojiPicker
            anchorRect={emojiAnchorRect}
            onSelect={(emoji) => onChangeColumnEmoji(column.id, emoji)}
            onRemove={() => onChangeColumnEmoji(column.id, undefined)}
            onClose={() => setEmojiPickerOpen(false)}
          />
        )}
      </section>

      {showColDropAfter && (
        <div className="kanban-col-drop-line ml-[3px] my-1 shrink-0" aria-hidden="true" />
      )}
    </div>
  )
}

function useMemoIds(items: CardWithProject[]): string[] {
  return items.map((i) => i.card.id)
}
