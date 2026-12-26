import React from 'react'
import { Check } from 'lucide-react'
import type { AppearanceTheme } from '../../types'

interface ThemeCardProps {
  value: AppearanceTheme
  label: string
  selected: boolean
  onSelect: (value: AppearanceTheme) => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void
  buttonRef?: (el: HTMLButtonElement | null) => void
}

export const ThemeCard: React.FC<ThemeCardProps> = ({
  value,
  label,
  selected,
  onSelect,
  onKeyDown,
  buttonRef
}) => {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      tabIndex={selected ? 0 : -1}
      onClick={() => onSelect(value)}
      onKeyDown={onKeyDown}
      className={`relative w-[120px] h-[78px] rounded-[8px] overflow-hidden text-left transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        selected
          ? 'border border-[var(--accent)] shadow-[0_0_0_1px_var(--accent)]'
          : 'border border-[var(--line)] hover:border-[var(--fieldline)]'
      }`}
    >
      {value === 'dark' && (
        <div className="w-full h-full bg-[#0c0c0e] flex flex-col justify-between">
          <div className="flex flex-1 min-h-0">
            <div className="w-[30px] bg-[#111114] border-r border-white/[0.08] p-[6px] flex flex-col gap-[4px]">
              <span className="h-[4px] w-full rounded-[2px] bg-[#6366f1]" />
              <span className="h-[4px] w-[75%] rounded-[2px] bg-white/[0.16]" />
              <span className="h-[4px] w-[60%] rounded-[2px] bg-white/[0.12]" />
            </div>
            <div className="flex-1 p-[7px] flex flex-col gap-[5px]">
              <span className="h-[5px] w-[55%] self-end rounded-[3px] bg-white/[0.16]" />
              <span className="h-[4px] w-[82%] rounded-[2px] bg-[#e8e8ec]/75" />
              <span className="h-[4px] w-[48%] rounded-[2px] bg-[#6366f1]/80" />
            </div>
          </div>
          <div className="px-[8px] py-[4px] border-t border-white/[0.06] bg-[#111114] text-[11px] font-medium text-[#e8e8ec] leading-none">
            {label}
          </div>
        </div>
      )}

      {value === 'light' && (
        <div className="w-full h-full bg-[#fafafa] text-[#18181b] flex flex-col justify-between">
          <div className="flex flex-1 min-h-0">
            <div className="w-[30px] bg-[#f1f1f3] border-r border-black/[0.08] p-[6px] flex flex-col gap-[4px]">
              <span className="h-[4px] w-full rounded-[2px] bg-[#4f46e5]" />
              <span className="h-[4px] w-[75%] rounded-[2px] bg-[#18181b]/20" />
              <span className="h-[4px] w-[60%] rounded-[2px] bg-[#18181b]/15" />
            </div>
            <div className="flex-1 p-[7px] flex flex-col gap-[5px]">
              <span className="h-[5px] w-[55%] self-end rounded-[3px] bg-[#18181b]/15" />
              <span className="h-[4px] w-[82%] rounded-[2px] bg-[#18181b]/60" />
              <span className="h-[4px] w-[48%] rounded-[2px] bg-[#4f46e5]" />
            </div>
          </div>
          <div className="px-[8px] py-[4px] border-t border-black/[0.07] bg-[#fafafa] text-[11px] font-medium text-[#18181b] leading-none">
            {label}
          </div>
        </div>
      )}

      {value === 'system' && (
        <div
          className="w-full h-full relative flex flex-col justify-between"
          style={{
            background: 'linear-gradient(135deg, #0c0c0e 0%, #0c0c0e 50%, #fafafa 50%, #fafafa 100%)'
          }}
        >
          <div className="flex flex-1 min-h-0 relative">
            {/* Lado escuro (superior esquerdo) */}
            <div className="w-[50%] p-[7px] flex flex-col gap-[4px]">
              <span className="h-[4px] w-[75%] rounded-[2px] bg-[#6366f1]" />
              <span className="h-[4px] w-[65%] rounded-[2px] bg-[#e8e8ec]/60" />
              <span className="h-[4px] w-[45%] rounded-[2px] bg-white/20" />
            </div>
            {/* Lado claro (inferior direito) */}
            <div className="w-[50%] p-[7px] flex flex-col justify-end items-end gap-[4px]">
              <span className="h-[4px] w-[65%] rounded-[2px] bg-[#18181b]/20" />
              <span className="h-[4px] w-[80%] rounded-[2px] bg-[#18181b]/55" />
              <span className="h-[4px] w-[55%] rounded-[2px] bg-[#4f46e5]" />
            </div>
          </div>
          <div className="px-[8px] py-[4px] border-t border-white/[0.08] bg-[#18181c]/90 text-[11px] font-medium text-[#e8e8ec] leading-none">
            {label}
          </div>
        </div>
      )}

      {selected && (
        <span
          aria-hidden="true"
          className="absolute top-[6px] right-[6px] w-[16px] h-[16px] rounded-full bg-[var(--accent)] text-white grid place-items-center shadow-sm"
        >
          <Check className="w-[10px] h-[10px]" strokeWidth={2.5} />
        </span>
      )}
    </button>
  )
}
