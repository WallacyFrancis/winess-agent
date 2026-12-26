import React from 'react'
import { Bell } from 'lucide-react'

export const ReminderBell: React.FC = () => (
  <span
    role="img"
    aria-label="Lembrete ativo"
    title="Lembrete ativo"
    className="inline-flex shrink-0 text-[var(--muted)]"
  >
    <Bell className="w-[11px] h-[11px]" />
  </span>
)
