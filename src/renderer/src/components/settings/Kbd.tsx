import React from 'react'

interface KbdProps {
  children: React.ReactNode
  className?: string
}

export const Kbd: React.FC<KbdProps> = ({ children, className = '' }) => {
  return (
    <kbd
      className={`inline-flex items-center justify-center h-[22px] min-w-[22px] px-[6px] rounded-[5px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[11px] text-[var(--text)] leading-none select-none ${className}`}
    >
      {children}
    </kbd>
  )
}
