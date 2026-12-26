import React from 'react'
import { Check, Shield } from 'lucide-react'

interface PermissionLevelCardProps {
  title: string
  description: string
  selected: boolean
  showIcon?: boolean
  tabIndex: number
  buttonRef?: (el: HTMLButtonElement | null) => void
  onSelect: () => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void
}

export const PermissionLevelCard: React.FC<PermissionLevelCardProps> = ({
  title,
  description,
  selected,
  showIcon = false,
  tabIndex,
  buttonRef,
  onSelect,
  onKeyDown
}) => {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`relative rounded-[8px] py-[11px] px-[12px] text-left transition-all cursor-pointer select-none flex flex-col justify-start focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        selected
          ? 'border border-[var(--accent)] shadow-[0_0_0_1px_var(--accent)] bg-[color-mix(in_srgb,var(--accent-soft)_65%,var(--field))]'
          : 'bg-[var(--field)] border border-[var(--fieldline)] hover:border-[var(--line-strong)]'
      }`}
    >
      {selected && (
        <span className="absolute top-[9px] right-[9px] w-[16px] h-[16px] rounded-full bg-[var(--accent)] text-white grid place-items-center">
          <Check className="w-[10px] h-[10px]" strokeWidth={2.5} />
        </span>
      )}
      <div className="flex items-center gap-[6px] pr-[18px]">
        {showIcon && (
          <Shield
            className={`w-[14px] h-[14px] shrink-0 ${
              selected ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
            }`}
            strokeWidth={1.75}
          />
        )}
        <span className="text-[12.5px] font-semibold text-[var(--text)] leading-snug">{title}</span>
      </div>
      <p className="text-[11.5px] text-[var(--muted)] mt-[4px] leading-[1.4]">{description}</p>
    </button>
  )
}
