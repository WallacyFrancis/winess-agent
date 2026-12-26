import {
  AgentId,
  KanbanBoard,
  KanbanCard,
  KanbanColumn,
  KanbanColumnColor,
  KanbanColumnRole,
  KanbanPriority
} from '../../types'

export type DueState = 'none' | 'normal' | 'soon' | 'overdue'

export interface ColumnColorMeta {
  id: KanbanColumnColor
  label: string
  swatch: string
  pillBg: string
  pillText: string
}

export const COLUMN_COLOR_OPTIONS: ColumnColorMeta[] = [
  {
    id: 'default',
    label: 'Padrão',
    swatch: 'var(--kb-default-swatch)',
    pillBg: 'var(--kb-default-bg)',
    pillText: 'var(--kb-default-text)'
  },
  {
    id: 'gray',
    label: 'Cinza',
    swatch: 'var(--kb-gray-swatch)',
    pillBg: 'var(--kb-gray-bg)',
    pillText: 'var(--kb-gray-text)'
  },
  {
    id: 'brown',
    label: 'Marrom',
    swatch: 'var(--kb-brown-swatch)',
    pillBg: 'var(--kb-brown-bg)',
    pillText: 'var(--kb-brown-text)'
  },
  {
    id: 'orange',
    label: 'Laranja',
    swatch: 'var(--kb-orange-swatch)',
    pillBg: 'var(--kb-orange-bg)',
    pillText: 'var(--kb-orange-text)'
  },
  {
    id: 'yellow',
    label: 'Amarelo',
    swatch: 'var(--kb-yellow-swatch)',
    pillBg: 'var(--kb-yellow-bg)',
    pillText: 'var(--kb-yellow-text)'
  },
  {
    id: 'green',
    label: 'Verde',
    swatch: 'var(--kb-green-swatch)',
    pillBg: 'var(--kb-green-bg)',
    pillText: 'var(--kb-green-text)'
  },
  {
    id: 'blue',
    label: 'Azul',
    swatch: 'var(--kb-blue-swatch)',
    pillBg: 'var(--kb-blue-bg)',
    pillText: 'var(--kb-blue-text)'
  },
  {
    id: 'purple',
    label: 'Roxo',
    swatch: 'var(--kb-purple-swatch)',
    pillBg: 'var(--kb-purple-bg)',
    pillText: 'var(--kb-purple-text)'
  },
  {
    id: 'pink',
    label: 'Rosa',
    swatch: 'var(--kb-pink-swatch)',
    pillBg: 'var(--kb-pink-bg)',
    pillText: 'var(--kb-pink-text)'
  },
  {
    id: 'red',
    label: 'Vermelho',
    swatch: 'var(--kb-red-swatch)',
    pillBg: 'var(--kb-red-bg)',
    pillText: 'var(--kb-red-text)'
  }
]

export function getColumnColorMeta(color: KanbanColumnColor): ColumnColorMeta {
  return COLUMN_COLOR_OPTIONS.find((c) => c.id === color) || COLUMN_COLOR_OPTIONS[0]
}

export const PRIORITY_OPTIONS: Array<{
  id: KanbanPriority
  label: string
  color: string
}> = [
  { id: 'none', label: 'Nenhuma', color: 'var(--faint)' },
  { id: 'low', label: 'Baixa', color: 'var(--muted)' },
  { id: 'medium', label: 'Média', color: 'var(--amber)' },
  { id: 'high', label: 'Alta', color: 'var(--kb-prio-high)' },
  { id: 'urgent', label: 'Urgente', color: 'var(--red)' }
]

export function getPriorityMeta(priority: KanbanPriority): {
  id: KanbanPriority
  label: string
  color: string
} {
  return PRIORITY_OPTIONS.find((p) => p.id === priority) || PRIORITY_OPTIONS[0]
}

export function getColumnRoleLabel(role?: KanbanColumnRole): string {
  if (role === 'running') return 'Em execução'
  if (role === 'review') return 'Revisão'
  return 'Nenhum'
}

export function createDefaultColumns(): KanbanColumn[] {
  return [
    {
      id: 'col-todo',
      title: 'A fazer',
      emoji: '📋',
      color: 'gray',
      cardIds: []
    },
    {
      id: 'col-running',
      title: 'Em andamento',
      emoji: '⚡',
      color: 'blue',
      role: 'running',
      cardIds: []
    },
    {
      id: 'col-review',
      title: 'Revisão',
      emoji: '👀',
      color: 'yellow',
      role: 'review',
      cardIds: []
    },
    {
      id: 'col-done',
      title: 'Concluído',
      emoji: '✅',
      color: 'green',
      cardIds: []
    }
  ]
}

