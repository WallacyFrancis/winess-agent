import React, { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { MAX_COMMAND_LIST_SIZE, MAX_COMMAND_PREFIX_LENGTH } from '../../../../shared/settings'
import {
  CommandChipTone,
  CommandDraftValidation,
  isCommandListFull,
  validateCommandChipDraft
} from './permissionsUtils'

interface CommandChipsProps {
  tone: CommandChipTone
  title: string
  hint: string
  commands: readonly string[]
  /** Tenta adicionar o comando; devolve mensagem de erro (rejeitado) ou aviso (aceito). */
  onAdd: (command: string) => { error?: string; notice?: string }
  onRemove: (command: string) => void
}

export const CommandChips: React.FC<CommandChipsProps> = ({
  tone,
  title,
  hint,
  commands,
  onAdd,
  onRemove
}) => {
  const danger = tone === 'danger'
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const addButtonRef = useRef<HTMLButtonElement | null>(null)
  const closedRef = useRef(false)
  const full = isCommandListFull(commands)

  const closeInput = (focusButton: boolean): void => {
    closedRef.current = true
    setEditing(false)
    setDraft('')
    if (focusButton) {
      requestAnimationFrame(() => addButtonRef.current?.focus())
    }
  }

  // Tenta confirmar; devolve true se o input deve fechar.
  const commit = (validation: CommandDraftValidation): boolean => {
    if (validation.status === 'empty') {
      setError(null)
      return true
    }
    if (validation.status === 'invalid') {
      setError(validation.error)
      return false
    }
    const result = onAdd(validation.value)
    if (result.error) {
      setError(result.error)
      return false
    }
    setError(null)
    setNotice(result.notice ?? null)
    return true
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (commit(validateCommandChipDraft(draft, commands))) closeInput(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setError(null)
      closeInput(true)
    }
  }

  const handleBlur = (): void => {
    if (closedRef.current) return
    const validation = validateCommandChipDraft(draft, commands)
    if (validation.status === 'valid') {
      commit(validation)
    } else {
      setError(null)
    }
    closeInput(false)
  }

  const chipClass = danger
    ? 'bg-[var(--red-soft)] border border-[var(--red-line)] text-[var(--red-text)]'
    : 'bg-[var(--field)] border border-[var(--fieldline)] text-[var(--text)]'
  const removeLabel = danger ? 'Remover comando bloqueado' : 'Remover comando permitido'

  return (
    <div className="py-[12px] px-[14px] flex flex-col gap-[8px]">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[var(--text)] leading-snug">{title}</div>
        <div className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">{hint}</div>
      </div>

      <div className="flex flex-wrap items-center gap-[6px]">
        {commands.map((cmd) => (
          <span
            key={cmd}
            className={`font-mono text-[11.5px] h-[24px] px-[8px] rounded-[6px] inline-flex items-center gap-[5px] ${chipClass}`}
          >
            {cmd}
            <button
              type="button"
              aria-label={`${removeLabel} ${cmd}`}
              onClick={() => {
                setNotice(null)
                onRemove(cmd)
              }}
              className="inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-[3px]"
            >
              <X
                className={`w-[10px] h-[10px] ${
                  danger
                    ? 'text-[var(--red-text)] opacity-75 hover:opacity-100'
                    : 'text-[var(--faint)] hover:text-[var(--text)]'
                }`}
              />
            </button>
          </span>
        ))}

        {editing ? (
          <input
            type="text"
            autoFocus
            value={draft}
            maxLength={MAX_COMMAND_PREFIX_LENGTH}
            aria-label={danger ? 'Novo comando sempre bloqueado' : 'Novo comando sempre permitido'}
            placeholder={danger ? 'Ex.: git reset --hard' : 'Ex.: pnpm test'}
            onChange={(e) => {
              setDraft(e.target.value.replace(/[\r\n]+/g, ''))
              if (error) setError(null)
            }}
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
            className="h-[24px] w-[170px] px-[8px] rounded-[6px] font-mono text-[11.5px] bg-[var(--field)] border border-[var(--accent)] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
          />
        ) : (
          <button
            ref={addButtonRef}
            type="button"
            disabled={full}
            title={full ? `Limite máximo de ${MAX_COMMAND_LIST_SIZE} comandos atingido` : undefined}
            onClick={() => {
              closedRef.current = false
              setError(null)
              setNotice(null)
              setEditing(true)
            }}
            className="h-[24px] px-[8px] rounded-[6px] inline-flex items-center gap-[4px] text-[11.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-transparent hover:border-[var(--fieldline)] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <Plus className="w-[12px] h-[12px]" />
            Adicionar
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-[11.5px] text-[var(--red-text)] leading-snug">
          {error}
        </p>
      )}
      {!error && notice && (
        <p role="status" className="text-[11.5px] text-[var(--muted)] leading-snug">
          {notice}
        </p>
      )}
    </div>
  )
}
