import React, { useMemo } from 'react'
import { Check } from 'lucide-react'

export type SettingsSaveState = 'saved' | 'saving' | 'error'

interface SettingsHeaderProps {
  title: string
  description: string
  saveState: SettingsSaveState
  lastSavedAt: string | null
}

export const SettingsHeader: React.FC<SettingsHeaderProps> = ({
  title,
  description,
  saveState,
  lastSavedAt
}) => {
  const savedAtTitle = useMemo(() => {
    if (!lastSavedAt) return 'Alterações salvas automaticamente'
    try {
      const formatted = new Date(lastSavedAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
      return `Último salvamento às ${formatted}`
    } catch {
      return 'Alterações salvas automaticamente'
    }
  }, [lastSavedAt])

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[15px] font-semibold text-[var(--text)] leading-snug">{title}</h1>
        <p className="text-[12px] text-[var(--muted)] mt-[2px]">{description}</p>
      </div>

      <div className="flex items-center gap-[6px] shrink-0 pt-[2px]">
        {saveState === 'saved' ? (
          <span
            title={savedAtTitle}
            className="inline-flex items-center gap-[5px] text-[12px] text-[var(--muted)] select-none"
          >
            <Check strokeWidth={1.6} className="w-[14px] h-[14px] text-[var(--green)] shrink-0" />
            <span>Salvo automaticamente</span>
          </span>
        ) : saveState === 'saving' ? (
          <span className="text-[12px] text-[var(--muted)] select-none">Salvando…</span>
        ) : (
          <span className="text-[12px] text-[var(--red-text)] select-none">Falha ao salvar</span>
        )}
      </div>
    </div>
  )
}
