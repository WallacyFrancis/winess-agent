import React from 'react'
import { WinessLogo } from '../WinessLogo'

interface NotificationPreviewProps {
  showPreview: boolean
  enabled: boolean
}

export const NotificationPreview: React.FC<NotificationPreviewProps> = ({
  showPreview,
  enabled
}) => {
  return (
    <div className={`px-[14px] pt-[10px] pb-[14px] ${enabled ? '' : 'opacity-50'}`}>
      <div className="text-[11px] font-medium text-[var(--faint)] mb-[6px]">Prévia</div>
      <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg)] p-[14px] flex justify-center min-w-0">
        <div className="w-[360px] max-w-full rounded-[10px] bg-[var(--drag-card)] border border-[var(--menuline)] shadow-winess-menu px-[12px] pt-[10px] pb-[11px]">
          <div className="flex items-center gap-[6px] text-[10.5px] text-[var(--faint)] leading-none">
            <WinessLogo size={13} />
            <span className="text-[var(--muted)] font-medium">Winess Agent</span>
            <span className="ml-auto">agora</span>
          </div>
          <div className="text-[12.5px] font-semibold text-[var(--text)] mt-[7px] tracking-[-0.01em] leading-[1.35]">
            {showPreview ? 'Resposta pronta · proj-a' : 'Resposta pronta'}
          </div>
          <div className="text-[11.5px] text-[var(--muted)] mt-[1px] leading-[1.4] truncate">
            {showPreview
              ? 'Codex terminou: Use este comando no terminal do projeto…'
              : 'Codex terminou'}
          </div>
        </div>
      </div>
    </div>
  )
}
