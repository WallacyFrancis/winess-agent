import React from 'react'
import { X } from 'lucide-react'
import { getNoticeContent, getUpdateBadge, PendingUpdate } from './updateNoticeUtils'

export interface UpdateBannerProps {
  pending: PendingUpdate
  busy: boolean
  onAction: () => void
  onDismiss: () => void
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  pending,
  busy,
  onAction,
  onDismiss
}) => {
  const { message, progress, actionLabel, action } = getNoticeContent(pending)

  return (
    <div className="flex items-center gap-[10px] min-h-[34px] min-w-0 px-[16px] bg-[var(--side)] border-b border-[var(--line)] text-[12.5px] text-[var(--text)] select-none">
      <span
        aria-hidden="true"
        className={`w-[6px] h-[6px] rounded-full shrink-0 ${getUpdateBadge(pending).dotClass}`}
      />
      <span role="status" className="truncate">
        {message}
      </span>
      {progress && (
        <span className="font-mono text-[11.5px] text-[var(--muted)] shrink-0">{progress}</span>
      )}
      <span className="flex-1" />
      <button
        type="button"
        onClick={onAction}
        // "Ver detalhes" segue disponível enquanto o download (ação pendente) não termina.
        disabled={busy && action !== 'details'}
        className="h-[24px] px-[10px] rounded-[6px] bg-[var(--accent)] text-white text-[12px] font-medium shrink-0 hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
      >
        {actionLabel}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dispensar aviso de atualização"
        className="w-[24px] h-[24px] rounded-[6px] grid place-items-center shrink-0 text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
      >
        <X strokeWidth={1.7} className="w-[13px] h-[13px]" />
      </button>
    </div>
  )
}
