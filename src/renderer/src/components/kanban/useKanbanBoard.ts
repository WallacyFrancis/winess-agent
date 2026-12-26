import { useCallback, useEffect, useRef, useState } from 'react'
import { KanbanBoard } from '../../types'
import { createDefaultKanbanBoard } from './kanbanUtils'

const DEBOUNCE_MS = 250

interface PendingSaveEntry {
  board: KanbanBoard
  timer: number
}

const boardsCache = new Map<string, KanbanBoard>()
const pendingSaves = new Map<string, PendingSaveEntry>()
const listeners = new Set<(projectId: string, board: KanbanBoard) => void>()

function notifyListeners(projectId: string, board: KanbanBoard): void {
  for (const listener of listeners) {
    listener(projectId, board)
  }
}

export function getCachedKanbanBoard(projectId: string): KanbanBoard | undefined {
  return pendingSaves.get(projectId)?.board || boardsCache.get(projectId)
}

export async function persistBoardImmediate(board: KanbanBoard): Promise<KanbanBoard> {
  const existing = pendingSaves.get(board.projectId)
  if (existing) {
    window.clearTimeout(existing.timer)
    pendingSaves.delete(board.projectId)
  }
  const stamped: KanbanBoard = {
    ...board,
    version: 1,
    updatedAt: new Date().toISOString()
  }
  boardsCache.set(stamped.projectId, stamped)
  notifyListeners(stamped.projectId, stamped)
  try {
    const saved = await window.winessAPI.kanbanSave(stamped)
    boardsCache.set(saved.projectId, saved)
    return saved
  } catch (err) {
    console.error('[Winess Kanban] Failed to save board immediately:', err)
    return stamped
  }
}

export function scheduleBoardSave(board: KanbanBoard, immediate = false): KanbanBoard {
  const stamped: KanbanBoard = {
    ...board,
    version: 1,
    updatedAt: new Date().toISOString()
  }
  boardsCache.set(stamped.projectId, stamped)
  notifyListeners(stamped.projectId, stamped)

  const existing = pendingSaves.get(stamped.projectId)
  if (existing) {
    window.clearTimeout(existing.timer)
    pendingSaves.delete(stamped.projectId)
  }

  if (immediate) {
    window.winessAPI.kanbanSave(stamped).catch((err) => {
      console.error('[Winess Kanban] Immediate save failed:', err)
    })
    return stamped
  }

  const timer = window.setTimeout(() => {
    const entry = pendingSaves.get(stamped.projectId)
    if (!entry) return
    pendingSaves.delete(stamped.projectId)
    window.winessAPI.kanbanSave(entry.board).catch((err) => {
      console.error('[Winess Kanban] Debounced save failed:', err)
    })
  }, DEBOUNCE_MS)

  pendingSaves.set(stamped.projectId, { board: stamped, timer })
  return stamped
}

export function flushAllPendingKanbanSaves(): void {
  if (pendingSaves.size === 0) return
  const entries = Array.from(pendingSaves.values())
  pendingSaves.clear()
  for (const entry of entries) {
    window.clearTimeout(entry.timer)
    window.winessAPI.kanbanSave(entry.board).catch((err) => {
      console.error('[Winess Kanban] Flush save failed:', err)
    })
  }
}

export async function loadOrCreateKanbanBoard(projectId: string): Promise<KanbanBoard> {
  const pending = pendingSaves.get(projectId)
  if (pending) {
    return pending.board
  }
  const cached = boardsCache.get(projectId)
  try {
    const fromDisk = await window.winessAPI.kanbanGet(projectId)
    if (fromDisk) {
      boardsCache.set(projectId, fromDisk)
      return fromDisk
    }
  } catch (err) {
    console.error('[Winess Kanban] Failed to load board from disk:', err)
  }
  if (cached) return cached
  const created = createDefaultKanbanBoard(projectId)
  boardsCache.set(projectId, created)
  try {
    const saved = await window.winessAPI.kanbanSave(created)
    boardsCache.set(projectId, saved)
    return saved
  } catch {
    return created
  }
}

