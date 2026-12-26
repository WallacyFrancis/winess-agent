import type {
  NotificationChatMinDurationSec,
  NotificationPauseMode,
  NotificationRoutineFilter,
  NotificationsSettings,
  NotificationToastDuration
} from '../../types'
import type { InlineSelectOption } from '../shared/InlineSelect'
import type { SegmentedOption } from './Segmented'

export const CHAT_MIN_DURATION_OPTIONS: InlineSelectOption[] = [
  { value: '10', label: '10 s' },
  { value: '15', label: '15 s' },
  { value: '30', label: '30 s' },
  { value: '60', label: '1 min' },
  { value: '120', label: '2 min' }
]

export const ROUTINE_FILTER_OPTIONS: readonly SegmentedOption<NotificationRoutineFilter>[] = [
  { value: 'always', label: 'Sempre' },
  { value: 'failures-only', label: 'Só falhas' }
]

export const PAUSE_MODE_OPTIONS: readonly {
  value: Exclude<NotificationPauseMode, 'none'>
  label: string
}[] = [
  { value: '1h', label: '1 h' },
  { value: 'tomorrow', label: 'Até amanhã' },
  { value: 'indefinite', label: 'Até eu reativar' }
]

export const TOAST_DURATION_OPTIONS: readonly SegmentedOption<NotificationToastDuration>[] = [
  { value: 'short', label: 'Curta' },
  { value: 'normal', label: 'Normal' },
  { value: 'persistent', label: 'Até fechar' }
]

export function resolveToastDurationMs(duration: NotificationToastDuration): number {
  switch (duration) {
    case 'short':
      return 2500
    case 'persistent':
      return 0
    case 'normal':
    default:
      return 5000
  }
}

export function computePausedUntilIso(
  mode: '1h' | 'tomorrow',
  now: Date = new Date()
): string {
  if (mode === '1h') {
    return new Date(now.getTime() + 60 * 60 * 1000).toISOString()
  }
  // "Até amanhã" termina às 08:00 do dia seguinte (fixo).
  const target = new Date(now)
  target.setDate(target.getDate() + 1)
  target.setHours(8, 0, 0, 0)
  return target.toISOString()
}

export function formatPauseStatusLabel(
  settings: Pick<NotificationsSettings, 'pauseMode' | 'pausedUntil'>,
  now: Date = new Date()
): string {
  if (settings.pauseMode === 'none') {
    return 'Ativas'
  }
  if (settings.pauseMode === 'indefinite') {
    return 'Pausadas até reativar'
  }
  if (!settings.pausedUntil) {
    return 'Ativas'
  }
  const untilMs = Date.parse(settings.pausedUntil)
  if (!Number.isFinite(untilMs) || untilMs <= now.getTime()) {
    return 'Ativas'
  }
  const until = new Date(untilMs)
  const hh = String(until.getHours()).padStart(2, '0')
  const mm = String(until.getMinutes()).padStart(2, '0')
  return `Pausadas até ${hh}:${mm}`
}

export function isPauseModeActive(
  settings: Pick<NotificationsSettings, 'pauseMode' | 'pausedUntil'>,
  mode: Exclude<NotificationPauseMode, 'none'>,
  now: Date = new Date()
): boolean {
  if (settings.pauseMode !== mode) return false
  if (mode === 'indefinite') return true
  if (!settings.pausedUntil) return false
  const untilMs = Date.parse(settings.pausedUntil)
  return Number.isFinite(untilMs) && untilMs > now.getTime()
}

export function parseChatMinDurationSec(value: string): NotificationChatMinDurationSec {
  const parsed = Number(value)
  if (parsed === 10 || parsed === 15 || parsed === 30 || parsed === 60 || parsed === 120) {
    return parsed
  }
  return 30
}
