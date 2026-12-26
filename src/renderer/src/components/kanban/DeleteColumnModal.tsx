import React, { useEffect, useState } from 'react'
import { KanbanColumn } from '../../types'
import { InlineSelect } from '../shared/InlineSelect'

interface DeleteColumnModalProps {
  column: KanbanColumn
  otherColumns: KanbanColumn[]
  defaultTargetColumnId: string
  onConfirm: (targetColumnId: string) => void
  onCancel: () => void
}

export const DeleteColumnModal: React.FC<DeleteColumnModalProps> = ({
  column,
  otherColumns,
  defaultTargetColumnId,
  onConfirm,
  onCancel
}) => {
  const [targetId, setTargetId] = useState<string>(
    defaultTargetColumnId || otherColumns[0]?.id || ''
  )

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCancel])

  const cardCount = column.cardIds.length

  return (
    <div
      className="fixed inset-0 z-50 bg-[rgba(5,5,7,.55)] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Excluir ‘${column.title}’?`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] bg-[var(--raise)] border border-[var(--line)] rounded-[10px] p-5 shadow-2xl flex flex-col gap-3.5 text-[var(--text)]"
      >
        <div className="text-[14px] font-semibold leading-[1.4]">
          Excluir ‘{column.title}’? {cardCount} cartões serão movidos para:
        </div>

        <InlineSelect
          ariaLabel="Mover cartões para coluna"
          value={targetId}
          onChange={(val) => setTargetId(val)}
          className="w-full justify-between h-[34px] px-3 rounded-[8px] bg-[var(--field)] hover:bg-[var(--hover)] text-[13px]"
          options={otherColumns.map((col) => ({
            value: col.id,
            label: `${col.emoji ? `${col.emoji} ` : ''}${col.title}`
          }))}
        />

        <div className="flex items-center justify-end gap-2 mt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-[30px] px-3 rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(targetId)}
            className="h-[30px] px-3 rounded-[8px] text-[12.5px] font-medium bg-[var(--red-soft)] text-[var(--red-text)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
          >
            Excluir coluna
          </button>
        </div>
      </div>
    </div>
  )
}
