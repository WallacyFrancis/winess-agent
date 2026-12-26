import React from 'react'

interface SettingRowProps {
  title: React.ReactNode
  description?: React.ReactNode
  indent?: boolean
  disabled?: boolean
  className?: string
  children: React.ReactNode
}

export const SettingRow: React.FC<SettingRowProps> = ({
  title,
  description,
  indent = false,
  disabled = false,
  className = '',
  children
}) => {
  return (
    <div
      className={`py-[12px] px-[14px] flex items-center justify-between gap-4 ${
        disabled ? 'opacity-50' : ''
      } ${className}`}
    >
      <div className={`min-w-0 flex-1 ${indent ? 'pl-[26px]' : ''}`}>
        <div className="text-[13px] font-medium text-[var(--text)] leading-snug">{title}</div>
        {description && (
          <div className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">
            {description}
          </div>
        )}
      </div>
      <div className={`flex items-center gap-2 shrink-0 ${disabled ? 'pointer-events-none' : ''}`}>
        {children}
      </div>
    </div>
  )
}
