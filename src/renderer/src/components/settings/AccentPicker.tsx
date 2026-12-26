import React, { useRef } from 'react'
import type { AppearanceAccent } from '../../types'
import { APPEARANCE_ACCENT_OPTIONS, accentVars } from './appearanceUtils'

interface AccentPickerProps {
  value: AppearanceAccent
  resolvedTheme: 'dark' | 'light'
  onChange: (accent: AppearanceAccent) => void
}

export const AccentPicker: React.FC<AccentPickerProps> = ({ value, resolvedTheme, onChange }) => {
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([])
  const activeOption =
    APPEARANCE_ACCENT_OPTIONS.find((opt) => opt.id === value) ?? APPEARANCE_ACCENT_OPTIONS[0]

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>): void => {
    const count = APPEARANCE_ACCENT_OPTIONS.length
    let nextIndex: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % count
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count
    }
    if (nextIndex !== null) {
      e.preventDefault()
      const nextOpt = APPEARANCE_ACCENT_OPTIONS[nextIndex]
      onChange(nextOpt.id)
      buttonsRef.current[nextIndex]?.focus()
    }
  }

  return (
    <div className="flex items-center gap-[12px]">
      <div role="radiogroup" aria-label="Cor de destaque" className="flex items-center gap-[10px]">
        {APPEARANCE_ACCENT_OPTIONS.map((opt, index) => {
          const isActive = opt.id === value
          const swatchColor = accentVars(opt.id, resolvedTheme)['--accent']
          return (
            <button
              key={opt.id}
              ref={(el) => {
                buttonsRef.current[index] = el
              }}
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={opt.label}
              title={opt.label}
              tabIndex={isActive ? 0 : -1}
              onClick={() => {
                if (opt.id !== value) {
                  onChange(opt.id)
                }
              }}
              onKeyDown={(e) => handleKeyDown(index, e)}
              style={{
                backgroundColor: swatchColor,
                boxShadow: isActive
                  ? `0 0 0 2px var(--raise), 0 0 0 4px ${swatchColor}`
                  : undefined
              }}
              className="w-[20px] h-[20px] rounded-full shrink-0 cursor-pointer transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            />
          )
        })}
      </div>

      <span className="text-[12px] text-[var(--faint)] select-none min-w-[46px]">
        {activeOption.label}
      </span>
    </div>
  )
}
