import { useCallback, useEffect, useRef } from 'react'
import { ChatSession, KanbanBoard, KanbanCard, StreamEvent } from '../../types'
import { moveCardToRoleColumn } from './kanbanUtils'
import {
  getCachedKanbanBoard,
  loadOrCreateKanbanBoard,
  scheduleBoardSave
} from './useKanbanBoard'

interface UseKanbanAgentBridgeOptions {
  loading: boolean
  sessionsRef: React.MutableRefObject<ChatSession[]>
}

export function useKanbanAgentBridge({
  loading,
  sessionsRef
}: UseKanbanAgentBridgeOptions): {
  activeRequestsRef: React.MutableRefObject<Set<string>>
  abortedRequestsRef: React.MutableRefObject<Set<string>>
  handleKanbanStreamEvent: (event: StreamEvent) => void
  markCardRunningOnManualSend: (
    session: ChatSession,
    requestId: string,
    modelLabel?: string
  ) => void
} {
  const activeRequestsRef = useRef<Set<string>>(new Set())
  const abortedRequestsRef = useRef<Set<string>>(new Set())
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const didRecoverStartupRef = useRef<boolean>(false)

  const enqueue = useCallback((task: () => Promise<void>): void => {
    queueRef.current = queueRef.current.then(task).catch((err) => {
      console.error('[Winess Kanban Bridge] Error in bridge queue:', err)
    })
  }, [])

  // Startup check: any card still in 'running' state whose request is not active becomes 'error' with 'Interrompido'
  useEffect(() => {
    if (loading || didRecoverStartupRef.current) return
    didRecoverStartupRef.current = true

    enqueue(async () => {
      try {
        const boards = await window.winessAPI.kanbanList()
        const nowIso = new Date().toISOString()

        for (const board of boards) {
          let changed = false
          const nextCards: Record<string, KanbanCard> = { ...board.cards }

          for (const [cid, card] of Object.entries(nextCards)) {
            if (
              card.agentStatus === 'running' &&
              (!card.lastRequestId || !activeRequestsRef.current.has(card.lastRequestId))
            ) {
              nextCards[cid] = {
                ...card,
                agentStatus: 'error',
                lastError: 'Interrompido',
                agentFinishedAt: card.agentFinishedAt || nowIso,
                updatedAt: nowIso
              }
              changed = true
            }
          }

          if (changed) {
            scheduleBoardSave(
              {
                ...board,
                cards: nextCards
              },
              true
            )
          }
        }
      } catch (err) {
        console.error('[Winess Kanban Bridge] Failed startup recovery:', err)
      }
    })
  }, [loading, enqueue])

  const resolveBoardAndCard = useCallback(
    async (
      sessionId: string
    ): Promise<{ board: KanbanBoard; card: KanbanCard } | null> => {
      const session = sessionsRef.current.find((s) => s.id === sessionId)
      if (session?.projectId) {
        const board =
          getCachedKanbanBoard(session.projectId) ||
          (await loadOrCreateKanbanBoard(session.projectId))

        if (session.kanbanCardId && board.cards[session.kanbanCardId]) {
          return { board, card: board.cards[session.kanbanCardId] }
        }
        const bySession = Object.values(board.cards).find(
          (c) => c.linkedSessionId === sessionId
        )
        if (bySession) {
          return { board, card: bySession }
        }
      }

      // Fallback: search across all boards
      try {
        const allBoards = await window.winessAPI.kanbanList()
        for (const diskBoard of allBoards) {
          const liveBoard = getCachedKanbanBoard(diskBoard.projectId) || diskBoard
          const match = Object.values(liveBoard.cards).find(
            (c) =>
              c.linkedSessionId === sessionId ||
              (session?.kanbanCardId && c.id === session.kanbanCardId)
          )
          if (match) {
            return { board: liveBoard, card: match }
          }
        }
      } catch {
        // ignore
      }

      return null
    },
    [sessionsRef]
  )

  const markCardRunningOnManualSend = useCallback(
    (session: ChatSession, requestId: string, modelLabel?: string): void => {
      activeRequestsRef.current.add(requestId)
      if (!session.projectId) return

      enqueue(async () => {
        const found = await resolveBoardAndCard(session.id)
        if (!found) return
        const { board, card } = found
        const nowIso = new Date().toISOString()

        let nextBoard = moveCardToRoleColumn(board, card.id, 'running')
        const currentCard = nextBoard.cards[card.id] || card
        const updatedCard: KanbanCard = {
          ...currentCard,
          linkedSessionId: session.id,
          agentStatus: 'running',
          agentStartedAt: nowIso,
          lastRequestId: requestId,
          agentModel: modelLabel || currentCard.agentModel || 'Default (CLI)',
          lastError: undefined,
          updatedAt: nowIso
        }

        nextBoard = {
          ...nextBoard,
          cards: {
            ...nextBoard.cards,
            [card.id]: updatedCard
          }
        }
        scheduleBoardSave(nextBoard, true)
      })
    },
    [enqueue, resolveBoardAndCard]
  )

  const handleKanbanStreamEvent = useCallback(
    (event: StreamEvent): void => {
      if (event.type === 'stdout' || event.type === 'stderr') return

      if (event.type === 'start') {
        activeRequestsRef.current.add(event.requestId)
      } else if (event.type === 'done' || event.type === 'error') {
        activeRequestsRef.current.delete(event.requestId)
      }

      enqueue(async () => {
        const found = await resolveBoardAndCard(event.sessionId)
        if (!found) return
        const { board, card } = found
        const nowIso = new Date().toISOString()

        if (event.type === 'start') {
          if (abortedRequestsRef.current.has(event.requestId)) return
          let nextBoard = moveCardToRoleColumn(board, card.id, 'running')
          const latest = nextBoard.cards[card.id] || card
          const nextCard: KanbanCard = {
            ...latest,
            agentId: event.agentId || latest.agentId,
            agentStatus: 'running',
            agentStartedAt: latest.agentStartedAt || nowIso,
            lastRequestId: event.requestId,
            lastError: undefined,
            updatedAt: nowIso
          }
          nextBoard = {
            ...nextBoard,
            cards: {
              ...nextBoard.cards,
              [card.id]: nextCard
            }
          }
          scheduleBoardSave(nextBoard, true)
          return
        }

        if (event.type === 'failover') {
          const latest = board.cards[card.id] || card
          const nextCard: KanbanCard = {
            ...latest,
            agentId: event.failoverTo || event.agentId || latest.agentId,
            updatedAt: nowIso
          }
          scheduleBoardSave(
            {
              ...board,
              cards: {
                ...board.cards,
                [card.id]: nextCard
              }
            },
            true
          )
          return
        }

        if (event.type === 'done') {
          if (abortedRequestsRef.current.has(event.requestId)) {
            const latest = board.cards[card.id] || card
            const nextCard: KanbanCard = {
              ...latest,
              agentStatus: 'error',
              lastError: 'Interrompido',
              agentFinishedAt: nowIso,
              updatedAt: nowIso
            }
            scheduleBoardSave(
              {
                ...board,
                cards: {
                  ...board.cards,
                  [card.id]: nextCard
                }
              },
              true
            )
            return
          }

          const isSuccess =
            event.exitCode === 0 || event.exitCode === null || event.exitCode === undefined

          if (isSuccess) {
            let nextBoard = moveCardToRoleColumn(board, card.id, 'review')
            const latest = nextBoard.cards[card.id] || card
            const nextCard: KanbanCard = {
              ...latest,
              agentId: event.agentId || latest.agentId,
              agentStatus: 'done',
              agentFinishedAt: nowIso,
              lastError: undefined,
              updatedAt: nowIso
            }
            nextBoard = {
              ...nextBoard,
              cards: {
                ...nextBoard.cards,
                [card.id]: nextCard
              }
            }
            scheduleBoardSave(nextBoard, true)
          } else {
            const latest = board.cards[card.id] || card
            const nextCard: KanbanCard = {
              ...latest,
              agentId: event.agentId || latest.agentId,
              agentStatus: 'error',
              agentFinishedAt: nowIso,
              lastError: undefined,
              updatedAt: nowIso
            }
            scheduleBoardSave(
              {
                ...board,
                cards: {
                  ...board.cards,
                  [card.id]: nextCard
                }
              },
              true
            )
          }
          return
        }

        if (event.type === 'error') {
          const isAborted = abortedRequestsRef.current.has(event.requestId)
          const latest = board.cards[card.id] || card
          const errorSummary = isAborted
            ? 'Interrompido'
            : (event.chunk || '').trim() || undefined
          const nextCard: KanbanCard = {
            ...latest,
            agentId: event.agentId || latest.agentId,
            agentStatus: 'error',
            agentFinishedAt: nowIso,
            lastError: errorSummary,
            updatedAt: nowIso
          }
          scheduleBoardSave(
            {
              ...board,
              cards: {
                ...board.cards,
                [card.id]: nextCard
              }
            },
            true
          )
        }
      })
    },
    [enqueue, resolveBoardAndCard]
  )

  return {
    activeRequestsRef,
    abortedRequestsRef,
    handleKanbanStreamEvent,
    markCardRunningOnManualSend
  }
}