export async function loadAllProjectBoards(projectIds: string[]): Promise<Record<string, KanbanBoard>> {
  flushAllPendingKanbanSaves()
  const result: Record<string, KanbanBoard> = {}
  try {
    const stored = await window.winessAPI.kanbanList()
    for (const b of stored) {
      boardsCache.set(b.projectId, b)
      result[b.projectId] = b
    }
  } catch (err) {
    console.error('[Winess Kanban] Failed to list boards:', err)
  }
  for (const pid of projectIds) {
    if (!result[pid]) {
      const board = await loadOrCreateKanbanBoard(pid)
      result[pid] = board
    }
  }
  return result
}

export function subscribeKanbanBoardChanges(
  cb: (projectId: string, board: KanbanBoard) => void
): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    flushAllPendingKanbanSaves()
  })
}

export function useKanbanBoard(projectId?: string, allProjectIds: string[] = []): {
  board: KanbanBoard | null
  allBoards: Record<string, KanbanBoard>
  loading: boolean
  updateBoard: (
    updater: KanbanBoard | ((prev: KanbanBoard) => KanbanBoard),
    opts?: { immediate?: boolean }
  ) => void
  updateProjectBoard: (
    targetProjectId: string,
    updater: (prev: KanbanBoard) => KanbanBoard,
    opts?: { immediate?: boolean }
  ) => void
  flush: () => void
} {
  const [board, setBoard] = useState<KanbanBoard | null>(() =>
    projectId ? boardsCache.get(projectId) || null : null
  )
  const [allBoards, setAllBoards] = useState<Record<string, KanbanBoard>>({})
  const [loading, setLoading] = useState<boolean>(false)
  const currentProjectIdRef = useRef<string | undefined>(projectId)

  // Flush pending saves when switching projects or unmounting
  useEffect(() => {
    if (currentProjectIdRef.current && currentProjectIdRef.current !== projectId) {
      flushAllPendingKanbanSaves()
    }
    currentProjectIdRef.current = projectId
  }, [projectId])

  useEffect(() => {
    return () => {
      flushAllPendingKanbanSaves()
    }
  }, [])

  // Subscribe to board updates across the app (including stream bridge)
  useEffect(() => {
    return subscribeKanbanBoardChanges((changedProjectId, updatedBoard) => {
      if (changedProjectId === currentProjectIdRef.current) {
        setBoard(updatedBoard)
      }
      setAllBoards((prev) => ({
        ...prev,
        [changedProjectId]: updatedBoard
      }))
    })
  }, [])

  // Load active project's board
  useEffect(() => {
    let cancelled = false
    if (!projectId) {
      setBoard(null)
      return
    }
    setLoading(true)
    loadOrCreateKanbanBoard(projectId)
      .then((loaded) => {
        if (!cancelled) {
          setBoard(loaded)
          setAllBoards((prev) => ({ ...prev, [projectId]: loaded }))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [projectId])

  // Load all project boards when project list changes
  const projectIdsKey = allProjectIds.join(',')
  useEffect(() => {
    let cancelled = false
    if (allProjectIds.length === 0) {
      setAllBoards({})
      return
    }
    loadAllProjectBoards(allProjectIds).then((map) => {
      if (!cancelled) {
        setAllBoards(map)
        if (projectId && map[projectId]) {
          setBoard(map[projectId])
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [projectIdsKey, projectId])

  const updateBoard = useCallback(
    (
      updater: KanbanBoard | ((prev: KanbanBoard) => KanbanBoard),
      opts?: { immediate?: boolean }
    ) => {
      const pid = currentProjectIdRef.current
      if (!pid) return
      const current = boardsCache.get(pid) || board || createDefaultKanbanBoard(pid)
      const next = typeof updater === 'function' ? updater(current) : updater
      scheduleBoardSave(next, opts?.immediate ?? false)
    },
    [board]
  )

  const updateProjectBoard = useCallback(
    (
      targetProjectId: string,
      updater: (prev: KanbanBoard) => KanbanBoard,
      opts?: { immediate?: boolean }
    ) => {
      if (!targetProjectId) return
      const current =
        boardsCache.get(targetProjectId) ||
        allBoards[targetProjectId] ||
        createDefaultKanbanBoard(targetProjectId)
      const next = updater(current)
      scheduleBoardSave(next, opts?.immediate ?? false)
    },
    [allBoards]
  )

  return {
    board,
    allBoards,
    loading,
    updateBoard,
    updateProjectBoard,
    flush: flushAllPendingKanbanSaves
  }
}
