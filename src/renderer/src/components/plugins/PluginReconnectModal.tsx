import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Loader2, RefreshCw, X } from 'lucide-react'
import { PluginRecord, PluginVaultStatus } from '../../types'
import { ToastVariant } from '../Toast'

export interface PluginReconnectModalProps {
  plugin: PluginRecord | null
  vaultStatus: PluginVaultStatus | null
  onClose: () => void
  onReconnected: (updated: PluginRecord) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const PluginReconnectModal: React.FC<PluginReconnectModalProps> = ({
  plugin,
  vaultStatus,
  onClose,
  onReconnected,
  onToast
}) => {
  const [authToken, setAuthToken] = useState('')
  const [showAuthToken, setShowAuthToken] = useState(false)
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({})
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({})
  const [allowBasicText, setAllowBasicText] = useState(false)
  const [requiresBasicText, setRequiresBasicText] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const secretKeys = useMemo(() => {
    if (!plugin) return []
    const keys = Object.keys(plugin.secretRefs || {}).filter(
      (k) => k !== 'authToken' && k !== '__auth_token__'
    )
    return keys
  }, [plugin])

  const hasBearerAuth = Boolean(
    plugin && (plugin.authType === 'token' || (plugin.type === 'http' && secretKeys.length === 0))
  )

  useEffect(() => {
    if (!plugin) return
    setAuthToken('')
    setShowAuthToken(false)
    setSecretInputs({})
    setVisibleSecrets({})
    setAllowBasicText(false)
    setRequiresBasicText(Boolean(vaultStatus?.isBasicText))
    setIsSubmitting(false)
    setErrorMsg(null)
    setSuccessMsg(null)
  }, [plugin, vaultStatus?.isBasicText])

  useEffect(() => {
    if (!plugin) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isSubmitting) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [plugin, isSubmitting, onClose])

  if (!plugin) return null

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (isSubmitting) return

    const filledSecrets: Record<string, string> = {}
    for (const [k, v] of Object.entries(secretInputs)) {
      if (v.trim()) filledSecrets[k] = v.trim()
    }

    const trimmedToken = authToken.trim()
    if (!trimmedToken && Object.keys(filledSecrets).length === 0) {
      setErrorMsg('Informe o novo token ou credencial para reconectar.')
      return
    }

    if (requiresBasicText && !allowBasicText) {
      setErrorMsg('Confirme o aviso do cofre basic_text antes de salvar.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await window.winessAPI.plugins.reconnect({
        pluginId: plugin.id,
        authToken: trimmedToken || undefined,
        secrets: Object.keys(filledSecrets).length > 0 ? filledSecrets : undefined,
        allowBasicText: allowBasicText || undefined
      })

      if (res.requiresBasicTextConfirm) {
        setRequiresBasicText(true)
        setErrorMsg(
          res.error || 'Confirme o armazenamento sem chaveiro do sistema para continuar.'
        )
        return
      }

      if (!res.ok || !res.plugin) {
        setErrorMsg(
          res.testResult?.error || res.error || 'Não foi possível reconectar este plugin.'
        )
        return
      }

      if (res.testResult && !res.testResult.ok) {
        onReconnected(res.plugin)
        setErrorMsg(
          res.testResult.error || 'Token salvo, mas o teste de conexão falhou.'
        )
        return
      }

      const toolsCount = res.testResult?.tools?.length ?? res.plugin.tools.length
      setSuccessMsg(`Conectado · ${toolsCount} ${toolsCount === 1 ? 'ferramenta' : 'ferramentas'}`)
      onReconnected(res.plugin)
      onToast?.(`"${res.plugin.name}" reconectado com sucesso`, 'info')
      window.setTimeout(() => {
        onClose()
      }, 450)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao reconectar plugin.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconnect-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-[20px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[460px] rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-[10px] px-[20px] py-[15px] border-b border-[var(--line)]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-[32px] h-[32px] rounded-[8px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[16px] shrink-0 emo">
              {plugin.icon || '🔌'}
            </div>
            <div className="min-w-0">
              <h2
                id="reconnect-modal-title"
                className="text-[14px] font-semibold text-[var(--text)] truncate"
              >
                Reconectar {plugin.name}
              </h2>
              <div className="text-[11.5px] text-[var(--muted)]">
                Informe a nova credencial para testar e reativar
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Fechar"
            className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Body */}
        <div className="p-[20px] flex flex-col gap-[14px] max-h-[70vh] overflow-y-auto">
          {plugin.lastError && (
            <div className="px-[11px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red)]/25 text-[12px] text-[var(--red-text)] leading-[1.45]">
              Último erro: {plugin.lastError}
            </div>
          )}

          {hasBearerAuth && (
            <div className="flex flex-col gap-[6px]">
              <label className="text-[12px] font-medium text-[var(--text)]">
                Novo token (Bearer)
              </label>
              <div className="flex items-center gap-[6px] h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] focus-within:border-[var(--accent)]">
                <input
                  type={showAuthToken ? 'text' : 'password'}
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Cole o novo token de acesso"
                  autoFocus
                  disabled={isSubmitting}
                  className="w-full bg-transparent text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthToken((prev) => !prev)}
                  className="text-[var(--faint)] hover:text-[var(--text)] cursor-pointer shrink-0"
                  aria-label={showAuthToken ? 'Ocultar token' : 'Mostrar token'}
                >
                  {showAuthToken ? (
                    <EyeOff className="w-[14px] h-[14px]" />
                  ) : (
                    <Eye className="w-[14px] h-[14px]" />
                  )}
                </button>
              </div>
            </div>
          )}

          {secretKeys.map((keyName) => {
            const visible = Boolean(visibleSecrets[keyName])
            return (
              <div key={keyName} className="flex flex-col gap-[6px]">
                <label className="text-[12px] font-medium text-[var(--text)] font-mono">
                  {keyName}
                </label>
                <div className="flex items-center gap-[6px] h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] focus-within:border-[var(--accent)]">
                  <input
                    type={visible ? 'text' : 'password'}
                    value={secretInputs[keyName] || ''}
                    onChange={(e) =>
                      setSecretInputs((prev) => ({ ...prev, [keyName]: e.target.value }))
                    }
                    placeholder={`Novo valor para ${keyName}`}
                    disabled={isSubmitting}
                    className="w-full bg-transparent text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleSecrets((prev) => ({ ...prev, [keyName]: !prev[keyName] }))
                    }
                    className="text-[var(--faint)] hover:text-[var(--text)] cursor-pointer shrink-0"
                    aria-label={visible ? 'Ocultar segredo' : 'Mostrar segredo'}
                  >
                    {visible ? (
                      <EyeOff className="w-[14px] h-[14px]" />
                    ) : (
                      <Eye className="w-[14px] h-[14px]" />
                    )}
                  </button>
                </div>
              </div>
            )
          })}

          {requiresBasicText && (
            <div className="p-[10px] rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[6px]">
              <div className="flex items-start gap-[7px] text-[11.5px] text-[var(--amber)] leading-[1.45]">
                <AlertTriangle className="w-[14px] h-[14px] shrink-0 mt-[1px]" />
                <span>
                  Cofre Linux em modo <span className="font-mono">basic_text</span> (sem chaveiro
                  nativo). O token continuará fora do JSON, mas sem criptografia de chaveiro do SO.
                </span>
              </div>
              <label className="flex items-center gap-[7px] cursor-pointer text-[11.5px] text-[var(--text)] pl-[21px]">
                <input
                  type="checkbox"
                  checked={allowBasicText}
                  onChange={(e) => setAllowBasicText(e.target.checked)}
                  disabled={isSubmitting}
                  className="accent-[var(--accent)] cursor-pointer"
                />
                <span>Entendi, salvar segredo mesmo assim</span>
              </label>
            </div>
          )}

          {errorMsg && (
            <div className="text-[12px] text-[var(--red-text)] leading-[1.45]">{errorMsg}</div>
          )}

          {successMsg && (
            <div className="flex items-center gap-[6px] text-[12px] text-[var(--green)]">
              <CheckCircle2 className="w-[14px] h-[14px]" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-[20px] py-[13px] border-t border-[var(--line)] flex items-center justify-end gap-[8px] bg-[var(--raise)]/40">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="h-[30px] px-[12px] rounded-[8px] text-[12.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting || (requiresBasicText && !allowBasicText)}
            className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="w-[13px] h-[13px] animate-spin" />
            ) : (
              <RefreshCw className="w-[13px] h-[13px]" />
            )}
            <span>Salvar e testar</span>
          </button>
        </div>
      </form>
    </div>
  )
}
