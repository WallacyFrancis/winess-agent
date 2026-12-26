import React from 'react'

interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  ariaLabel: string
  id?: string
  title?: string
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  id,
  title
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={() => {
        if (!disabled) {
          onChange(!checked)
        }
      }}
      className={`w-[34px] h-[20px] rounded-full relative transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${
        checked
          ? 'bg-[var(--accent)]'
          : 'bg-[var(--switch-off)] border border-[var(--fieldline)]'
      }`}
    >
      <span
        className={`w-[14px] h-[14px] rounded-full absolute top-1/2 -translate-y-1/2 transition-all ${
          checked ? 'left-[17px] bg-white' : 'left-[2px] bg-[var(--knob-off)]'
        }`}
      />
    </button>
  )
}
