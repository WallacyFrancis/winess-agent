import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Announcements,
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates
} from '@dnd-kit/sortable'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  ChatSession,
  CliModelsCacheMap,
  KanbanCard as KanbanCardType,
  KanbanColumn as KanbanColumnType,
  KanbanColumnColor,
  KanbanColumnRole,
  Project,
  WinessConfig
} from '../../types'
import { ToastVariant } from '../Toast'
import { sortProjects } from '../../utils/projects'
import { resolveFallbackAgentId } from '../../../../shared/agents'
import {
  assignColumnRole,
  createCardInColumn,
  getBoardCounts,
  getColumnColorMeta,
  getColumnRoleLabel,
  moveCardToColumnEnd
} from './kanbanUtils'
import { getCachedKanbanBoard, useKanbanBoard } from './useKanbanBoard'
import { useNow } from './useNow'
import { CardWithProject, KanbanColumn } from './KanbanColumn'
import { KanbanCard } from './KanbanCard'
import { KanbanCardDrawer } from './KanbanCardDrawer'
import { DeleteColumnModal } from './DeleteColumnModal'
import { ConfirmDeleteRunningModal } from './ConfirmDeleteRunningModal'
import { KanbanProjectSelector } from './KanbanProjectSelector'
import { useShortcut, useShortcutsConfig } from '../shortcuts/useShortcut'
import {
  formatAcceleratorText,
  isActionDisabledBySingleKeyToggle,
  resolveEffectiveAccelerator
} from '../shortcuts/shortcutsUtils'

export interface KanbanViewProps {
  projects: Project[]
  activeProjectId?: string
  allProjectsMode: boolean
  /** Pedido externo (clique na notificação) para abrir o drawer de um cartão. */
  focusCardRequest?: { projectId: string; cardId: string; nonce: number } | null
  onFocusCardHandled?: () => void
  onSetAllProjectsMode: (all: boolean) => void
  onSelectProject: (projectId: string) => void
  onAddProject: () => void
  config: WinessConfig | null
  agents: AgentInfo[]
  customAgents?: AgentProfile[]
  modelsCache?: CliModelsCacheMap
  onRefreshModels?: (agentId?: AgentId) => Promise<void> | void
  sessions: ChatSession[]
  onSelectProjectChat: (projectId: string, chatId: string) => void
  onOpenOrCreateCardChat?: (card: KanbanCardType, projectId: string) => void
  onSelectAgent?: (agentId: AgentId, modelId?: string) => void
  onRunCardWithAgent?: (card: KanbanCardType, projectId: string) => void
  onStopCardAgent?: (card: KanbanCardType, projectId: string) => void | Promise<void>
  onUnlinkCardChat?: (cardId: string, projectId: string) => void
  onSendCardAdjustment?: (card: KanbanCardType, projectId: string, text: string) => void
  onToast: (
    message: string,
    variant?: ToastVariant,
    actionLabel?: string,
    onAction?: () => void
  ) => void
}

