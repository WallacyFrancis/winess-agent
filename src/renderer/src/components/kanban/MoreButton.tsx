import React from 'react'
import { MoreHorizontal } from 'lucide-react'

interface MoreButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  active?: boolean
}

/**
 * Shared "⋯" button (drawer and columns): 28×28 hit area, radius 6, 16px icon, stroke 1.75.
 * Color --muted → --text on hover, background --raise on hover.
 */
export const MoreButton = React.forwardRef<HTMLButtonElement, MoreButtonProps>(
  ({ active = false, className = '', ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      {...rest}
      className={`w-[28px] h-[28px] rounded-[6px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        active
          ? 'bg-[var(--raise)] text-[var(--text)]'
          : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--raise)]'
      } ${className}`}
    >
      <MoreHorizontal className="w-[16px] h-[16px]" strokeWidth={1.75} />
    </button>
  )
)
MoreButton.displayName = 'MoreButton'