export function createDefaultKanbanBoard(projectId: string): KanbanBoard {
  return {
    version: 1,
    projectId,
    columns: createDefaultColumns(),
    cards: {},
    nextNumber: 1,
    updatedAt: new Date().toISOString()
  }
}

export function assignColumnRole(
  board: KanbanBoard,
  columnId: string,
  role?: KanbanColumnRole
): { board: KanbanBoard; movedFromColumnTitle?: string; targetColumnTitle?: string } {
  let movedFromColumnTitle: string | undefined
  let targetColumnTitle: string | undefined

  const columns = board.columns.map((col) => {
    if (col.id === columnId) {
      targetColumnTitle = col.title
      const next = { ...col }
      if (role) {
        next.role = role
      } else {
        delete next.role
      }
      return next
    }
    if (role && col.role === role) {
      movedFromColumnTitle = col.title
      const next = { ...col }
      delete next.role
      return next
    }
    return col
  })

  return {
    board: {
      ...board,
      columns,
      updatedAt: new Date().toISOString()
    },
    movedFromColumnTitle,
    targetColumnTitle
  }
}

export function findCardColumn(board: KanbanBoard, cardId: string): KanbanColumn | undefined {
  return board.columns.find((col) => col.cardIds.includes(cardId))
}

export function isCardInFinalColumn(board: KanbanBoard, cardId: string): boolean {
  if (board.columns.length === 0) return false
  const lastCol = board.columns[board.columns.length - 1]
  return lastCol.cardIds.includes(cardId)
}

export function moveCardToColumnEnd(
  board: KanbanBoard,
  cardId: string,
  targetColumnId: string
): KanbanBoard {
  const targetExists = board.columns.some((c) => c.id === targetColumnId)
  if (!targetExists) return board

  const columns = board.columns.map((col) => {
    const filtered = col.cardIds.filter((id) => id !== cardId)
    if (col.id === targetColumnId) {
      return {
        ...col,
        cardIds: [...filtered, cardId]
      }
    }
    if (filtered.length !== col.cardIds.length) {
      return {
        ...col,
        cardIds: filtered
      }
    }
    return col
  })

  return {
    ...board,
    columns,
    updatedAt: new Date().toISOString()
  }
}

export function moveCardToRoleColumn(
  board: KanbanBoard,
  cardId: string,
  role: KanbanColumnRole
): KanbanBoard {
  const roleCol = board.columns.find((col) => col.role === role)
  if (!roleCol) return board
  if (roleCol.cardIds.includes(cardId)) return board
  return moveCardToColumnEnd(board, cardId, roleCol.id)
}

