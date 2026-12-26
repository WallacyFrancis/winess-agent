import React, { useEffect, useId } from 'react'

interface ConfirmDeleteRunningModalProps {
  onConfirm: () => void
  onCancel: () => void
}

export const ConfirmDeleteRunningModal: React.FC<ConfirmDeleteRunningModalProps> = ({
  onConfirm,
  onCancel
}) => {
  const titleId = useId()

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-[60] bg-[rgba(5,5,7,.55)] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[340px] bg-[var(--raise)] border border-[var(--line)] rounded-[10px] p-5 shadow-2xl flex flex-col gap-4 text-[var(--text)]"
      >
        <h2 id={titleId} className="text-[14px] font-semibold leading-[1.4]">
          O agente será interrompido. Excluir tarefa?
        </h2>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-[30px] px-3 rounded-[7px] text-[12.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            autoFocus
            onClick={onConfirm}
            className="h-[30px] px-3 rounded-[7px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] hover:bg-[var(--red-soft-hover)] cursor-pointer"
          >
            Excluir tarefa
          </button>
        </div>
      </div>
    </div>
  )
}
