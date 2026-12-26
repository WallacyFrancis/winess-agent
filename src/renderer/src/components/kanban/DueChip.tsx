import React from 'react'
import { dueState, formatDueLabel } from './kanbanUtils'
import { useNow } from './useNow'

interface DueChipProps {
  dueAt?: string
  dueHasTime?: boolean
  isCompleted?: boolean
  now?: number
  className?: string
}

export const DueChip: React.FC<DueChipProps> = ({
  dueAt,
  dueHasTime = true,
  isCompleted = false,
  now: externalNow,
  className = ''
}) => {
  const internalNow = useNow(30000)
  const effectiveNow = externalNow ?? internalNow

  if (!dueAt) return null

  const state = dueState(dueAt, effectiveNow)
  if (state === 'none') return null

  const label = formatDueLabel(dueAt, dueHasTime, effectiveNow, 'card')
  if (!label) return null

  let stateClasses = 'text-[var(--muted)]'
  if (isCompleted) {
    stateClasses = 'text-[var(--faint)] line-through'
  } else if (state === 'soon') {
    stateClasses = 'text-[var(--amber-text)] bg-[var(--amber-soft)]'
  } else if (state === 'overdue') {
    stateClasses = 'text-[var(--red-text)] bg-[var(--red-soft)]'
  }

  return (
    <span
      data-due-state={isCompleted ? 'completed' : state}
      className={`inline-flex items-center gap-[5px] text-[11px] leading-[18px] px-[6px] rounded-[5px] whitespace-nowrap ${stateClasses} ${className}`}
    >
      <i className="emo text-[10.5px]">📅</i>
      <span>{label}</span>
    </span>
  )
}