export function createCardInColumn(
  board: KanbanBoard,
  columnId: string,
  partial: {
    title: string
    emoji?: string
    agentId?: AgentId
    priority?: KanbanPriority
    description?: string
    labels?: string[]
  }
): { board: KanbanBoard; card: KanbanCard } {
  const now = new Date().toISOString()
  const number = board.nextNumber || 1
  const id = `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const card: KanbanCard = {
    id,
    number,
    title: partial.title.trim() || 'Nova tarefa',
    description: partial.description || '',
    emoji: partial.emoji,
    priority: partial.priority || 'none',
    labels: partial.labels || [],
    agentId: partial.agentId,
    checklist: [],
    agentStatus: 'idle',
    createdAt: now,
    updatedAt: now
  }

  const targetColId =
    board.columns.find((c) => c.id === columnId)?.id || board.columns[0]?.id || columnId

  const columns = board.columns.map((col) =>
    col.id === targetColId ? { ...col, cardIds: [...col.cardIds, card.id] } : col
  )

  return {
    card,
    board: {
      ...board,
      columns,
      cards: {
        ...board.cards,
        [card.id]: card
      },
      nextNumber: number + 1,
      updatedAt: now
    }
  }
}

/**
 * Pure function returning the due state relative to `now`:
 * - 'none': no dueAt
 * - 'overdue': dueAt <= now
 * - 'soon': 0 < dueAt - now < 24h
 * - 'normal': dueAt - now >= 24h
 */
export function dueState(dueAt?: string, now: number | Date = Date.now()): DueState {
  if (!dueAt) return 'none'
  const dueMs = new Date(dueAt).getTime()
  if (Number.isNaN(dueMs)) return 'none'
  const nowMs = typeof now === 'number' ? now : now.getTime()
  const diff = dueMs - nowMs
  if (diff <= 0) return 'overdue'
  if (diff < 24 * 60 * 60 * 1000) return 'soon'
  return 'normal'
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

const WEEKDAYS_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const MONTHS_SHORT_PT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez'
]

export function formatTime24(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatDueLabel(
  dueAt?: string,
  dueHasTime = true,
  now: number | Date = Date.now(),
  style: 'card' | 'drawer' = 'card'
): string {
  if (!dueAt) return ''
  const dueDate = new Date(dueAt)
  const dueMs = dueDate.getTime()
  if (Number.isNaN(dueMs)) return ''

  const nowDate = typeof now === 'number' ? new Date(now) : now
  const nowMs = nowDate.getTime()
  const dayDiff = Math.round((startOfLocalDay(dueDate) - startOfLocalDay(nowDate)) / 86400000)
  const timeStr = formatTime24(dueDate)
  const timeSep = style === 'drawer' ? ` · ${timeStr}` : ` ${timeStr}`
  const timePart = dueHasTime ? timeSep : ''

  if (dueMs <= nowMs && style === 'card') {
    if (dayDiff === 0) {
      return dueHasTime ? `Venceu hoje ${timeStr}` : 'Venceu hoje'
    }
    if (dayDiff === -1) {
      return `Venceu ontem${dueHasTime ? ` ${timeStr}` : ''}`
    }
    const daysAgo = Math.max(1, Math.abs(dayDiff))
    return daysAgo === 1
      ? `Venceu ontem${dueHasTime ? ` ${timeStr}` : ''}`
      : `Venceu há ${daysAgo} dias`
  }

  if (dayDiff === 0) {
    return `Hoje${timePart}`
  }
  if (dayDiff === 1) {
    return `Amanhã${timePart}`
  }
  if (dayDiff === -1 && style === 'card') {
    return `Venceu ontem${dueHasTime ? ` ${timeStr}` : ''}`
  }

  const weekday = WEEKDAYS_SHORT_PT[dueDate.getDay()]
  const day = dueDate.getDate()
  const month = MONTHS_SHORT_PT[dueDate.getMonth()]
  return `${weekday}, ${day} ${month}${timePart}`
}

export function formatDueRemaining(dueAt?: string, now: number | Date = Date.now()): string {
  if (!dueAt) return ''
  const dueMs = new Date(dueAt).getTime()
  if (Number.isNaN(dueMs)) return ''
  const nowMs = typeof now === 'number' ? now : now.getTime()
  const diffMs = dueMs - nowMs
  const absMins = Math.max(1, Math.round(Math.abs(diffMs) / 60000))

  if (diffMs <= 0) {
    if (absMins < 60) return `venceu há ${absMins} min`
    const hours = Math.round(absMins / 60)
    if (hours < 24) return `venceu há ${hours} h`
    const days = Math.round(hours / 24)
    return `venceu há ${days} ${days === 1 ? 'dia' : 'dias'}`
  }

  if (absMins < 60) return `em ${absMins} min`
  const hours = Math.round(absMins / 60)
  if (hours < 24) return `em ${hours} h`
  const days = Math.round(hours / 24)
  return `em ${days} ${days === 1 ? 'dia' : 'dias'}`
}

export function formatRunningDuration(
  startedAt?: string,
  now: number | Date = Date.now()
): string {
  if (!startedAt) return 'agora'
  const startMs = new Date(startedAt).getTime()
  if (Number.isNaN(startMs)) return 'agora'
  const nowMs = typeof now === 'number' ? now : now.getTime()
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000))
  if (diffSec < 60) return `${Math.max(1, diffSec)}s`
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  return `${hours}h`
}

export function formatRelativeAgo(
  isoTimestamp?: string,
  now: number | Date = Date.now()
): string {
  if (!isoTimestamp) return 'agora'
  const ts = new Date(isoTimestamp).getTime()
  if (Number.isNaN(ts)) return 'agora'
  const nowMs = typeof now === 'number' ? now : now.getTime()
  const diffMins = Math.floor((nowMs - ts) / 60000)
  if (diffMins < 1) return 'agora'
  if (diffMins < 60) return `há ${diffMins} min`
  const hours = Math.floor(diffMins / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.floor(hours / 24)
  return `há ${days} d`
}

export function buildCardPrompt(card: KanbanCard): string {
  const parts: string[] = [card.title.trim()]
  if (card.description && card.description.trim()) {
    parts.push(card.description.trim())
  }
  const pendingChecklist = card.checklist.filter((item) => !item.done && item.text.trim())
  if (pendingChecklist.length > 0) {
    parts.push(pendingChecklist.map((item) => `- [ ] ${item.text.trim()}`).join('\n'))
  }
  return parts.join('\n\n')
}

export function getBoardCounts(board: KanbanBoard | null): { open: number; done: number } {
  if (!board || board.columns.length === 0) return { open: 0, done: 0 }
  const lastCol = board.columns[board.columns.length - 1]
  const done = lastCol.cardIds.filter((id) => Boolean(board.cards[id])).length
  const open = board.columns
    .slice(0, -1)
    .reduce((sum, col) => sum + col.cardIds.filter((id) => Boolean(board.cards[id])).length, 0)
  return { open, done }
}