export const KanbanView: React.FC<KanbanViewProps> = ({
  projects,
  activeProjectId,
  allProjectsMode,
  focusCardRequest,
  onFocusCardHandled,
  onSetAllProjectsMode,
  onSelectProject,
  onAddProject,
  config,
  agents,
  customAgents = [],
  modelsCache,
  onRefreshModels,
  sessions,
  onSelectProjectChat,
  onOpenOrCreateCardChat,
  onSelectAgent,
  onRunCardWithAgent,
  onStopCardAgent,
  onUnlinkCardChat,
  onSendCardAdjustment,
  onToast
}) => {
  const now = useNow(30000)

  const sortedProjects = useMemo(
    () => sortProjects(projects, activeProjectId),
    [projects, activeProjectId]
  )

  const effectiveProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0] || null,
    [projects, activeProjectId]
  )

  const allProjectIds = useMemo(() => projects.map((p) => p.id), [projects])

  const { board, allBoards, updateBoard, updateProjectBoard } = useKanbanBoard(
    effectiveProject?.id,
    allProjectIds
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [firstColCreateTrigger, setFirstColCreateTrigger] = useState(0)
  const [isAddingColumn, setIsAddingColumn] = useState(false)
  const [newColumnTitle, setNewColumnTitle] = useState('')
  const [columnToDelete, setColumnToDelete] = useState<KanbanColumnType | null>(null)
  const [selectedCardRef, setSelectedCardRef] = useState<{
    cardId: string
    projectId: string
  } | null>(null)
  const [cardToDelete, setCardToDelete] = useState<{
    card: KanbanCardType
    projectId: string
  } | null>(null)

  useEffect(() => {
    if (!focusCardRequest) return
    setSelectedCardRef({
      cardId: focusCardRequest.cardId,
      projectId: focusCardRequest.projectId
    })
    onFocusCardHandled?.()
  }, [focusCardRequest?.nonce])

  // Drag & Drop state
  const [activeDragCardId, setActiveDragCardId] = useState<string | null>(null)
  const [activeDragColumnId, setActiveDragColumnId] = useState<string | null>(null)
  const [dropTargetColId, setDropTargetColId] = useState<string | null>(null)
  const [dropOverCardId, setDropOverCardId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<'before' | 'after' | null>(null)
  const [colDropTarget, setColDropTarget] = useState<{
    columnId: string
    position: 'before' | 'after'
  } | null>(null)

  const dropStateRef = useRef<{
    targetColId: string | null
    overCardId: string | null
    position: 'before' | 'after' | null
    colTargetId: string | null
  }>({
    targetColId: null,
    overCardId: null,
    position: null,
    colTargetId: null
  })

  const searchInputRef = useRef<HTMLInputElement>(null)
  const newColInputRef = useRef<HTMLInputElement>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6
      }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter']
      }
    })
  )

  useEffect(() => {
    if (isAddingColumn) {
      setTimeout(() => {
        newColInputRef.current?.focus()
      }, 0)
    }
  }, [isAddingColumn])

  // Keyboard shortcuts: search ('/') and new task ('N'), configurable via registry
  const { settings: shortcutsSettings } = useShortcutsConfig()
  const searchHintText = useMemo(() => {
    if (isActionDisabledBySingleKeyToggle('kanban.search', shortcutsSettings)) {
      return null
    }
    const effective = resolveEffectiveAccelerator('kanban.search', shortcutsSettings)
    return effective ? formatAcceleratorText(effective) : null
  }, [shortcutsSettings])

  useShortcut('kanban.search', (e) => {
    e.preventDefault()
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  })

  useShortcut(
    'kanban.newTask',
    (e) => {
      e.preventDefault()
      if (allProjectsMode && effectiveProject) {
        onSetAllProjectsMode(false)
      }
      setFirstColCreateTrigger((prev) => prev + 1)
    },
    { enabled: !columnToDelete && !selectedCardRef }
  )

  const defaultAgentId: AgentId = resolveFallbackAgentId(config, agents)

  // Compute counts for header subtitle
  const headerCounts = useMemo(() => {
    if (allProjectsMode) {
      let open = 0
      let done = 0
      for (const proj of projects) {
        const b = allBoards[proj.id]
        if (b) {
          const c = getBoardCounts(b)
          open += c.open
          done += c.done
        }
      }
      return { open, done }
    }
    return getBoardCounts(board)
  }, [allProjectsMode, projects, allBoards, board])

  const totalBoardCards = headerCounts.open + headerCounts.done

  // Build columns & filtered card items
  const displayColumns = useMemo((): Array<{
    column: KanbanColumnType
    items: CardWithProject[]
  }> => {
    const q = searchQuery.trim().toLowerCase()
    const matchesQuery = (card: KanbanCardType): boolean => {
      if (!q) return true
      if (card.title.toLowerCase().includes(q)) return true
      if (card.description && card.description.toLowerCase().includes(q)) return true
      if (card.labels.some((l) => l.toLowerCase().includes(q))) return true
      return false
    }

    if (!allProjectsMode) {
      if (!board || !effectiveProject) return []
      return board.columns.map((col) => {
        const items: CardWithProject[] = []
        for (const cid of col.cardIds) {
          const card = board.cards[cid]
          if (card && matchesQuery(card)) {
            items.push({
              card,
              projectId: effectiveProject.id,
              projectName: effectiveProject.name
            })
          }
        }
        return { column: col, items }
      })
    }

    // "Todos os projetos" mode: group by column title in active project's column order
    const baseColumns = board?.columns || []
    const orderedProjects = effectiveProject
      ? [effectiveProject, ...projects.filter((p) => p.id !== effectiveProject.id)]
      : projects

    return baseColumns.map((baseCol, colIdx) => {
      const normalizedTitle = baseCol.title.trim().toLowerCase()
      const items: CardWithProject[] = []

      for (const proj of orderedProjects) {
        const pBoard = allBoards[proj.id]
        if (!pBoard) continue
        const matchingCol =
          pBoard.columns.find((c) => c.title.trim().toLowerCase() === normalizedTitle) ||
          pBoard.columns[colIdx]
        if (!matchingCol) continue

        for (const cid of matchingCol.cardIds) {
          const card = pBoard.cards[cid]
          if (card && matchesQuery(card)) {
            items.push({
              card,
              projectId: proj.id,
              projectName: proj.name
            })
          }
        }
      }

      return {
        column: {
          ...baseCol,
          cardIds: items.map((i) => i.card.id)
        },
        items
      }
    })
  }, [allProjectsMode, board, effectiveProject, projects, allBoards, searchQuery])

  const collisionDetection: CollisionDetection = useCallback((args) => {
    const pointerCollisions = pointerWithin(args)
    if (pointerCollisions.length > 0) {
      return pointerCollisions
    }
    return rectIntersection(args)
  }, [])

  // DnD handlers
  const resetDragState = (): void => {
    setActiveDragCardId(null)
    setActiveDragColumnId(null)
    setDropTargetColId(null)
    setDropOverCardId(null)
    setDropPosition(null)
    setColDropTarget(null)
    dropStateRef.current = {
      targetColId: null,
      overCardId: null,
      position: null,
      colTargetId: null
    }
  }

  const handleDragStart = (event: DragStartEvent): void => {
    if (allProjectsMode) return
    const data = event.active.data.current
    if (data?.type === 'column') {
      setActiveDragColumnId(String(event.active.id))
    } else if (data?.type === 'card') {
      const cid = String(event.active.id)
      setActiveDragCardId(cid)
      if (data.columnId) {
        const colId = String(data.columnId)
        setDropTargetColId(colId)
        dropStateRef.current.targetColId = colId
      }
    }
  }

  const handleDragOver = (event: DragOverEvent): void => {
    if (allProjectsMode || !board) return
    const { active, over } = event
    if (!over) {
      setDropTargetColId(null)
      setDropOverCardId(null)
      setDropPosition(null)
      setColDropTarget(null)
      dropStateRef.current.targetColId = null
      dropStateRef.current.overCardId = null
      dropStateRef.current.position = null
      dropStateRef.current.colTargetId = null
      return
    }

    const activeData = active.data.current
    const overData = over.data.current

    if (activeData?.type === 'column') {
      const activeColId = String(active.id)
      let targetColId = ''
      if (overData?.type === 'column') {
        targetColId = String(over.id)
      } else if (overData?.columnId) {
        targetColId = String(overData.columnId)
      }
      if (!targetColId || targetColId === activeColId) {
        setColDropTarget(null)
        dropStateRef.current.colTargetId = null
        return
      }
      const oldIdx = board.columns.findIndex((c) => c.id === activeColId)
      const newIdx = board.columns.findIndex((c) => c.id === targetColId)
      if (oldIdx < 0 || newIdx < 0) {
        setColDropTarget(null)
        dropStateRef.current.colTargetId = null
        return
      }
      dropStateRef.current.colTargetId = targetColId
      setColDropTarget({
        columnId: targetColId,
        position: oldIdx < newIdx ? 'after' : 'before'
      })
      return
    }

    if (activeData?.type === 'card') {
      const dragCardId = String(active.id)
      const sourceCol = board.columns.find((c) => c.cardIds.includes(dragCardId))
      if (!sourceCol) return

      if (overData?.type === 'card') {
        const overCardId = String(over.id)
        const targetColId = String(overData.columnId)
        setDropTargetColId(targetColId)
        dropStateRef.current.targetColId = targetColId

        if (overCardId === dragCardId) {
          setDropOverCardId(null)
          setDropPosition(null)
          dropStateRef.current.overCardId = null
          dropStateRef.current.position = null
          return
        }

        const targetCol = board.columns.find((c) => c.id === targetColId)
        if (!targetCol) return

        const overIdx = targetCol.cardIds.indexOf(overCardId)
        if (sourceCol.id === targetColId) {
          const activeIdx = sourceCol.cardIds.indexOf(dragCardId)
          const pos: 'before' | 'after' = activeIdx < overIdx ? 'after' : 'before'
          setDropOverCardId(overCardId)
          setDropPosition(pos)
          dropStateRef.current.overCardId = overCardId
          dropStateRef.current.position = pos
        } else {
          const activeTranslated = active.rect.current.translated
          const overRect = over.rect
          let pos: 'before' | 'after' = 'before'
          if (activeTranslated && overRect) {
            const activeCenterY = activeTranslated.top + activeTranslated.height / 2
            const overCenterY = overRect.top + overRect.height / 2
            pos = activeCenterY > overCenterY ? 'after' : 'before'
          }
          setDropOverCardId(overCardId)
          setDropPosition(pos)
          dropStateRef.current.overCardId = overCardId
          dropStateRef.current.position = pos
        }
        return
      }

      const targetColId =
        overData?.type === 'column-drop'
          ? String(overData.columnId)
          : overData?.type === 'column'
            ? String(over.id)
            : null

      if (targetColId) {
        setDropTargetColId(targetColId)
        dropStateRef.current.targetColId = targetColId
        const targetCol = board.columns.find((c) => c.id === targetColId)
        const remainingIds = (targetCol?.cardIds || []).filter((id) => id !== dragCardId)
        if (remainingIds.length > 0) {
          const lastId = remainingIds[remainingIds.length - 1]
          setDropOverCardId(lastId)
          setDropPosition('after')
          dropStateRef.current.overCardId = lastId
          dropStateRef.current.position = 'after'
        } else {
          setDropOverCardId(null)
          setDropPosition(null)
          dropStateRef.current.overCardId = null
          dropStateRef.current.position = null
        }
      }
    }
  }

  const handleDragEnd = (event: DragEndEvent): void => {
    if (allProjectsMode || !board) {
      resetDragState()
      return
    }

    const { active, over } = event
    const activeData = active.data.current
    const overData = over?.data.current

    if (activeData?.type === 'column') {
      const activeColId = String(active.id)
      const targetColId =
        dropStateRef.current.colTargetId ||
        colDropTarget?.columnId ||
        (overData?.type === 'column'
          ? String(over?.id)
          : overData?.columnId
            ? String(overData.columnId)
            : '')

      resetDragState()
      if (!targetColId || activeColId === targetColId) return

      updateBoard(
        (prev) => {
          const oldIdx = prev.columns.findIndex((c) => c.id === activeColId)
          const newIdx = prev.columns.findIndex((c) => c.id === targetColId)
          if (oldIdx < 0 || newIdx < 0 || oldIdx === newIdx) return prev
          return {
            ...prev,
            columns: arrayMove(prev.columns, oldIdx, newIdx)
          }
        },
        { immediate: true }
      )
      return
    }

    if (activeData?.type === 'card') {
      const dragCardId = String(active.id)
      const resolvedOverCardId =
        dropStateRef.current.overCardId ||
        dropOverCardId ||
        (overData?.type === 'card' ? String(over?.id) : null)
      const targetColId =
        (overData?.columnId
          ? String(overData.columnId)
          : overData?.type === 'column'
            ? String(over?.id)
            : null) ||
        dropStateRef.current.targetColId ||
        dropTargetColId
      const targetDropPos = dropStateRef.current.position || dropPosition

      resetDragState()
      if (!targetColId) return

      updateBoard(
        (prev) => {
          const sourceCol = prev.columns.find((c) => c.cardIds.includes(dragCardId))
          const destCol = prev.columns.find((c) => c.id === targetColId)
          if (!sourceCol || !destCol) return prev

          // Same column reorder
          if (sourceCol.id === destCol.id) {
            if (!resolvedOverCardId || resolvedOverCardId === dragCardId) return prev
            const oldIndex = sourceCol.cardIds.indexOf(dragCardId)
            const overIndex = sourceCol.cardIds.indexOf(resolvedOverCardId)
            if (oldIndex < 0 || overIndex < 0 || oldIndex === overIndex) return prev
            const reordered = arrayMove(sourceCol.cardIds, oldIndex, overIndex)
            return {
              ...prev,
              columns: prev.columns.map((c) =>
                c.id === sourceCol.id ? { ...c, cardIds: reordered } : c
              )
            }
          }

          // Cross-column move (does NOT modify agentStatus per PRD §5)
          const nextDestIds = destCol.cardIds.filter((id) => id !== dragCardId)
          if (resolvedOverCardId && nextDestIds.includes(resolvedOverCardId)) {
            const overIdx = nextDestIds.indexOf(resolvedOverCardId)
            const insertIdx = targetDropPos === 'after' ? overIdx + 1 : overIdx
            nextDestIds.splice(insertIdx, 0, dragCardId)
          } else {
            nextDestIds.push(dragCardId)
          }

          return {
            ...prev,
            columns: prev.columns.map((c) => {
              if (c.id === sourceCol.id) {
                return {
                  ...c,
                  cardIds: c.cardIds.filter((id) => id !== dragCardId)
                }
              }
              if (c.id === destCol.id) {
                return {
                  ...c,
                  cardIds: nextDestIds
                }
              }
              return c
            })
          }
        },
        { immediate: true }
      )
      return
    }

    resetDragState()
  }

  const announcements: Announcements = useMemo(
    () => ({
      onDragStart({ active }) {
        const data = active.data.current
        if (data?.type === 'column') {
          return `Coluna ${data.column?.title || active.id} selecionada para mover.`
        }
        return `Tarefa ${data?.card?.title || active.id} selecionada para mover.`
      },
      onDragOver({ active, over }) {
        if (!over) return
        const activeData = active.data.current
        const overData = over.data.current
        if (activeData?.type === 'column') {
          return `Movendo coluna ${activeData.column?.title || active.id} sobre ${overData?.column?.title || over.id}.`
        }
        const colTitle =
          board?.columns.find((c) => c.id === (overData?.columnId || over.id))?.title || ''
        return `Movendo tarefa ${activeData?.card?.title || active.id}${colTitle ? ` para a coluna ${colTitle}` : ''}.`
      },
      onDragEnd({ active, over }) {
        const activeData = active.data.current
        if (!over) return 'Movimentação concluída.'
        if (activeData?.type === 'column') {
          return `Coluna ${activeData.column?.title || active.id} reposicionada.`
        }
        return `Tarefa ${activeData?.card?.title || active.id} solta.`
      },
      onDragCancel({ active }) {
        const activeData = active.data.current
        return `Movimentação de ${activeData?.card?.title || activeData?.column?.title || active.id} cancelada.`
      }
    }),
    [board?.columns]
  )

  // Column handlers
  const handleRenameColumn = (columnId: string, newTitle: string): void => {
    updateBoard(
      (prev) => ({
        ...prev,
        columns: prev.columns.map((col) =>
          col.id === columnId ? { ...col, title: newTitle } : col
        )
      }),
      { immediate: true }
    )
  }

  const handleChangeColumnEmoji = (columnId: string, emoji?: string): void => {
    updateBoard(
      (prev) => ({
        ...prev,
        columns: prev.columns.map((col) => {
          if (col.id !== columnId) return col
          const next = { ...col }
          if (emoji) {
            next.emoji = emoji
          } else {
            delete next.emoji
          }
          return next
        })
      }),
      { immediate: true }
    )
  }

  const handleChangeColumnColor = (columnId: string, color: KanbanColumnColor): void => {
    updateBoard(
      (prev) => ({
        ...prev,
        columns: prev.columns.map((col) =>
          col.id === columnId ? { ...col, color } : col
        )
      }),
      { immediate: true }
    )
  }

  const handleChangeColumnRole = (columnId: string, role?: KanbanColumnRole): void => {
    if (!board) return
    const result = assignColumnRole(board, columnId, role)
    updateBoard(result.board, { immediate: true })
    if (role && result.movedFromColumnTitle && result.targetColumnTitle) {
      const roleLabel = getColumnRoleLabel(role)
      onToast(
        `Papel '${roleLabel}' movido de '${result.movedFromColumnTitle}' para '${result.targetColumnTitle}'`,
        'info'
      )
    }
  }

  const handleMoveColumnLeft = (columnId: string): void => {
    updateBoard(
      (prev) => {
        const idx = prev.columns.findIndex((c) => c.id === columnId)
        if (idx <= 0) return prev
        const cols = [...prev.columns]
        const [moved] = cols.splice(idx, 1)
        cols.splice(idx - 1, 0, moved)
        return { ...prev, columns: cols }
      },
      { immediate: true }
    )
  }

  const handleMoveColumnRight = (columnId: string): void => {
    updateBoard(
      (prev) => {
        const idx = prev.columns.findIndex((c) => c.id === columnId)
        if (idx < 0 || idx >= prev.columns.length - 1) return prev
        const cols = [...prev.columns]
        const [moved] = cols.splice(idx, 1)
        cols.splice(idx + 1, 0, moved)
        return { ...prev, columns: cols }
      },
      { immediate: true }
    )
  }

  const handleRequestDeleteColumn = (col: KanbanColumnType): void => {
    if (!board || board.columns.length <= 1) return

    const validCards = col.cardIds.filter((id) => Boolean(board.cards[id]))
    if (validCards.length === 0) {
      const deletedIndex = board.columns.findIndex((c) => c.id === col.id)
      const deletedColSnapshot: KanbanColumnType = { ...col }

      updateBoard(
        (prev) => ({
          ...prev,
          columns: prev.columns.filter((c) => c.id !== col.id)
        }),
        { immediate: true }
      )

      onToast(
        `Coluna '${col.title}' excluída`,
        'default',
        'Desfazer',
        () => {
          updateBoard(
            (prev) => {
              if (prev.columns.some((c) => c.id === deletedColSnapshot.id)) return prev
              let cols = [...prev.columns]
              if (deletedColSnapshot.role) {
                cols = cols.map((c) => {
                  if (c.role === deletedColSnapshot.role) {
                    const copy = { ...c }
                    delete copy.role
                    return copy
                  }
                  return c
                })
              }
              const insertAt = Math.min(Math.max(0, deletedIndex), cols.length)
              cols.splice(insertAt, 0, deletedColSnapshot)
              return { ...prev, columns: cols }
            },
            { immediate: true }
          )
        }
      )
    } else {
      setColumnToDelete(col)
    }
  }

  const handleConfirmDeleteColumnWithCards = (targetColumnId: string): void => {
    if (!columnToDelete) return
    const colToRemove = columnToDelete
    setColumnToDelete(null)

    updateBoard(
      (prev) => {
        const sourceCol = prev.columns.find((c) => c.id === colToRemove.id)
        if (!sourceCol) return prev
        const cardsToMove = sourceCol.cardIds.filter((id) => Boolean(prev.cards[id]))

        const nextColumns = prev.columns
          .filter((c) => c.id !== colToRemove.id)
          .map((c) =>
            c.id === targetColumnId
              ? { ...c, cardIds: [...c.cardIds, ...cardsToMove] }
              : c
          )

        return {
          ...prev,
          columns: nextColumns
        }
      },
      { immediate: true }
    )
  }

  const handleCommitAddColumn = (): void => {
    const trimmed = newColumnTitle.trim().slice(0, 40)
    setIsAddingColumn(false)
    setNewColumnTitle('')
    if (!trimmed) return

    const newCol: KanbanColumnType = {
      id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      color: 'default',
      cardIds: []
    }

    updateBoard(
      (prev) => {
        if (prev.columns.length === 0) {
          return {
            ...prev,
            columns: [newCol]
          }
        }
        const insertIndex = prev.columns.length - 1
        return {
          ...prev,
          columns: [
            ...prev.columns.slice(0, insertIndex),
            newCol,
            ...prev.columns.slice(insertIndex)
          ]
        }
      },
      { immediate: true }
    )
  }

  // Card handlers
  const handleCreateCard = (columnId: string, title: string): KanbanCardType | void => {
    if (!board) return
    const { board: nextBoard, card } = createCardInColumn(board, columnId, {
      title,
      agentId: defaultAgentId
    })
    updateBoard(nextBoard, { immediate: true })
    return card
  }

  const performDeleteCard = (
    cardToRemove: KanbanCardType,
    targetProjectId: string,
    opts: { wasRunning?: boolean } = {}
  ): void => {
    const current = getCachedKanbanBoard(targetProjectId)
    const latest = current?.cards[cardToRemove.id] || cardToRemove
    let columnId: string | null = null
    let index = -1
    if (current) {
      for (const col of current.columns) {
        const idx = col.cardIds.indexOf(cardToRemove.id)
        if (idx !== -1) {
          columnId = col.id
          index = idx
          break
        }
      }
    }
    const snapshot: KanbanCardType = opts.wasRunning
      ? {
          ...latest,
          linkedSessionId: undefined,
          agentStatus: 'idle',
          lastRequestId: undefined,
          updatedAt: new Date().toISOString()
        }
      : { ...latest }

    updateProjectBoard(
      targetProjectId,
      (prev) => {
        const nextCards = { ...prev.cards }
        delete nextCards[cardToRemove.id]
        return {
          ...prev,
          cards: nextCards,
          columns: prev.columns.map((col) => ({
            ...col,
            cardIds: col.cardIds.filter((id) => id !== cardToRemove.id)
          }))
        }
      },
      { immediate: true }
    )
    if (selectedCardRef?.cardId === cardToRemove.id) {
      setSelectedCardRef(null)
    }

    onToast('Tarefa excluída', 'default', 'Desfazer', () => {
      updateProjectBoard(
        targetProjectId,
        (prev) => {
          if (prev.cards[snapshot.id]) return prev
          const targetCol =
            prev.columns.find((c) => c.id === columnId) || prev.columns[0]
          if (!targetCol) return prev
          return {
            ...prev,
            cards: { ...prev.cards, [snapshot.id]: snapshot },
            columns: prev.columns.map((col) => {
              if (col.id !== targetCol.id) return col
              const ids = [...col.cardIds]
              const at = index < 0 ? ids.length : Math.min(index, ids.length)
              ids.splice(at, 0, snapshot.id)
              return { ...col, cardIds: ids }
            })
          }
        },
        { immediate: true }
      )
    })
  }

  const handleDeleteCard = (card: KanbanCardType, targetProjectId: string): void => {
    const latest = getCachedKanbanBoard(targetProjectId)?.cards[card.id] || card
    if (latest.agentStatus === 'running') {
      setCardToDelete({ card: latest, projectId: targetProjectId })
      return
    }
    performDeleteCard(latest, targetProjectId)
  }

  const handleConfirmDeleteRunningCard = async (): Promise<void> => {
    if (!cardToDelete) return
    const { card, projectId: targetProjectId } = cardToDelete
    setCardToDelete(null)
    try {
      await onStopCardAgent?.(card, targetProjectId)
    } catch (err) {
      console.error('[Winess Kanban] Failed to stop agent before delete:', err)
    }
    onUnlinkCardChat?.(card.id, targetProjectId)
    performDeleteCard(card, targetProjectId, { wasRunning: true })
  }

  const handleMoveCardToColumn = (
    card: KanbanCardType,
    targetProjectId: string,
    columnId: string
  ): void => {
    updateProjectBoard(
      targetProjectId,
      (prev) => moveCardToColumnEnd(prev, card.id, columnId),
      { immediate: true }
    )
  }

  const handleCopyCardLink = (card: KanbanCardType, targetProjectId: string): void => {
    const link = `winess://kanban/${targetProjectId}/${card.id}`
    const done = (): void => onToast('Link copiado', 'default')
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(done, () => onToast('Não foi possível copiar', 'error'))
    } else {
      onToast('Não foi possível copiar', 'error')
    }
  }

  const handleOpenChatForCard = (card: KanbanCardType, targetProjectId: string): void => {
    if (card.linkedSessionId) {
      onSelectProjectChat(targetProjectId, card.linkedSessionId)
    } else if (onOpenOrCreateCardChat) {
      onOpenOrCreateCardChat(card, targetProjectId)
    }
  }

  const handleDuplicateCard = (card: KanbanCardType, targetProjectId: string): void => {
    let duplicatedId = ''
    updateProjectBoard(
      targetProjectId,
      (prev) => {
        const nowIso = new Date().toISOString()
        const nextNum = prev.nextNumber || 1
        duplicatedId = `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        const copy: KanbanCardType = {
          ...card,
          id: duplicatedId,
          number: nextNum,
          title: `${card.title} (cópia)`,
          checklist: card.checklist.map((item) => ({
            ...item,
            id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          })),
          linkedSessionId: undefined,
          agentStatus: 'idle',
          agentStartedAt: undefined,
          agentFinishedAt: undefined,
          lastRequestId: undefined,
          lastError: undefined,
          createdAt: nowIso,
          updatedAt: nowIso
        }
        if (card.dueReminder) {
          copy.dueReminder = { ...card.dueReminder, armedAt: nowIso }
        }

        const columns = prev.columns.map((col) => {
          const idx = col.cardIds.indexOf(card.id)
          if (idx === -1) return col
          const nextIds = [...col.cardIds]
          nextIds.splice(idx + 1, 0, duplicatedId)
          return { ...col, cardIds: nextIds }
        })

        return {
          ...prev,
          columns,
          cards: {
            ...prev.cards,
            [duplicatedId]: copy
          },
          nextNumber: nextNum + 1
        }
      },
      { immediate: true }
    )
    if (duplicatedId) {
      setSelectedCardRef({ cardId: duplicatedId, projectId: targetProjectId })
    }
  }

  const handleApproveAndCompleteCard = (card: KanbanCardType, targetProjectId: string): void => {
    updateProjectBoard(
      targetProjectId,
      (prev) => {
        if (prev.columns.length === 0) return prev
        const lastCol = prev.columns[prev.columns.length - 1]
        const movedBoard = moveCardToColumnEnd(prev, card.id, lastCol.id)
        const existingCard = movedBoard.cards[card.id]
        if (!existingCard) return movedBoard
        return {
          ...movedBoard,
          cards: {
            ...movedBoard.cards,
            [card.id]: {
              ...existingCard,
              agentStatus: 'done',
              agentFinishedAt: existingCard.agentFinishedAt || new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }
          }
        }
      },
      { immediate: true }
    )
  }

  if (projects.length === 0) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center bg-[var(--bg)] text-center p-8 select-none">
        <div className="w-[44px] h-[44px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center text-[var(--muted)] mb-3">
          <svg
            className="w-[20px] h-[20px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 5v14M12 5v8M18 5v11" />
          </svg>
        </div>
        <h2 className="text-[14.5px] font-semibold text-[var(--text)]">
          Nenhum projeto cadastrado
        </h2>
        <p className="text-[12.5px] text-[var(--muted)] max-w-[340px] mt-1 mb-4">
          Adicione uma pasta de projeto para organizar tarefas em um quadro Kanban ligado aos seus
          agentes.
        </p>
        <button
          type="button"
          onClick={onAddProject}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
        >
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Adicionar projeto</span>
        </button>
      </main>
    )
  }

  const isBoardEmpty =
    !allProjectsMode &&
    totalBoardCards === 0 &&
    !searchQuery.trim() &&
    firstColCreateTrigger === 0

  const activeDragCard = activeDragCardId && board ? board.cards[activeDragCardId] : null
  const activeDragColumn =
    activeDragColumnId && board
      ? board.columns.find((c) => c.id === activeDragColumnId) || null
      : null
  const columnIds = displayColumns.map((d) => d.column.id)

  const drawerProject = selectedCardRef
    ? projects.find((p) => p.id === selectedCardRef.projectId) || effectiveProject
    : null
  const drawerBoard = selectedCardRef
    ? allBoards[selectedCardRef.projectId] ||
      (board?.projectId === selectedCardRef.projectId ? board : null)
    : null
  const drawerCard =
    selectedCardRef && drawerBoard ? drawerBoard.cards[selectedCardRef.cardId] || null : null

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--bg)] relative overflow-hidden select-none">
      {/* Board Header */}
      <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0">
        <div className="shrink-0">
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Kanban
          </h1>
          <div className="text-[12px] text-[var(--muted)] mt-[1px]">
            {totalBoardCards === 0 && !allProjectsMode
              ? 'Nenhuma tarefa ainda'
              : `${headerCounts.open} abertas · ${headerCounts.done} concluídas`}
          </div>
        </div>

        {/* Segmented Project Selector */}
        <KanbanProjectSelector
          projects={sortedProjects}
          selectedProjectId={effectiveProject?.id}
          allProjectsMode={allProjectsMode}
          onSelectAll={() => onSetAllProjectsMode(true)}
          onSelectProject={(projectId) => {
            onSetAllProjectsMode(false)
            onSelectProject(projectId)
          }}
        />

        {/* Search Field */}
        <div className="flex items-center gap-[7px] w-[200px] shrink-0 h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[var(--faint)] text-[12.5px] focus-within:border-[var(--accent)]">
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
            placeholder="Buscar tarefas"
            aria-label="Buscar tarefas"
            className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
          />
          {searchHintText && (
            <span className="ml-auto font-mono text-[10.5px] text-[var(--faint)]">
              {searchHintText}
            </span>
          )}
        </div>

        {/* + Nova tarefa Button */}
        <button
          type="button"
          onClick={() => {
            if (allProjectsMode) {
              onSetAllProjectsMode(false)
            }
            setFirstColCreateTrigger((prev) => prev + 1)
          }}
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
          <span>Nova tarefa</span>
        </button>
      </div>

      {/* Columns Row with Notion-like Drag & Drop */}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        accessibility={{ announcements }}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={resetDragState}
      >
        <div
          className={`${
            isBoardEmpty ? 'flex-none pb-0' : 'flex-1 min-h-0 pb-[20px]'
          } flex items-stretch gap-[7px] pt-[14px] px-[16px] overflow-x-auto overflow-y-hidden relative`}
        >
          <SortableContext items={columnIds} strategy={horizontalListSortingStrategy}>
            {displayColumns.map(({ column, items }, idx) => (
              <KanbanColumn
                key={column.id}
                column={column}
                colIndex={idx}
                totalColumns={displayColumns.length}
                items={items}
                isFinalColumn={idx === displayColumns.length - 1}
                headerOnly={isBoardEmpty}
                readOnly={allProjectsMode}
                showProjectTag={allProjectsMode}
                selectedCardId={selectedCardRef?.cardId}
                externalCreateTrigger={idx === 0 ? firstColCreateTrigger : 0}
                now={now}
                agents={agents}
                customAgents={customAgents}
                defaultAgentId={defaultAgentId}
                isDropTarget={Boolean(activeDragCardId && dropTargetColId === column.id)}
                isColumnGhost={activeDragColumnId === column.id}
                showColDropBefore={
                  colDropTarget?.columnId === column.id && colDropTarget.position === 'before'
                }
                showColDropAfter={
                  colDropTarget?.columnId === column.id && colDropTarget.position === 'after'
                }
                activeDragCardId={activeDragCardId}
                dropOverCardId={dropTargetColId === column.id ? dropOverCardId : null}
                dropPosition={dropTargetColId === column.id ? dropPosition : null}
                onRenameColumn={handleRenameColumn}
                onChangeColumnEmoji={handleChangeColumnEmoji}
                onChangeColumnColor={handleChangeColumnColor}
                onChangeColumnRole={handleChangeColumnRole}
                onMoveColumnLeft={handleMoveColumnLeft}
                onMoveColumnRight={handleMoveColumnRight}
                onRequestDeleteColumn={handleRequestDeleteColumn}
                onCreateCard={handleCreateCard}
                onOpenCard={(card, pid) => setSelectedCardRef({ cardId: card.id, projectId: pid })}
                onRunCard={(card, pid) => onRunCardWithAgent?.(card, pid)}
                onOpenChat={handleOpenChatForCard}
                onDeleteCard={handleDeleteCard}
              />
            ))}
          </SortableContext>

          {/* + Nova coluna */}
          <section className="w-[140px] min-w-[104px] shrink-0 pt-0 px-[4px]">
            {isAddingColumn && !allProjectsMode ? (
              <div>
                <div className="flex items-center gap-[6px] h-[32px] px-[7px] rounded-[7px] bg-[var(--field)] border border-[var(--accent-focus)] ring-2 ring-[var(--accent-ring)] text-[12.5px] mt-[1px]">
                  <input
                    ref={newColInputRef}
                    type="text"
                    maxLength={40}
                    value={newColumnTitle}
                    placeholder="Nome da coluna"
                    aria-label="Nome da nova coluna"
                    onChange={(e) => setNewColumnTitle(e.target.value)}
                    onBlur={handleCommitAddColumn}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleCommitAddColumn()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setIsAddingColumn(false)
                        setNewColumnTitle('')
                      }
                    }}
                    className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
                  />
                </div>
                <div className="text-[11px] text-[var(--faint)] px-[4px] py-[6px]">
                  Enter cria · Esc cancela
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={allProjectsMode}
                title={allProjectsMode ? 'Selecione um projeto para editar' : 'Nova coluna'}
                onClick={() => {
                  if (allProjectsMode) return
                  setIsAddingColumn(true)
                  setNewColumnTitle('')
                }}
                className={`flex items-center gap-[5px] h-[34px] px-[2px] whitespace-nowrap text-[var(--faint)] text-[12px] rounded-[7px] transition-colors ${
                  allProjectsMode
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:text-[var(--muted)] cursor-pointer'
                }`}
              >
                <svg
                  className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6] shrink-0"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Nova coluna</span>
              </button>
            )}
          </section>
        </div>

        {/* Drag Overlay for lifted card or column */}
        <DragOverlay dropAnimation={null}>
          {activeDragCard ? (
            <div className="w-[264px]">
              <KanbanCard
                card={activeDragCard}
                projectName={effectiveProject?.name}
                showProjectTag={false}
                isOverlay={true}
                now={now}
                agents={agents}
                customAgents={customAgents}
                defaultAgentId={defaultAgentId}
                onOpenCard={() => {}}
                onRunCard={() => {}}
                onOpenChat={() => {}}
                onDeleteCard={() => {}}
              />
            </div>
          ) : activeDragColumn ? (
            <div className="flex items-center gap-[7px] px-[10px] h-[34px] rounded-[8px] bg-[var(--drag-card)] border border-[var(--line-strong)] shadow-winess-drag rotate-[1deg] opacity-95 pointer-events-none">
              {activeDragColumn.emoji && (
                <i className="emo text-[13px]">{activeDragColumn.emoji}</i>
              )}
              <span
                style={{
                  background: getColumnColorMeta(activeDragColumn.color).pillBg,
                  color: getColumnColorMeta(activeDragColumn.color).pillText
                }}
                className="text-[12.5px] font-medium px-[7px] py-[1px] rounded-[5px]"
              >
                {activeDragColumn.title}
              </span>
              <span className="text-[11.5px] text-[var(--faint)]">
                {activeDragColumn.cardIds.length}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Empty Board Hero (empty.png) */}
      {isBoardEmpty && effectiveProject && (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-[6px] pb-[150px] px-4">
          <div className="w-[44px] h-[44px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center text-[var(--muted)] mb-[10px]">
            <svg
              className="w-[20px] h-[20px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 5v14M12 5v8M18 5v11" />
            </svg>
          </div>
          <h2 className="text-[14.5px] font-semibold text-[var(--text)]">
            Nenhuma tarefa em {effectiveProject.name}
          </h2>
          <p className="text-[12.5px] text-[var(--muted)] max-w-[360px]">
            Organize o trabalho do projeto em tarefas. Cada tarefa pode ser executada por um
            agente, que roda na pasta do {effectiveProject.name} e abre um chat ligado a ela.
          </p>
          <div className="flex items-center gap-[22px] mt-[18px] mb-[20px] text-[12px] text-[var(--faint)]">
            <span className="flex items-center gap-[7px]">
              <i className="not-italic w-[18px] h-[18px] rounded-full border border-[var(--fieldline)] grid place-items-center text-[10.5px] text-[var(--muted)]">
                1
              </i>
              Crie a tarefa
            </span>
            <span className="flex items-center gap-[7px]">
              <i className="not-italic w-[18px] h-[18px] rounded-full border border-[var(--fieldline)] grid place-items-center text-[10.5px] text-[var(--muted)]">
                2
              </i>
              Execute com agente
            </span>
            <span className="flex items-center gap-[7px]">
              <i className="not-italic w-[18px] h-[18px] rounded-full border border-[var(--fieldline)] grid place-items-center text-[10.5px] text-[var(--muted)]">
                3
              </i>
              Revise e conclua
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFirstColCreateTrigger((prev) => prev + 1)}
            className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors cursor-pointer"
          >
            <svg
              className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>Criar primeira tarefa</span>
          </button>
          <div className="text-[11.5px] text-[var(--faint)] mt-[10px]">
            ou pressione <span className="font-mono text-[var(--muted)]">N</span> em qualquer
            lugar do Kanban · as colunas podem ser renomeadas no{' '}
            <span className="text-[var(--muted)]">⋯</span>
          </div>
        </div>
      )}

      {cardToDelete && (
        <ConfirmDeleteRunningModal
          onConfirm={() => void handleConfirmDeleteRunningCard()}
          onCancel={() => setCardToDelete(null)}
        />
      )}

      {/* Delete Column with Cards Modal */}
      {columnToDelete && board && (
        <DeleteColumnModal
          column={columnToDelete}
          otherColumns={board.columns.filter((c) => c.id !== columnToDelete.id)}
          defaultTargetColumnId={(() => {
            const idx = board.columns.findIndex((c) => c.id === columnToDelete.id)
            if (idx > 0) return board.columns[idx - 1].id
            return board.columns.find((c) => c.id !== columnToDelete.id)?.id || ''
          })()}
          onConfirm={handleConfirmDeleteColumnWithCards}
          onCancel={() => setColumnToDelete(null)}
        />
      )}

      {/* Card Detail Drawer */}
      {drawerCard && drawerBoard && drawerProject && (
        <KanbanCardDrawer
          card={drawerCard}
          board={drawerBoard}
          project={drawerProject}
          config={config}
          agents={agents}
          customAgents={customAgents}
          modelsCache={modelsCache}
          onRefreshModels={onRefreshModels}
          sessions={sessions}
          now={now}
          onUpdateCard={(updater, immediate = true) => {
            updateProjectBoard(
              drawerProject.id,
              (prev) => {
                const target = prev.cards[drawerCard.id]
                if (!target) return prev
                const nextCard: KanbanCardType = {
                  ...updater(target),
                  updatedAt: new Date().toISOString()
                }
                return {
                  ...prev,
                  cards: {
                    ...prev.cards,
                    [drawerCard.id]: nextCard
                  }
                }
              },
              { immediate }
            )
          }}
          onUpdateBoard={(updater, immediate = true) => {
            updateProjectBoard(drawerProject.id, updater, { immediate })
          }}
          onDuplicateCard={(c) => handleDuplicateCard(c, drawerProject.id)}
          onDeleteCard={(c) => handleDeleteCard(c, drawerProject.id)}
          onCopyLink={(c) => handleCopyCardLink(c, drawerProject.id)}
          onMoveCard={(c, colId) => handleMoveCardToColumn(c, drawerProject.id, colId)}
          onOpenChat={(c) => handleOpenChatForCard(c, drawerProject.id)}
          onRunAgent={(c) => onRunCardWithAgent?.(c, drawerProject.id)}
          onStopAgent={(c) => onStopCardAgent?.(c, drawerProject.id)}
          onSendAdjustment={(c, text) => onSendCardAdjustment?.(c, drawerProject.id, text)}
          onApproveAndComplete={(c) => handleApproveAndCompleteCard(c, drawerProject.id)}
          onSelectAgentModel={
            onSelectAgent ? (aid, mid) => onSelectAgent(aid, mid) : undefined
          }
          onClose={() => setSelectedCardRef(null)}
        />
      )}
    </main>
  )
}
