import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  formatBytes,
  getPrivacyCategory,
  PrivacyCategoryId,
  PrivacyClearResult
} from '../../../../shared/privacy'
import {
  cleanPrivacyError,
  PRIVACY_CATEGORY_LABELS,
  PRIVACY_CLEAR_CONSEQUENCES
} from './privacyUtils'

interface PrivacyClearModalProps {
  category: PrivacyCategoryId
  bytes: number
  onClose: () => void
  onCleared: (result: PrivacyClearResult) => void
}

export const PrivacyClearModal: React.FC<PrivacyClearModalProps> = ({
  category,
  bytes,
  onClose,
  onCleared
}) => {
  const [clearing, setClearing] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const { destructive } = getPrivacyCategory(category)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !clearing) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clearing, onClose])

  const handleClear = async (): Promise<void> => {
    if (clearing) return
    setClearing(true)
    setError(null)
    try {
      const result = await window.winessAPI.privacy.clear({ categories: [category] })
      if (result.failed) {
        setError(result.failed.error)
        return
      }
      onCleared(result)
    } catch (err) {
      setError(cleanPrivacyError(err, 'Não foi possível limpar os dados.'))
    } finally {
      setClearing(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 grid place-items-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !clearing) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-clear-title"
        className="w-full max-w-[420px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] shadow-winess-modal overflow-hidden"
      >
        <div className="px-[20px] pt-[20px] pb-[16px]">
          <div className="flex items-start gap-[12px]">
            <span className="w-[34px] h-[34px] rounded-full bg-[var(--red-soft)] grid place-items-center text-[var(--red-text)] shrink-0">
              <AlertTriangle strokeWidth={1.7} className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <h2
                id="privacy-clear-title"
                className="text-[14.5px] font-semibold text-[var(--text)] leading-snug"
              >
                Limpar &ldquo;{PRIVACY_CATEGORY_LABELS[category]}&rdquo;?
              </h2>
              <p className="text-[12.5px] text-[var(--muted)] mt-[4px] leading-relaxed">
                {PRIVACY_CLEAR_CONSEQUENCES[category]}
              </p>
              <p className="text-[12px] text-[var(--faint)] mt-[6px] font-mono">
                {formatBytes(bytes)}
              </p>
            </div>
          </div>

          {destructive && (
            <label className="mt-[14px] flex items-center gap-[8px] text-[12.5px] text-[var(--text)] cursor-pointer">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={clearing}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Entendo que isso não pode ser desfeito
            </label>
          )}

          {error && (
            <div
              role="alert"
              className="mt-[12px] px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-[8px] px-[20px] py-[12px] border-t border-[var(--line)] bg-[var(--hover)]">
          <button
            ref={cancelRef}
            type="button"
            disabled={clearing}
            onClick={onClose}
            className="h-[30px] px-[12px] rounded-[7px] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover-strong)] transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={clearing || (destructive && !acknowledged)}
            onClick={handleClear}
            className="h-[30px] px-[12px] rounded-[7px] bg-[var(--red)] hover:opacity-95 text-white text-[12.5px] font-medium transition-opacity disabled:opacity-50"
          >
            {clearing ? 'Limpando…' : 'Limpar'}
          </button>
        </div>
      </div>
    </div>
  )
}
