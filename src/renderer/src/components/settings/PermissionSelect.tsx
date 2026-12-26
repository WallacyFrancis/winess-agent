import React from 'react'
import type { PermissionAction } from '../../types'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'

interface PermissionSelectProps {
  value: PermissionAction
  ariaLabel: string
  onChange: (value: PermissionAction) => void
}

const DOT_CLASS: Record<PermissionAction, string> = {
  allow: 'bg-[var(--green)]',
  ask: 'bg-[var(--amber)]',
  deny: 'bg-[var(--red)]'
}

const LABELS: Record<PermissionAction, string> = {
  allow: 'Permitir',
  ask: 'Perguntar',
  deny: 'Bloquear'
}

const OPTIONS: InlineSelectOption[] = (['allow', 'ask', 'deny'] as PermissionAction[]).map(
  (value) => ({
    value,
    label: LABELS[value],
    icon: <span className={`w-[6px] h-[6px] rounded-full shrink-0 ${DOT_CLASS[value]}`} />
  })
)

export const PermissionSelect: React.FC<PermissionSelectProps> = ({
  value,
  ariaLabel,
  onChange
}) => {
  return (
    <InlineSelect
      variant="field"
      align="right"
      className="w-[118px]"
      value={value}
      options={OPTIONS}
      ariaLabel={ariaLabel}
      onChange={(next) => onChange(next as PermissionAction)}
    />
  )
}
