import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { KANBAN_REMINDER_MINUTES } from '../../../../shared/kanbanReminders'
import type { KanbanDueReminder } from '../../types'
import { formatTime24 } from './kanbanUtils'

interface DueDatePickerProps {
  dueAt?: string
  dueHasTime?: boolean
  dueReminder?: KanbanDueReminder
  anchorRect: DOMRect | null
  onChange: (dueAt?: string, dueHasTime?: boolean) => void
  onReminderChange: (next?: KanbanDueReminder) => void
  onClose: () => void
}

const MONTHS_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro'
]

const WEEKDAY_HEADERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

function formatDateInput(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

function parseDateInput(str: string): { year: number; month: number; day: number } | null {
  const m = str.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2]) - 1
  const year = Number(m[3])
  if (month < 0 || month > 11 || day < 1 || day > 31) return null
  const test = new Date(year, month, day)
  if (
    test.getFullYear() !== year ||
    test.getMonth() !== month ||
    test.getDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

function parseTimeInput(str: string): { hours: number; minutes: number } | null {
  const m = str.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const hours = Number(m[1])
  const minutes = Number(m[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return { hours, minutes }
}

export const DueDatePicker: React.FC<DueDatePickerProps> = ({
  dueAt,
  dueHasTime = true,
  dueReminder,
  anchorRect,
  onChange,
  onReminderChange,
  onClose
}) => {
  const popoverRef = useRef<HTMLDivElement>(null)

  const initialDate = useMemo(() => {
    if (dueAt) {
      const parsed = new Date(dueAt)
      if (!Number.isNaN(parsed.getTime())) return parsed
    }
    const def = new Date()
    def.setHours(18, 0, 0, 0)
    return def
  }, [dueAt])

  const [selectedDate, setSelectedDate] = useState<Date>(initialDate)
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear())
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth())
  const [hasTime, setHasTime] = useState<boolean>(dueAt ? (dueHasTime ?? true) : true)
  const [dateInput, setDateInput] = useState<string>(() => formatDateInput(initialDate))
  const [timeInput, setTimeInput] = useState<string>(() =>
    dueAt && dueHasTime !== false ? formatTime24(initialDate) : '18:00'
  )

  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: anchorRect ? anchorRect.bottom + 6 : 180,
    left: anchorRect ? anchorRect.left : 200
  })

  useLayoutEffect(() => {
    if (!anchorRect) return
    const width = 272
    const height = 385
    let left = anchorRect.left
    let top = anchorRect.bottom + 6
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12)
    }
    if (top + height > window.innerHeight - 12) {
      top = Math.max(12, anchorRect.top - height - 6)
    }
    setPos({ top, left })
  }, [anchorRect])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    const handleMouseDown = (e: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('mousedown', handleMouseDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('mousedown', handleMouseDown)
    }
  }, [onClose])

  const applyDateAndTime = (baseDate: Date, includeTime: boolean, timeStr: string): void => {
    const next = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate()
    )
    if (includeTime) {
      const parsedTime = parseTimeInput(timeStr) || { hours: 18, minutes: 0 }
      next.setHours(parsedTime.hours, parsedTime.minutes, 0, 0)
    } else {
      next.setHours(23, 59, 59, 0)
    }
    setSelectedDate(next)
    setDateInput(formatDateInput(next))
    onChange(next.toISOString(), includeTime)
  }

  const handleDateInputCommit = (): void => {
    const parsed = parseDateInput(dateInput)
    if (!parsed) {
      setDateInput(formatDateInput(selectedDate))
      return
    }
    const next = new Date(parsed.year, parsed.month, parsed.day)
    setViewYear(parsed.year)
    setViewMonth(parsed.month)
    applyDateAndTime(next, hasTime, timeInput)
  }

  const handleTimeInputCommit = (): void => {
    const parsed = parseTimeInput(timeInput)
    if (!parsed) {
      setTimeInput(formatTime24(selectedDate))
      return
    }
    const formatted = `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`
    setTimeInput(formatted)
    setHasTime(true)
    applyDateAndTime(selectedDate, true, formatted)
  }

  const handlePickCalendarDay = (year: number, month: number, day: number): void => {
    const picked = new Date(year, month, day)
    setViewYear(picked.getFullYear())
    setViewMonth(picked.getMonth())
    applyDateAndTime(picked, hasTime, timeInput)
  }

  const handleToday = (): void => {
    const today = new Date()
    setViewYear(today.getFullYear())
    setViewMonth(today.getMonth())
    applyDateAndTime(today, hasTime, timeInput)
  }

  const handleToggleHasTime = (): void => {
    const nextHasTime = !hasTime
    setHasTime(nextHasTime)
    applyDateAndTime(selectedDate, nextHasTime, timeInput)
  }

  const reminderOn = Boolean(dueAt && dueReminder)

  const handleToggleReminder = (): void => {
    onReminderChange(
      reminderOn
        ? undefined
        : { minutesBefore: KANBAN_REMINDER_MINUTES, armedAt: new Date().toISOString() }
    )
  }

  // Build calendar cells (6 weeks max = 42 cells or 35 cells)
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1)
    const startWeekday = firstOfMonth.getDay() // 0 = Sunday
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate()

    const cells: Array<{
      year: number
      month: number
      day: number
      outside: boolean
    }> = []

    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i
      const prevDate = new Date(viewYear, viewMonth - 1, d)
      cells.push({
        year: prevDate.getFullYear(),
        month: prevDate.getMonth(),
        day: prevDate.getDate(),
        outside: true
      })
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        year: viewYear,
        month: viewMonth,
        day: d,
        outside: false
      })
    }

    const totalSlots = cells.length <= 35 ? 35 : 42
    const remaining = totalSlots - cells.length
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(viewYear, viewMonth + 1, d)
      cells.push({
        year: nextDate.getFullYear(),
        month: nextDate.getMonth(),
        day: nextDate.getDate(),
        outside: true
      })
    }

    return cells
  }, [viewYear, viewMonth])

  const todayDate = new Date()
  const isSameDay = (y1: number, m1: number, d1: number, d2: Date): boolean =>
    y1 === d2.getFullYear() && m1 === d2.getMonth() && d1 === d2.getDate()

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Selecionar prazo"
      style={{ top: pos.top, left: pos.left }}
      className="fixed z-50 w-[272px] p-[10px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-winess-menu select-none text-[var(--text)]"
    >
      {/* Date + Time Inputs */}
      <div className="grid grid-cols-[1fr_78px] gap-[6px] mb-[10px]">
        <input
          type="text"
          value={dateInput}
          aria-label="Data do prazo (dd/mm/aaaa)"
          placeholder="dd/mm/aaaa"
          onChange={(e) => setDateInput(e.target.value)}
          onBlur={handleDateInputCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleDateInputCommit()
            }
          }}
          className="h-[30px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] focus:outline-none focus:border-[var(--accent-focus)] focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
        <input
          type="text"
          value={timeInput}
          disabled={!hasTime}
          aria-label="Horário do prazo (HH:mm)"
          placeholder="18:00"
          onChange={(e) => setTimeInput(e.target.value)}
          onBlur={handleTimeInputCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleTimeInputCommit()
            }
          }}
          className={`h-[30px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent-focus)] focus:ring-2 focus:ring-[var(--accent-ring)] ${
            !hasTime ? 'opacity-45 cursor-not-allowed' : ''
          }`}
        />
      </div>

      {/* Month Navigation */}
      <div className="flex items-center text-[12.5px] font-medium px-[2px] pb-[6px]">
        <span>
          {MONTHS_PT[viewMonth]} {viewYear}
        </span>
        <div className="ml-auto flex items-center gap-[2px] text-[var(--muted)]">
          <button
            type="button"
            onClick={handleToday}
            className="text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] font-normal mr-[6px] px-1.5 py-0.5 rounded hover:bg-[var(--hover)] cursor-pointer"
          >
            Hoje
          </button>
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => {
              const prev = new Date(viewYear, viewMonth - 1, 1)
              setViewYear(prev.getFullYear())
              setViewMonth(prev.getMonth())
            }}
            className="w-[22px] h-[22px] grid place-items-center rounded hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
          >
            <svg
              className="w-[14px] h-[14px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 7l-5 5 5 5" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => {
              const next = new Date(viewYear, viewMonth + 1, 1)
              setViewYear(next.getFullYear())
              setViewMonth(next.getMonth())
            }}
            className="w-[22px] h-[22px] grid place-items-center rounded hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
          >
            <svg
              className="w-[14px] h-[14px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 8l4 4-4 4" />
            </svg>
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-[1px] text-center text-[12px]">
        {WEEKDAY_HEADERS.map((d, idx) => (
          <b
            key={idx}
            className="font-normal text-[var(--faint)] text-[11px] h-[24px] leading-[24px]"
          >
            {d}
          </b>
        ))}
        {calendarDays.map((cell, idx) => {
          const isToday = isSameDay(cell.year, cell.month, cell.day, todayDate)
          const isSelected = Boolean(
            dueAt && isSameDay(cell.year, cell.month, cell.day, selectedDate)
          )
          return (
            <button
              key={`${cell.year}-${cell.month}-${cell.day}-${idx}`}
              type="button"
              onClick={() => handlePickCalendarDay(cell.year, cell.month, cell.day)}
              className={`h-[30px] leading-[30px] rounded-[6px] transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--accent)] text-white font-semibold'
                  : isToday
                    ? 'text-[var(--red-text)] font-semibold hover:bg-[var(--hover)]'
                    : cell.outside
                      ? 'text-[var(--faint)] opacity-60 hover:bg-[var(--hover)]'
                      : 'text-[var(--text)] hover:bg-[var(--hover)]'
              }`}
            >
              {cell.day}
            </button>
          )
        })}
      </div>

      {/* Options */}
      <div className="border-t border-[var(--line)] mt-[8px] pt-[6px]">
        {/* Incluir horário */}
        <button
          type="button"
          role="switch"
          aria-checked={hasTime}
          aria-label="Incluir horário"
          onClick={handleToggleHasTime}
          className="w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          <span>Incluir horário</span>
          <span className="ml-auto flex items-center">
            <span
              className={`w-[26px] h-[15px] rounded-full relative transition-colors ${
                hasTime ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
              }`}
            >
              <span
                className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
                  hasTime ? 'left-[13px]' : 'left-[2px]'
                }`}
              />
            </span>
          </span>
        </button>

        {/* Lembrete de prazo */}
        <button
          type="button"
          role="switch"
          aria-checked={reminderOn}
          disabled={!dueAt}
          onClick={handleToggleReminder}
          className={`w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] ${
            dueAt
              ? 'text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer'
              : 'text-[var(--muted)] cursor-default'
          }`}
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4" />
          </svg>
          <span>{hasTime ? 'Lembrar 30 min antes' : 'Lembrar no dia, às 9h'}</span>
          <span className="ml-auto flex items-center">
            {dueAt ? (
              <span
                className={`w-[26px] h-[15px] rounded-full relative transition-colors ${
                  reminderOn ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
                }`}
              >
                <span
                  className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
                    reminderOn ? 'left-[13px]' : 'left-[2px]'
                  }`}
                />
              </span>
            ) : (
              <span className="text-[11px]">Defina um prazo</span>
            )}
          </span>
        </button>

        <div className="h-[1px] bg-[var(--line)] my-[4px] mx-[2px]" />

        {/* Limpar */}
        <button
          type="button"
          onClick={() => {
            onChange(undefined, undefined)
            onClose()
          }}
          className="w-full flex items-center gap-[9px] h-[30px] px-[9px] rounded-[6px] text-[13px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
        >
          <svg
            className="w-[14px] h-[14px] text-[var(--muted)] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
          <span>Limpar</span>
        </button>
      </div>
    </div>
  )
}
