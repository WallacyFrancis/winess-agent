import fs from 'fs'
import path from 'path'
import type { KanbanBoard, KanbanCard, NotificationClickTarget } from '../../renderer/src/types'
import { evaluateCardReminder } from '../../shared/kanbanReminders'
import type { NotificationDecision, NotificationEventInput } from '../notifications/rules'
import { KANBAN_REMINDERS_PATH, writeJsonAtomic } from '../storage'

const TICK_MS = 30_000
const DEBOUNCE_MS = 500
const MAX_NOTIFICATIONS_PER_TICK = 5

/** Supressões temporárias: a marca não é gravada e o lembrete é tentado de novo. */
const TRANSIENT_REASONS: ReadonlySet<NotificationDecision['reason']> = new Set<
  NotificationDecision['reason']
>(['paused', 'quiet_hours', 'unavailable'])

export interface KanbanReminderStore {
  load: () => Record<string, string>
  save: (sent: Record<string, string>) => void
}

export function createKanbanReminderStore(
  filePath: string = KANBAN_REMINDERS_PATH
): KanbanReminderStore {
  return {
    load() {
      if (!fs.existsSync(filePath)) return {}
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
        const sent = parsed?.sent
        if (!sent || typeof sent !== 'object' || Array.isArray(sent)) {
          throw new Error('Malformed kanban-reminders.json structure')
        }
        return sent as Record<string, string>
      } catch (err) {
        console.warn('[Winess Kanban] kanban-reminders.json inválido, arquivando:', err)
        try {
          fs.renameSync(filePath, `${filePath}.corrupt-${Date.now()}`)
        } catch (renameErr) {
          console.warn('[Winess Kanban] Falha ao arquivar kanban-reminders.json:', renameErr)
        }
        return {}
      }
    },
    save(sent) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      writeJsonAtomic(filePath, { version: 1, sent })
    }
  }
}

export interface KanbanReminderSchedulerDeps {
  now?: () => number
  listBoards: () => KanbanBoard[]
  /** `null` quando o projeto não existe mais. */
  getProjectName: (projectId: string) => string | null
  store: KanbanReminderStore
  notify: (event: NotificationEventInput, target: NotificationClickTarget) => NotificationDecision
}

interface PendingReminder {
  projectId: string
  projectName: string
  card: KanbanCard
  key: string
  dueState: 'upcoming' | 'overdue'
  minutesDelta: number
}

export class KanbanReminderScheduler {
  private interval: ReturnType<typeof setInterval> | null = null
  private debounce: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly deps: KanbanReminderSchedulerDeps) {}

  init(now: number = this.now()): void {
    this.shutdown()
    try {
      this.prune()
    } catch (err) {
      console.warn('[Winess Kanban] Falha ao podar marcas de lembrete:', err)
    }
    this.tick(now)
    this.interval = setInterval(() => this.tick(), TICK_MS)
    this.interval.unref?.()
  }

  tick(now: number = this.now()): void {
    try {
      this.run(now)
    } catch (err) {
      console.warn('[Winess Kanban] Falha ao avaliar lembretes de prazo:', err)
    }
  }

  notifyBoardsChanged(): void {
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = setTimeout(() => {
      this.debounce = null
      this.tick()
    }, DEBOUNCE_MS)
  }

  shutdown(): void {
    if (this.interval) clearInterval(this.interval)
    if (this.debounce) clearTimeout(this.debounce)
    this.interval = null
    this.debounce = null
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now()
  }

  private prune(): void {
    const prefixes: string[] = []
    for (const board of this.deps.listBoards()) {
      if (this.deps.getProjectName(board.projectId) === null) continue
      for (const cardId of Object.keys(board.cards)) {
        prefixes.push(`${board.projectId}:${cardId}:`)
      }
    }
    const sent = this.deps.store.load()
    const kept = Object.entries(sent).filter(([key]) => prefixes.some((p) => key.startsWith(p)))
    if (kept.length !== Object.keys(sent).length) {
      this.deps.store.save(Object.fromEntries(kept))
    }
  }

  private run(now: number): void {
    const sent = this.deps.store.load()
    const pending: Array<PendingReminder & { fireOrder: number }> = []
    let expired = false

    for (const board of this.deps.listBoards()) {
      const projectName = this.deps.getProjectName(board.projectId)
      if (projectName === null) continue

      const lastIndex = board.columns.length - 1
      for (let index = 0; index <= lastIndex; index++) {
        for (const cardId of board.columns[index].cardIds) {
          const card = board.cards[cardId]
          if (!card) continue
          const result = evaluateCardReminder({
            projectId: board.projectId,
            card,
            isCompleted: index === lastIndex,
            sent,
            now
          })
          if (result.action === 'expire') {
            sent[result.key] = new Date(now).toISOString()
            expired = true
          } else if (result.action === 'fire') {
            const dueMs = Date.parse(card.dueAt as string)
            pending.push({
              projectId: board.projectId,
              projectName,
              card,
              key: result.key,
              dueState: result.dueState,
              minutesDelta: result.minutesDelta,
              // Com a antecedência fixa, a ordem do prazo é a ordem de disparo.
              fireOrder: dueMs
            })
          }
        }
      }
    }

    if (expired) this.deps.store.save(sent)

    pending.sort((a, b) => a.fireOrder - b.fireOrder)
    for (const item of pending.slice(0, MAX_NOTIFICATIONS_PER_TICK)) {
      this.dispatch(item, sent, now)
    }
  }

  private dispatch(item: PendingReminder, sent: Record<string, string>, now: number): void {
    // A marca é gravada antes do aviso: uma queda no meio nunca gera disparo duplo.
    sent[item.key] = new Date(now).toISOString()
    this.deps.store.save(sent)

    const decision = this.deps.notify(
      {
        kind: 'kanban_due',
        agentName: 'Kanban',
        contextLabel: item.projectName,
        previewText: item.card.title,
        cardNumber: item.card.number,
        dueAt: item.card.dueAt,
        dueHasTime: item.card.dueHasTime,
        dueState: item.dueState,
        minutesDelta: item.minutesDelta
      },
      { kind: 'kanbanCard', projectId: item.projectId, cardId: item.card.id }
    )

    if (!decision.notify && TRANSIENT_REASONS.has(decision.reason)) {
      delete sent[item.key]
      this.deps.store.save(sent)
    }
  }
}
