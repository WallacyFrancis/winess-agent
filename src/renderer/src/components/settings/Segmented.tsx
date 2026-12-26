import React from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  tag?: string
}

interface SegmentedProps<T extends string> {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (value: T) => void
  ariaLabel: string
  disabled?: boolean
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false
}: SegmentedProps<T>): React.ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="p-[3px] rounded-[9px] bg-[var(--field)] border border-[var(--fieldline)] inline-flex items-center gap-[2px] shrink-0"
    >
      {options.map((opt) => {
        const isActive = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            disabled={disabled}
            onClick={() => {
              if (!disabled && opt.value !== value) {
                onChange(opt.value)
              }
            }}
            className={`h-[26px] px-[10px] rounded-[6px] text-[12px] whitespace-nowrap inline-flex items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            } ${
              isActive
                ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <span>{opt.label}</span>
            {opt.tag && (
              <span className="h-[16px] px-[5px] ml-[6px] rounded-[4px] bg-[var(--hover)] text-[10px] text-[var(--faint)] font-medium inline-flex items-center">
                {opt.tag}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
