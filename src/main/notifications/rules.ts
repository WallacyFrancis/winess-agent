import { NotificationsSettings } from '../../renderer/src/types'
import { isValidTimeHHMM } from '../../shared/settings'
import { formatReminderCopy, ReminderDueState } from '../../shared/kanbanReminders'
import { maskSecrets } from '../vault/mask'

export type NotificationEventKind =
  | 'chat_completed'
  | 'agent_finished'
  | 'routine_ran'
  | 'cli_error'
  | 'kanban_due'

export interface NotificationEventInput {
  kind: NotificationEventKind
  durationMs?: number
  success?: boolean
  agentName: string
  contextLabel?: string
  previewText?: string
  // Apenas para `kanban_due`
  cardNumber?: number
  dueAt?: string
  dueHasTime?: boolean
  dueState?: ReminderDueState
  minutesDelta?: number
}

export interface NotificationDecision {
  notify: boolean
  reason?:
    | 'disabled'
    | 'paused'
    | 'quiet_hours'
    | 'foreground'
    | 'event_disabled'
    | 'below_min_duration'
    | 'routine_success_filtered'
    | 'unsupported'
    | 'unavailable'
}

export function isPaused(
  settings: Pick<NotificationsSettings, 'pauseMode' | 'pausedUntil'>,
  now: Date = new Date()
): boolean {
  if (settings.pauseMode === 'none') {
    return false
  }
  if (settings.pauseMode === 'indefinite') {
    return true
  }
  if (!settings.pausedUntil) {
    return false
  }
  const untilMs = Date.parse(settings.pausedUntil)
  if (!Number.isFinite(untilMs)) {
    return false
  }
  return untilMs > now.getTime()
}

export function parseTimeMinutes(hhmm: string): number | null {
  if (!isValidTimeHHMM(hhmm)) return null
  const [hh, mm] = hhmm.split(':').map(Number)
  return hh * 60 + mm
}

export function isInQuietHours(now: Date, startHHMM: string, endHHMM: string): boolean {
  const start = parseTimeMinutes(startHHMM)
  const end = parseTimeMinutes(endHHMM)
  if (start === null || end === null || start === end) {
    return false
  }

  const current = now.getHours() * 60 + now.getMinutes()
  if (start < end) {
    return current >= start && current < end
  }
  // Virada de meia-noite (ex: 22:00 até 08:00)
  return current >= start || current < end
}

export function shouldNotify(
  settings: NotificationsSettings,
  event: NotificationEventInput,
  context: { isInBackground: boolean; now?: Date }
): NotificationDecision {
  const now = context.now ?? new Date()

  if (!settings.enabled) {
    return { notify: false, reason: 'disabled' }
  }

  if (isPaused(settings, now)) {
    return { notify: false, reason: 'paused' }
  }

  if (
    settings.quietHoursEnabled &&
    isInQuietHours(now, settings.quietHoursStart, settings.quietHoursEnd)
  ) {
    return { notify: false, reason: 'quiet_hours' }
  }

  if (settings.onlyInBackground && !context.isInBackground) {
    return { notify: false, reason: 'foreground' }
  }

  switch (event.kind) {
    case 'chat_completed': {
      if (!settings.chatCompleted) {
        return { notify: false, reason: 'event_disabled' }
      }
      const durationMs = Math.max(0, event.durationMs ?? 0)
      if (durationMs < settings.chatMinDurationSec * 1000) {
        return { notify: false, reason: 'below_min_duration' }
      }
      return { notify: true }
    }
    case 'agent_finished':
      if (!settings.agentFinished) {
        return { notify: false, reason: 'event_disabled' }
      }
      return { notify: true }
    case 'routine_ran':
      if (!settings.routineRan) {
        return { notify: false, reason: 'event_disabled' }
      }
      if (settings.routineFilter === 'failures-only' && event.success !== false) {
        return { notify: false, reason: 'routine_success_filtered' }
      }
      return { notify: true }
    case 'cli_error':
      if (!settings.cliError) {
        return { notify: false, reason: 'event_disabled' }
      }
      return { notify: true }
    case 'kanban_due':
      if (!settings.kanbanDueReminder) {
        return { notify: false, reason: 'event_disabled' }
      }
      return { notify: true }
  }
}

function truncateText(text: string, maxLength: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) {
    return collapsed
  }
  return `${collapsed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

export function formatNotificationContent(
  event: NotificationEventInput,
  showPreview: boolean,
  knownSecrets?: Iterable<string>
): { title: string; body: string } {
  const safeAgentName = truncateText(
    maskSecrets(event.agentName || 'Winess', knownSecrets),
    48
  )
  const safeContext = event.contextLabel
    ? truncateText(maskSecrets(event.contextLabel, knownSecrets), 40)
    : ''

  if (event.kind === 'kanban_due') {
    const copy = formatReminderCopy({
      dueState: event.dueState ?? 'upcoming',
      minutesDelta: event.minutesDelta ?? 0,
      dueAt: event.dueAt,
      dueHasTime: event.dueHasTime,
      cardNumber: event.cardNumber,
      // Trunca o título antes de montar a frase para preservar o final do corpo.
      cardTitle: truncateText(maskSecrets(event.previewText || 'Cartão', knownSecrets), 100),
      projectName: safeContext,
      showPreview
    })
    return { title: truncateText(copy.title, 80), body: truncateText(copy.body, 160) }
  }

  if (!showPreview) {
    let title = 'Winess Agent'
    switch (event.kind) {
      case 'chat_completed':
        title = 'Resposta pronta'
        break
      case 'agent_finished':
        title = 'Execução concluída'
        break
      case 'routine_ran':
        title = event.success === false ? 'Falha em rotina agendada' : 'Rotina agendada'
        break
      case 'cli_error':
        title = 'Erro de CLI'
        break
    }
    return {
      title,
      body: `${safeAgentName} terminou`
    }
  }

  let title: string
  switch (event.kind) {
    case 'chat_completed':
      title = safeContext ? `Resposta pronta · ${safeContext}` : 'Resposta pronta'
      break
    case 'agent_finished':
      title = safeContext ? `Agente concluído · ${safeContext}` : 'Agente concluído'
      break
    case 'routine_ran':
      title =
        event.success === false
          ? safeContext
            ? `Falha na rotina · ${safeContext}`
            : 'Falha na rotina agendada'
          : safeContext
            ? `Rotina concluída · ${safeContext}`
            : 'Rotina agendada rodou'
      break
    case 'cli_error':
      title = safeContext ? `Erro de CLI · ${safeContext}` : 'Erro de CLI'
      break
  }

  const maskedPreview = event.previewText
    ? truncateText(maskSecrets(event.previewText, knownSecrets), 140)
    : ''

  let body: string
  if (maskedPreview) {
    body =
      event.kind === 'chat_completed'
        ? `${safeAgentName} terminou: ${maskedPreview}`
        : `${safeAgentName}: ${maskedPreview}`
  } else {
    body =
      event.kind === 'cli_error'
        ? `Erro ao executar ${safeAgentName}`
        : `${safeAgentName} terminou`
  }

  return {
    title: truncateText(title, 80),
    body: truncateText(body, 160)
  }
}
