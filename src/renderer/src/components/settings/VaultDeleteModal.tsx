import React, { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { VaultSecretMeta } from '../../types'
import { formatVaultConsumerLine } from './vaultUtils'

interface VaultDeleteModalProps {
  secret: VaultSecretMeta | null
  onClose: () => void
  onDeleted: (secrets?: VaultSecretMeta[]) => void
}

export const VaultDeleteModal: React.FC<VaultDeleteModalProps> = ({
  secret,
  onClose,
  onDeleted
}) => {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!secret) return
    setDeleting(false)
    setError(null)

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !deleting) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [secret, deleting, onClose])

  if (!secret) return null

  const inUse = secret.usedBy.length > 0

  const handleDelete = async (): Promise<void> => {
    if (deleting) return
    setDeleting(true)
    setError(null)
    try {
      const result = await window.winessAPI.vault.delete({ id: secret.id })
      if (!result.ok) {
        setError(result.error || 'Não foi possível excluir o segredo.')
        return
      }
      onDeleted(result.secrets)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado ao excluir segredo.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 grid place-items-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !deleting) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vault-delete-title"
        className="w-full max-w-[420px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] shadow-winess-modal overflow-hidden"
      >
        <div className="px-[20px] pt-[20px] pb-[16px]">
          <div className="flex items-start gap-[12px]">
            <span className="w-[34px] h-[34px] rounded-full bg-[var(--red-soft)] grid place-items-center text-[var(--red-text)] shrink-0">
              <AlertTriangle strokeWidth={1.7} className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <h2
                id="vault-delete-title"
                className="text-[14.5px] font-semibold text-[var(--text)] leading-snug"
              >
                Excluir &ldquo;{secret.name}&rdquo;?
              </h2>
              <p className="text-[12.5px] text-[var(--muted)] mt-[4px] leading-relaxed">
                {inUse
                  ? 'Este segredo está em uso. Quem depende dele vai parar de funcionar até você escolher outro.'
                  : 'Esta ação remove o segredo do Cofre permanentemente e não pode ser desfeita.'}
              </p>
            </div>
          </div>

          {inUse && (
            <div className="mt-[14px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] p-[10px_12px]">
              <div className="text-[11px] font-medium text-[var(--faint)] uppercase tracking-[0.04em] mb-[6px]">
                Usado por
              </div>
              <div className="flex flex-col gap-[5px]">
                {secret.usedBy.map((consumer) => {
                  const line = formatVaultConsumerLine(consumer)
                  return (
                    <div
                      key={`${consumer.kind}-${consumer.id}`}
                      className="text-[12px] text-[var(--text)] truncate"
                    >
                      <span className="text-[var(--muted)]">{line.kindLabel}</span>
                      {' · '}
                      <span>{line.detail}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {error && (
            <div className="mt-[12px] px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-[8px] px-[20px] py-[12px] border-t border-[var(--line)] bg-[var(--hover)]">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="h-[30px] px-[12px] rounded-[7px] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover-strong)] transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className="h-[30px] px-[12px] rounded-[7px] bg-[var(--red)] hover:opacity-95 text-white text-[12.5px] font-medium transition-opacity disabled:opacity-50"
          >
            {deleting ? 'Excluindo…' : inUse ? 'Excluir mesmo assim' : 'Excluir'}
          </button>
        </div>
      </div>
    </div>
  )
}
