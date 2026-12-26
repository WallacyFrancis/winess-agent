import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Laptop, Loader2, X } from 'lucide-react'
import { MachineIdentity, PluginRecord, PluginVaultStatus } from '../../types'
import { ToastVariant } from '../Toast'
import { formatArgsInput, parseArgsInput } from './pluginUtils'

export interface PluginMachineConfigModalProps {
  plugin: PluginRecord | null
  currentMachine: MachineIdentity | null
  vaultStatus: PluginVaultStatus | null
  onClose: () => void
  onConfigured: (updated: PluginRecord) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const PluginMachineConfigModal: React.FC<PluginMachineConfigModalProps> = ({
  plugin,
  currentMachine,
  vaultStatus,
  onClose,
  onConfigured,
  onToast
}) => {
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [url, setUrl] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [showAuthToken, setShowAuthToken] = useState(false)
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
  const [visibleFields, setVisibleFields] = useState<Record<string, boolean>>({})
  const [scopeMode, setScopeMode] = useState<'this_machine' | 'all'>('this_machine')
  const [allowBasicText, setAllowBasicText] = useState(false)
  const [requiresBasicText, setRequiresBasicText] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const envOrHeaderKeys = useMemo(() => {
    if (!plugin) return []
    const baseKeys = plugin.type === 'stdio' ? plugin.envNames || [] : plugin.headerNames || []
    const refKeys = Object.keys(plugin.secretRefs || {}).filter(
      (k) => k !== 'authToken' && k !== '__auth_token__'
    )
    return Array.from(new Set([...baseKeys, ...refKeys]))
  }, [plugin])

  useEffect(() => {
    if (!plugin) return
    setCommand(plugin.command || '')
    setArgsText(formatArgsInput(plugin.args))
    setUrl(plugin.url || '')
    setAuthToken('')
    setShowAuthToken(false)

    const initialFields: Record<string, string> = {}
    const nonSecretSource =
      plugin.type === 'stdio' ? plugin.envValues || {} : plugin.headerValues || {}
    for (const key of envOrHeaderKeys) {
      if (!plugin.secretRefs?.[key] && nonSecretSource[key]) {
        initialFields[key] = nonSecretSource[key]
      } else {
        initialFields[key] = ''
      }
    }
    setFieldValues(initialFields)
    setVisibleFields({})
    setScopeMode(plugin.type === 'stdio' ? 'this_machine' : 'all')
    setAllowBasicText(false)
    setRequiresBasicText(Boolean(vaultStatus?.isBasicText))
    setIsSubmitting(false)
    setErrorMsg(null)
    setSuccessMsg(null)
  }, [plugin, envOrHeaderKeys, vaultStatus?.isBasicText])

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

  const ownerMachineLabel = plugin.machineName?.trim() || 'outra máquina'
  const currentMachineLabel = currentMachine?.name || 'esta máquina'

  const hasAnySecretInput =
    Boolean(authToken.trim()) ||
    envOrHeaderKeys.some((k) => Boolean(plugin.secretRefs?.[k]) && Boolean(fieldValues[k]?.trim()))

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (isSubmitting) return

    if (plugin.type === 'stdio' && !command.trim()) {
      setErrorMsg('Informe o comando local para executar este MCP.')
      return
    }
    if (plugin.type === 'http' && !url.trim()) {
      setErrorMsg('Informe a URL do servidor MCP.')
      return
    }
    if (requiresBasicText && hasAnySecretInput && !allowBasicText) {
      setErrorMsg('Confirme o aviso do cofre basic_text antes de salvar segredos.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const cleanedFields: Record<string, string> = {}
      const secretKeys: string[] = []
      for (const key of envOrHeaderKeys) {
        const val = (fieldValues[key] || '').trim()
        if (val) {
          cleanedFields[key] = val
        }
        if (plugin.secretRefs?.[key]) {
          secretKeys.push(key)
        }
      }

      const targetScope =
        scopeMode === 'all' ? 'all' : currentMachine?.id || 'all'

      const res = await window.winessAPI.plugins.configureLocalMachine({
        pluginId: plugin.id,
        command: plugin.type === 'stdio' ? command.trim() : undefined,
        args: plugin.type === 'stdio' ? parseArgsInput(argsText) : undefined,
        url: plugin.type === 'http' ? url.trim() : undefined,
        env: plugin.type === 'stdio' && Object.keys(cleanedFields).length > 0 ? cleanedFields : undefined,
        headers:
          plugin.type === 'http' && Object.keys(cleanedFields).length > 0
            ? cleanedFields
            : undefined,
        secretKeys: secretKeys.length > 0 ? secretKeys : undefined,
        authToken: authToken.trim() || undefined,
        machineScope: targetScope,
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
          res.testResult?.error || res.error || 'Falha ao configurar plugin nesta máquina.'
        )
        return
      }

      onConfigured(res.plugin)

      if (res.testResult && !res.testResult.ok) {
        setErrorMsg(
          res.testResult.error || 'Configuração salva, mas o teste de conexão falhou.'
        )
        return
      }

      const toolsCount = res.testResult?.tools?.length ?? res.plugin.tools.length
      setSuccessMsg(`Configurado · ${toolsCount} ${toolsCount === 1 ? 'ferramenta' : 'ferramentas'}`)
      onToast?.(`"${res.plugin.name}" configurado nesta máquina`, 'info')
      window.setTimeout(() => {
        onClose()
      }, 450)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao configurar plugin.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-config-modal-title"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-[20px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[500px] rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-[10px] px-[20px] py-[15px] border-b border-[var(--line)]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-[32px] h-[32px] rounded-[8px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[16px] shrink-0 emo">
              {plugin.icon || '🔌'}
            </div>
            <div className="min-w-0">
              <h2
                id="machine-config-modal-title"
                className="text-[14px] font-semibold text-[var(--text)] truncate"
              >
                Configurar "{plugin.name}" aqui
              </h2>
              <div className="text-[11.5px] text-[var(--muted)] truncate">
                Originalmente em Só {ownerMachineLabel} · adaptando para {currentMachineLabel}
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
          {plugin.type === 'stdio' ? (
            <>
              <div className="flex flex-col gap-[5px]">
                <label className="text-[12px] font-medium text-[var(--text)]">Comando</label>
                <input
                  type="text"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="ex: npx, uvx, /usr/local/bin/mcp-server"
                  disabled={isSubmitting}
                  className="h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex flex-col gap-[5px]">
                <label className="text-[12px] font-medium text-[var(--text)]">Argumentos</label>
                <input
                  type="text"
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  placeholder="ex: -y @modelcontextprotocol/server-filesystem /caminho"
                  disabled={isSubmitting}
                  className="h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-[5px]">
                <label className="text-[12px] font-medium text-[var(--text)]">URL do servidor</label>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://mcp.exemplo.com/sse"
                  disabled={isSubmitting}
                  className="h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              {plugin.authType === 'token' && (
                <div className="flex flex-col gap-[5px]">
                  <label className="text-[12px] font-medium text-[var(--text)]">
                    Token Bearer (cofre local)
                  </label>
                  <div className="flex items-center gap-[6px] h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] focus-within:border-[var(--accent)]">
                    <input
                      type={showAuthToken ? 'text' : 'password'}
                      value={authToken}
                      onChange={(e) => setAuthToken(e.target.value)}
                      placeholder="Informe o token nesta máquina"
                      disabled={isSubmitting}
                      className="w-full bg-transparent text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthToken((prev) => !prev)}
                      className="text-[var(--faint)] hover:text-[var(--text)] cursor-pointer shrink-0"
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
            </>
          )}

          {envOrHeaderKeys.length > 0 && (
            <div className="flex flex-col gap-[8px]">
              <div className="text-[12px] font-medium text-[var(--text)]">
                {plugin.type === 'stdio' ? 'Variáveis de ambiente / segredos' : 'Headers / segredos'}
              </div>
              {envOrHeaderKeys.map((keyName) => {
                const isSecret = Boolean(plugin.secretRefs?.[keyName])
                const visible = Boolean(visibleFields[keyName])
                return (
                  <div key={keyName} className="flex flex-col gap-[4px]">
                    <label className="text-[11.5px] font-mono text-[var(--muted)] flex items-center gap-[6px]">
                      <span>{keyName}</span>
                      {isSecret && (
                        <span className="text-[10px] px-[5px] py-[0.5px] rounded bg-[var(--hover)] border border-[var(--line)] text-[var(--faint)] font-sans">
                          segredo
                        </span>
                      )}
                    </label>
                    <div className="flex items-center gap-[6px] h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] focus-within:border-[var(--accent)]">
                      <input
                        type={isSecret && !visible ? 'password' : 'text'}
                        value={fieldValues[keyName] || ''}
                        onChange={(e) =>
                          setFieldValues((prev) => ({ ...prev, [keyName]: e.target.value }))
                        }
                        placeholder={isSecret ? 'Digite o segredo local' : 'Valor'}
                        disabled={isSubmitting}
                        className="w-full bg-transparent text-[12px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                      />
                      {isSecret && (
                        <button
                          type="button"
                          onClick={() =>
                            setVisibleFields((prev) => ({ ...prev, [keyName]: !prev[keyName] }))
                          }
                          className="text-[var(--faint)] hover:text-[var(--text)] cursor-pointer shrink-0"
                        >
                          {visible ? (
                            <EyeOff className="w-[13px] h-[13px]" />
                          ) : (
                            <Eye className="w-[13px] h-[13px]" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Machine scope selector */}
          <div className="flex flex-col gap-[6px]">
            <label className="text-[12px] font-medium text-[var(--text)]">Escopo de máquina</label>
            <div className="grid grid-cols-2 gap-[8px]">
              <button
                type="button"
                onClick={() => setScopeMode('this_machine')}
                className={`h-[34px] px-[10px] rounded-[8px] text-[12px] border flex items-center justify-center gap-[6px] transition-colors cursor-pointer ${
                  scopeMode === 'this_machine'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)] font-medium'
                    : 'bg-[var(--hover)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Laptop className="w-[13px] h-[13px]" />
                <span className="truncate">Só esta máquina</span>
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={`h-[34px] px-[10px] rounded-[8px] text-[12px] border flex items-center justify-center gap-[6px] transition-colors cursor-pointer ${
                  scopeMode === 'all'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)] font-medium'
                    : 'bg-[var(--hover)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>Todas as máquinas</span>
              </button>
            </div>
          </div>

          {requiresBasicText && hasAnySecretInput && (
            <div className="p-[10px] rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[6px]">
              <div className="flex items-start gap-[7px] text-[11.5px] text-[var(--amber)] leading-[1.45]">
                <AlertTriangle className="w-[14px] h-[14px] shrink-0 mt-[1px]" />
                <span>
                  Cofre Linux em modo <span className="font-mono">basic_text</span>. Os segredos
                  ficam fora do JSON, mas sem chaveiro nativo do SO.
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
                <span>Entendi, salvar segredos mesmo assim</span>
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
            disabled={isSubmitting || (requiresBasicText && hasAnySecretInput && !allowBasicText)}
            className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
          >
            {isSubmitting && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
            <span>Salvar e testar aqui</span>
          </button>
        </div>
      </form>
    </div>
  )
}
