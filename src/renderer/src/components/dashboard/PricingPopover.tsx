import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, Loader2, X } from 'lucide-react'
import { PricingTableSnapshot } from '../../types/usage'
import { formatDateShort, formatPricePer1M, getProviderLabel } from './dashboardUtils'

interface PricingPopoverProps {
  open: boolean
  onClose: () => void
}

export const PricingPopover: React.FC<PricingPopoverProps> = ({ open, onClose }) => {
  const [snapshot, setSnapshot] = useState<PricingTableSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)

    if (!snapshot && window.winessAPI?.usage?.getPricing) {
      setLoading(true)
      setError(null)
      window.winessAPI.usage
        .getPricing()
        .then((res) => {
          if (!cancelled) setSnapshot(res)
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Falha ao carregar tabela de preços.')
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }

    return () => {
      cancelled = true
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, snapshot, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Preços por 1M de tokens"
    >
      <div className="w-full max-w-[780px] max-h-[82vh] flex flex-col rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-winess-modal overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--line)]">
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-semibold text-[var(--text)]">
              Preços por 1M de tokens
            </h3>
            <p className="text-[12px] text-[var(--muted)] mt-0.5">
              Referência pública de API em USD para cálculo de valor equivalente · somente leitura
              {snapshot?.updatedAt ? ` · atualizado em ${formatDateShort(snapshot.updatedAt)}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-7 h-7 rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-[12.5px] text-[var(--muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>Carregando tabela de preços…</span>
            </div>
          ) : error ? (
            <div className="py-8 text-center text-[12.5px] text-[var(--red-text)]">{error}</div>
          ) : snapshot && snapshot.entries.length > 0 ? (
            <>
              <div className="overflow-x-auto rounded-[10px] border border-[var(--line)]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-[var(--raise)] text-[var(--muted)] text-[11px] font-medium border-b border-[var(--line)]">
                      <th className="py-2 px-3">Modelo</th>
                      <th className="py-2 px-3">Provedor</th>
                      <th className="py-2 px-3 text-right">Entrada / 1M</th>
                      <th className="py-2 px-3 text-right">Saída / 1M</th>
                      <th className="py-2 px-3 text-right">Cache / 1M</th>
                      <th className="py-2 px-3 text-right">Verificado</th>
                      <th className="py-2 px-3 text-right">Fonte</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {snapshot.entries.map((row) => (
                      <tr key={row.model} className="hover:bg-[var(--hover)] transition-colors">
                        <td className="py-2 px-3">
                          <div className="font-medium text-[var(--text)]">{row.displayName}</div>
                          <div className="mono text-[10.5px] text-[var(--faint)]">{row.model}</div>
                        </td>
                        <td className="py-2 px-3 text-[var(--muted)]">
                          {getProviderLabel(row.provider)}
                        </td>
                        <td className="py-2 px-3 text-right mono text-[var(--text)]">
                          {formatPricePer1M(row.inputPer1M)}
                        </td>
                        <td className="py-2 px-3 text-right mono text-[var(--text)]">
                          {formatPricePer1M(row.outputPer1M)}
                        </td>
                        <td className="py-2 px-3 text-right mono text-[var(--muted)]">
                          {formatPricePer1M(row.cacheReadPer1M)}
                        </td>
                        <td className="py-2 px-3 text-right mono text-[11px] text-[var(--faint)]">
                          {formatDateShort(row.checkedAt)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={row.sourceUrl}
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:underline"
                          >
                            <span>Oficial</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {snapshot.sources.length > 0 && (
                <div className="rounded-[10px] bg-[var(--raise)] border border-[var(--line)] px-3.5 py-2.5 flex flex-col gap-1.5">
                  <div className="text-[11px] font-medium text-[var(--muted)]">
                    Fontes oficiais consultadas
                  </div>
                  <div className="flex flex-col gap-1">
                    {snapshot.sources.map((src) => (
                      <div
                        key={`${src.provider}-${src.url}`}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                      >
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline truncate"
                        >
                          <span>{src.name}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <span className="mono text-[10.5px] text-[var(--faint)]">
                          verificado em {formatDateShort(src.checkedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="py-8 text-center text-[12.5px] text-[var(--faint)]">
              Nenhum modelo cadastrado na tabela de preços.
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
