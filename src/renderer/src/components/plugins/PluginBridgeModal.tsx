import React, { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Link2,
  Loader2,
  Plug,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react'
import { BridgeCliId, BridgeCliRegistration, PluginBridgeStatus } from '../../types'
import { ToastVariant } from '../Toast'

export interface PluginBridgeModalProps {
  isOpen: boolean
  onClose: () => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const PluginBridgeModal: React.FC<PluginBridgeModalProps> = ({
  isOpen,
  onClose,
  onToast
}) => {
  const [status, setStatus] = useState<PluginBridgeStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [pendingConfirmCli, setPendingConfirmCli] = useState<BridgeCliRegistration | null>(null)
  const [busyCli, setBusyCli] = useState<BridgeCliId | null>(null)

  const loadStatus = useCallback(async (): Promise<void> => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const next = await window.winessAPI.plugins.getBridgeStatus()
      setStatus(next)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao consultar status da ponte.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    setPendingConfirmCli(null)
    setBusyCli(null)
    void loadStatus()
  }, [isOpen, loadStatus])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busyCli) {
        e.stopPropagation()
        if (pendingConfirmCli) {
          setPendingConfirmCli(null)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, busyCli, pendingConfirmCli, onClose])

  if (!isOpen) return null

  const handleConfirmRegister = async (cli: BridgeCliRegistration): Promise<void> => {
    setBusyCli(cli.cli)
    setErrorMsg(null)
    try {
      const res = await window.winessAPI.plugins.registerCliBridge(cli.cli)
      if (!res.ok) {
        setErrorMsg(res.error || `Falha ao registrar ponte no ${cli.label}.`)
        return
      }
      setPendingConfirmCli(null)
      onToast?.(
        `Ponte "winess" integrada no ${cli.label}${res.backupPath ? ' (backup .bak criado)' : ''}`,
        'info'
      )
      await loadStatus()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar integração.')
    } finally {
      setBusyCli(null)
    }
  }

  const handleUnregister = async (cli: BridgeCliRegistration): Promise<void> => {
    setBusyCli(cli.cli)
    setErrorMsg(null)
    try {
      const res = await window.winessAPI.plugins.unregisterCliBridge(cli.cli)
      if (!res.ok) {
        setErrorMsg(res.error || `Falha ao remover ponte do ${cli.label}.`)
        return
      }
      onToast?.(`Integração "winess" removida do ${cli.label}`, 'default')
      await loadStatus()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover integração.')
    } finally {
      setBusyCli(null)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bridge-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-[20px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyCli) onClose()
      }}
    >
      <div className="w-full max-w-[560px] rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-[10px] px-[20px] py-[15px] border-b border-[var(--line)]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-[32px] h-[32px] rounded-[8px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 grid place-items-center text-[var(--accent-text)] shrink-0">
              <Link2 className="w-[15px] h-[15px]" />
            </div>
            <div className="min-w-0">
              <h2
                id="bridge-modal-title"
                className="text-[14px] font-semibold text-[var(--text)] truncate"
              >
                Integração com CLIs (ponte winess)
              </h2>
              <div className="text-[11.5px] text-[var(--muted)]">
                Expõe seus plugins do Winess para agy, Codex e Cursor via uma única entrada MCP
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(busyCli)}
            onClick={onClose}
            aria-label="Fechar"
            className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Body */}
        <div className="p-[20px] flex flex-col gap-[16px] max-h-[72vh] overflow-y-auto">
          {/* Socket / Bridge status strip */}
          <div className="p-[12px] rounded-[10px] bg-[var(--raise)] border border-[var(--line)] flex items-center justify-between gap-[12px] flex-wrap">
            <div className="flex items-center gap-[10px] min-w-0">
              <span
                className={`w-[8px] h-[8px] rounded-full shrink-0 ${
                  status?.running ? 'bg-[var(--green)]' : 'bg-[var(--faint)]'
                }`}
              />
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[var(--text)]">
                  {loading && !status
                    ? 'Verificando ponte...'
                    : status?.running
                      ? 'Ponte ativa'
                      : 'Ponte inativa'}
                </div>
                <div className="text-[11px] font-mono text-[var(--faint)] truncate">
                  {status?.url || '~/.winess/run/bridge.sock'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-[10px] shrink-0">
              {status && (
                <span className="text-[11.5px] text-[var(--muted)]">
                  {status.activePluginCount}{' '}
                  {status.activePluginCount === 1 ? 'plugin' : 'plugins'} ·{' '}
                  {status.activeToolCount}{' '}
                  {status.activeToolCount === 1 ? 'ferramenta' : 'ferramentas'}
                </span>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadStatus()}
                aria-label="Atualizar status"
                className="w-[28px] h-[28px] rounded-[7px] bg-[var(--hover)] hover:bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-[13px] h-[13px] ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {status?.lastError && (
            <div className="px-[11px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red)]/25 text-[12px] text-[var(--red-text)]">
              {status.lastError}
            </div>
          )}

          {errorMsg && (
            <div className="px-[11px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red)]/25 text-[12px] text-[var(--red-text)]">
              {errorMsg}
            </div>
          )}

          {/* First-time confirmation panel */}
          {pendingConfirmCli && (
            <div className="p-[14px] rounded-[10px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex flex-col gap-[10px]">
              <div className="flex items-start gap-[9px]">
                <ShieldCheck className="w-[16px] h-[16px] text-[var(--accent-text)] shrink-0 mt-[1px]" />
                <div className="flex flex-col gap-[4px] min-w-0">
                  <div className="text-[12.5px] font-semibold text-[var(--text)]">
                    Confirmar integração com {pendingConfirmCli.label}
                  </div>
                  <p className="text-[12px] text-[var(--muted)] leading-[1.5]">
                    Apenas a entrada MCP <span className="font-mono text-[var(--text)]">"winess"</span>{' '}
                    será adicionada ao arquivo abaixo. Um backup{' '}
                    <span className="font-mono text-[var(--text)]">.bak</span> será criado antes da
                    alteração e suas outras entradas não serão tocadas.
                  </p>
                  <div className="mt-[2px] px-[9px] py-[6px] rounded-[6px] bg-[var(--code)] border border-[var(--line)] text-[11px] font-mono text-[var(--text)] break-all">
                    {pendingConfirmCli.configPath}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-[8px]">
                <button
                  type="button"
                  disabled={Boolean(busyCli)}
                  onClick={() => setPendingConfirmCli(null)}
                  className="h-[27px] px-[10px] rounded-[7px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyCli)}
                  onClick={() => void handleConfirmRegister(pendingConfirmCli)}
                  className="inline-flex items-center gap-[5px] h-[27px] px-[12px] rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
                >
                  {busyCli === pendingConfirmCli.cli && (
                    <Loader2 className="w-[12px] h-[12px] animate-spin" />
                  )}
                  <span>Confirmar e integrar</span>
                </button>
              </div>
            </div>
          )}

          {/* CLI List */}
          <div className="flex flex-col gap-[8px]">
            <div className="text-[12px] font-medium text-[var(--muted)]">CLIs suportados</div>

            {status?.clis && status.clis.length > 0 ? (
              status.clis.map((cli) => {
                const isBusy = busyCli === cli.cli
                return (
                  <div
                    key={cli.cli}
                    className="p-[12px] rounded-[10px] bg-[var(--raise)] border border-[var(--line)] flex items-center justify-between gap-[12px]"
                  >
                    <div className="flex flex-col gap-[2px] min-w-0 flex-1">
                      <div className="flex items-center gap-[7px]">
                        <span className="text-[13px] font-medium text-[var(--text)]">
                          {cli.label}
                        </span>
                        {cli.registered ? (
                          <span className="inline-flex items-center gap-[4px] text-[10.5px] px-[7px] py-[1px] rounded-full bg-[var(--green-soft)] text-[var(--green-text)] border border-[var(--green-line)]">
                            <CheckCircle2 className="w-[10.5px] h-[10.5px]" />
                            <span>Integrado</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-[10.5px] px-[7px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] border border-[var(--line)]">
                            Não integrado
                          </span>
                        )}
                      </div>
                      <div
                        title={cli.configPath}
                        className="text-[11px] font-mono text-[var(--faint)] truncate"
                      >
                        {cli.configPath}
                      </div>
                      {cli.error && (
                        <div className="text-[11px] text-[var(--red-text)]">{cli.error}</div>
                      )}
                    </div>

                    <div className="shrink-0">
                      {cli.registered ? (
                        <button
                          type="button"
                          disabled={Boolean(busyCli)}
                          onClick={() => void handleUnregister(cli)}
                          className="inline-flex items-center gap-[5px] h-[28px] px-[10px] rounded-[7px] text-[12px] font-medium bg-[var(--red-soft)] hover:bg-[var(--red)]/20 text-[var(--red-text)] border border-[var(--red)]/25 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-[12px] h-[12px] animate-spin" />
                          ) : (
                            <Trash2 className="w-[12px] h-[12px]" />
                          )}
                          <span>Remover integração</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busyCli)}
                          onClick={() => setPendingConfirmCli(cli)}
                          className="inline-flex items-center gap-[5px] h-[28px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Plug className="w-[12px] h-[12px] text-[var(--accent-text)]" />
                          <span>Integrar</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            ) : !loading ? (
              <div className="text-[12px] text-[var(--faint)] py-[8px]">
                Nenhum CLI suportado retornado pela ponte.
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div className="px-[20px] py-[12px] border-t border-[var(--line)] flex items-center justify-end bg-[var(--raise)]/40">
          <button
            type="button"
            disabled={Boolean(busyCli)}
            onClick={onClose}
            className="h-[29px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
