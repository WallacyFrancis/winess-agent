import type { KanbanCard } from '../renderer/src/types'

export const KANBAN_REMINDER_MINUTES = 30
export const NO_TIME_REMINDER_HOUR = 9
export const OVERDUE_GRACE_MS = 24 * 60 * 60 * 1000

export type ReminderDueState = 'upcoming' | 'overdue'

export type ReminderEvaluation =
  | { action: 'wait'; fireAt: number }
  | {
      action: 'skip'
      reason: 'no_due' | 'no_reminder' | 'completed' | 'already_sent' | 'invalid_date'
    }
  | { action: 'expire'; key: string }
  | { action: 'fire'; key: string; dueState: ReminderDueState; minutesDelta: number }

export function computeReminderFireAt(
  dueAtIso: string,
  dueHasTime: boolean | undefined,
  minutesBefore: number
): number | null {
  const due = new Date(dueAtIso)
  if (Number.isNaN(due.getTime())) return null
  if (dueHasTime === false) {
    return new Date(
      due.getFullYear(),
      due.getMonth(),
      due.getDate(),
      NO_TIME_REMINDER_HOUR,
      0
    ).getTime()
  }
  return due.getTime() - minutesBefore * 60_000
}

export function reminderKey(
  projectId: string,
  cardId: string,
  dueAt: string,
  armedAt: string
): string {
  return `${projectId}:${cardId}:${dueAt}:${armedAt}`
}

export function evaluateCardReminder(input: {
  projectId: string
  card: KanbanCard
  isCompleted: boolean
  sent: Readonly<Record<string, string>>
  now: number
}): ReminderEvaluation {
  const { projectId, card, isCompleted, sent, now } = input
  const reminder = card.dueReminder
  if (!reminder || typeof reminder.armedAt !== 'string') {
    return { action: 'skip', reason: 'no_reminder' }
  }
  if (!card.dueAt) return { action: 'skip', reason: 'no_due' }
  if (isCompleted) return { action: 'skip', reason: 'completed' }

  const minutesBefore = Number.isFinite(reminder.minutesBefore)
    ? reminder.minutesBefore
    : KANBAN_REMINDER_MINUTES
  const fireAt = computeReminderFireAt(card.dueAt, card.dueHasTime, minutesBefore)
  if (fireAt === null) return { action: 'skip', reason: 'invalid_date' }

  const key = reminderKey(projectId, card.id, card.dueAt, reminder.armedAt)
  if (Object.prototype.hasOwnProperty.call(sent, key)) {
    return { action: 'skip', reason: 'already_sent' }
  }
  if (now < fireAt) return { action: 'wait', fireAt }

  const dueMs = Date.parse(card.dueAt)
  if (now >= dueMs + OVERDUE_GRACE_MS) return { action: 'expire', key }
  return now < dueMs
    ? {
        action: 'fire',
        key,
        dueState: 'upcoming',
        minutesDelta: Math.ceil((dueMs - now) / 60_000)
      }
    : {
        action: 'fire',
        key,
        dueState: 'overdue',
        minutesDelta: Math.floor((now - dueMs) / 60_000)
      }
}

export function formatReminderCopy(input: {
  dueState: ReminderDueState
  minutesDelta: number
  dueAt?: string
  dueHasTime?: boolean
  cardNumber?: number
  cardTitle: string
  projectName: string
  showPreview: boolean
}): { title: string; body: string } {
  const overdue = input.dueState === 'overdue'
  if (!input.showPreview) {
    return {
      title: 'Lembrete de prazo',
      body: overdue ? 'Um cartão do Kanban está atrasado' : 'Um cartão do Kanban vence em breve'
    }
  }

  const minutes = Math.max(1, input.minutesDelta)
  const card = `${input.cardNumber ? `#${input.cardNumber} ` : ''}${input.cardTitle}`.trim()
  let heading: string
  let suffix: string

  if (overdue) {
    heading = 'Prazo vencido'
    suffix = `venceu há ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`}`
  } else if (input.dueHasTime === false) {
    heading = 'Prazo hoje'
    suffix = 'vence hoje'
  } else {
    heading = `Prazo em ${minutes} min`
    const due = new Date(input.dueAt ?? '')
    suffix =
      minutes < KANBAN_REMINDER_MINUTES || Number.isNaN(due.getTime())
        ? `vence em ${minutes} min`
        : `vence às ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`
  }

  return {
    title: input.projectName ? `${heading} · ${input.projectName}` : heading,
    body: `${card} ${suffix}`
  }
}
