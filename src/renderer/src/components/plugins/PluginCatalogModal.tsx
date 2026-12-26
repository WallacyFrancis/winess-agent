import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderOpen,
  Loader2,
  ShieldAlert,
  X,
  Zap
} from 'lucide-react'
import {
  buildCatalogDraft,
  CatalogField,
  CatalogPreset,
  CatalogValues,
  explainCatalogTestError,
  isCatalogToggleOn,
  validateCatalogValues
} from '../../../../shared/pluginCatalog'
import {
  MachineIdentity,
  PluginDraftInput,
  PluginRecord,
  PluginTestResult,
  PluginVaultStatus
} from '../../types'
import { Toggle } from '../settings/Toggle'
import { ToastVariant } from '../Toast'
import { getPluginEndpointPreview } from './pluginUtils'

export interface PluginCatalogModalProps {
  preset: CatalogPreset
  currentMachine: MachineIdentity | null
  onClose: () => void
  onSaved: (created: PluginRecord[]) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

const INPUT_CLASS =
  'w-full h-[34px] pl-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none'

/** Montar o componente com `key={preset.id}`: o estado do formulário é por preset. */
export const PluginCatalogModal: React.FC<PluginCatalogModalProps> = ({
  preset,
  currentMachine,
  onClose,
  onSaved,
  onToast
}) => {
  const savingRef = useRef(false)
  const testSeqRef = useRef(0)

  const [values, setValues] = useState<CatalogValues>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<PluginTestResult | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [vaultStatus, setVaultStatus] = useState<PluginVaultStatus | null>(null)
  const [basicTextConfirmPending, setBasicTextConfirmPending] = useState(false)

  const errors = validateCatalogValues(preset, values)
  const isValid = Object.keys(errors).length === 0
  const draft = buildCatalogDraft(preset, values, { machineId: currentMachine?.id || 'local' })
  const hasSecrets = Boolean(draft.authToken || draft.secretKeys?.length)
  const canSubmit = isValid && !isTesting && !isSaving
  const isPackageRunner = preset.command === 'npx' || preset.command === 'uvx'

  const maskedParts = [
    ...(draft.secretKeys || []).map((key) => `${key}=••••`),
    getPluginEndpointPreview(draft)
  ]
  if (draft.authToken) maskedParts.push('· Authorization: Bearer ••••')
  const preview = maskedParts.join(' ')

  useEffect(() => {
    void window.winessAPI?.plugins
      ?.getVaultStatus()
      .then((status) => setVaultStatus(status))
      .catch(() => setVaultStatus(null))
    return () => {
      testSeqRef.current += 1
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isSaving, onClose])

  const setValue = (fieldId: string, value: string | boolean): void => {
    setValues((prev) => ({ ...prev, [fieldId]: value }))
    setTouched((prev) => ({ ...prev, [fieldId]: true }))
    // O resultado anterior não vale para os novos valores.
    testSeqRef.current += 1
    setIsTesting(false)
    setTestResult(null)
    setSaveError(null)
    setBasicTextConfirmPending(false)
  }

  const handlePickFolder = async (fieldId: string): Promise<void> => {
    const picked = await window.winessAPI.plugins.pickFolder()
    if (picked) setValue(fieldId, picked)
  }

  const handleTestConnection = async (): Promise<void> => {
    if (!canSubmit) return
    const seq = ++testSeqRef.current
    setIsTesting(true)
    setTestResult(null)
    setSaveError(null)
    let result: PluginTestResult
    try {
      result = await window.winessAPI.plugins.testConnection({
        draft,
        timeoutMs: preset.type === 'stdio' ? 60000 : 15000
      })
    } catch (err) {
      result = {
        ok: false,
        status: 'error',
        error: err instanceof Error ? err.message : 'Falha ao testar conexão.',
        testedAt: new Date().toISOString()
      }
    }
    if (seq !== testSeqRef.current) return
    setTestResult(result)
    setIsTesting(false)
  }

  const executeSave = async (allowBasicText: boolean): Promise<void> => {
    if (savingRef.current || !isValid) return
    savingRef.current = true
    setIsSaving(true)
    setSaveError(null)
    try {
      if (!allowBasicText && hasSecrets) {
        const latestVault =
          vaultStatus || (await window.winessAPI.plugins.getVaultStatus().catch(() => null))
        if (latestVault) setVaultStatus(latestVault)
        if (latestVault?.isBasicText) {
          setBasicTextConfirmPending(true)
          return
        }
      }

      const payload: PluginDraftInput = {
        ...draft,
        tools: testResult?.ok && testResult.tools ? testResult.tools : undefined,
        allowBasicText
      }
      const res = await window.winessAPI.plugins.create(payload)
      if (res.requiresBasicTextConfirm) {
        setBasicTextConfirmPending(true)
        return
      }
      if (!res.ok || !res.plugin) {
        setSaveError(res.error || 'Não foi possível salvar o plugin.')
        return
      }
      onSaved([res.plugin])
      onToast?.(`Plugin "${res.plugin.name}" adicionado`, 'info')
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Erro inesperado ao salvar plugin.')
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  const renderField = (field: CatalogField, index: number): React.ReactNode => {
    if (field.kind === 'toggle') {
      return (
        <div key={field.id} className="flex items-center justify-between gap-[10px]">
          <span className="text-[12.5px] text-[var(--text)]">{field.label}</span>
          <Toggle
            ariaLabel={field.label}
            checked={isCatalogToggleOn(field, values)}
            disabled={isSaving}
            onChange={(checked) => setValue(field.id, checked)}
          />
        </div>
      )
    }

    const inputId = `catalog-${preset.id}-${field.id}`
    const value = String(values[field.id] ?? '')
    const isSecret = field.kind === 'secret'
    const isRevealed = Boolean(revealed[field.id])
    const error = touched[field.id] ? errors[field.id] : undefined

    return (
      <div key={field.id} className="flex flex-col gap-[5px]">
        <label htmlFor={inputId} className="text-[12px] font-medium text-[var(--muted)]">
          {field.label}
        </label>
        <div className="flex items-center gap-[6px]">
          <div className="relative flex-1 min-w-0">
            <input
              id={inputId}
              type={isSecret && !isRevealed ? 'password' : 'text'}
              value={value}
              autoFocus={index === 0}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(error)}
              disabled={isSaving}
              onChange={(e) => setValue(field.id, e.target.value)}
              placeholder={field.placeholder}
              className={`${INPUT_CLASS} ${isSecret ? 'pr-[34px]' : 'pr-[11px]'}`}
            />
            {isSecret && (
              <button
                type="button"
                onClick={() => setRevealed((prev) => ({ ...prev, [field.id]: !isRevealed }))}
                aria-label={isRevealed ? 'Ocultar valor' : 'Mostrar valor'}
                className="absolute right-[5px] top-1/2 -translate-y-1/2 w-[24px] h-[24px] rounded-[5px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] cursor-pointer"
              >
                {isRevealed ? (
                  <EyeOff className="w-[13px] h-[13px]" />
                ) : (
                  <Eye className="w-[13px] h-[13px]" />
                )}
              </button>
            )}
          </div>
          {field.kind === 'folder' && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handlePickFolder(field.id)}
              className="inline-flex items-center gap-[5px] h-[34px] px-[11px] rounded-[8px] text-[12px] text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] cursor-pointer shrink-0"
            >
              <FolderOpen className="w-[13px] h-[13px]" />
              <span>Escolher…</span>
            </button>
          )}
        </div>
        {error && <p className="text-[11px] text-[var(--red-text)]">{error}</p>}
        {field.help && <p className="text-[11px] text-[var(--faint)]">{field.help}</p>}
      </div>
    )
  }

  const toolCount = testResult?.tools?.length || 0

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Configurar ${preset.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose()
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-[520px] max-h-[90vh] flex flex-col bg-[var(--modal)] border border-[var(--menuline)] rounded-[14px] shadow-winess-modal overflow-hidden">
        <div className="flex items-start gap-[11px] px-[20px] py-[14px] border-b border-[var(--line)] shrink-0">
          <span className="w-[38px] h-[38px] rounded-[9px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[18px] shrink-0 emo">
            {preset.icon}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14.5px] font-semibold text-[var(--text)]">{preset.name}</h2>
            <p className="text-[12px] text-[var(--muted)] leading-[1.4]">{preset.description}</p>
            <p className="text-[11px] text-[var(--faint)]">{preset.category}</p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer disabled:opacity-40"
          >
            <X className="w-[14px] h-[14px]" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-[20px] py-[16px] flex flex-col gap-[14px]">
          {preset.fields.map(renderField)}

          {preset.prerequisite && (
            <div className="px-[12px] py-[9px] rounded-[9px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[12px] text-[var(--amber-text)]">
              <span className="font-semibold">Pré-requisito: </span>
              {preset.prerequisite}
            </div>
          )}

          <div className="flex flex-col gap-[5px]">
            <span className="text-[12px] font-medium text-[var(--muted)]">
              {preset.type === 'stdio' ? 'Comando' : 'URL'}
            </span>
            <code className="px-[11px] py-[8px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[11.5px] font-mono text-[var(--text)] break-all select-text">
              {preview}
            </code>
            {isPackageRunner && (
              <p className="text-[11px] text-[var(--faint)] leading-[1.45]">
                Na primeira execução, `npx`/`uvx` baixa e executa este pacote. Nada é executado até
                você testar a conexão ou um agente usar o plugin.
              </p>
            )}
            {preset.localOnly && (
              <p className="text-[11px] text-[var(--faint)]">Disponível só nesta máquina.</p>
            )}
          </div>

          {isTesting && preset.type === 'stdio' && (
            <p role="status" className="text-[12px] text-[var(--muted)]">
              Testando… (o primeiro download pode levar até 1 min)
            </p>
          )}

          {testResult && (
            <div
              role="status"
              className={`flex items-center gap-[7px] px-[12px] py-[10px] rounded-[10px] border text-[12.5px] ${
                testResult.ok
                  ? 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
                  : 'bg-[var(--red-soft)] border-[var(--red-line)] text-[var(--red-text)]'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-[14px] h-[14px] shrink-0" />
              ) : (
                <AlertTriangle className="w-[14px] h-[14px] shrink-0" />
              )}
              <span>
                {testResult.ok
                  ? `Conectado · ${toolCount} ${toolCount === 1 ? 'ferramenta' : 'ferramentas'}`
                  : explainCatalogTestError(
                      preset,
                      testResult.error || 'Falha ao conectar ao servidor MCP.'
                    )}
              </span>
            </div>
          )}

          {basicTextConfirmPending && (
            <div className="p-[12px] rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[8px]">
              <div className="flex items-start gap-[8px] text-[12.5px] text-[var(--amber-text)] leading-[1.45]">
                <ShieldAlert className="w-[16px] h-[16px] shrink-0 mt-[1px]" />
                <div>
                  <div className="font-semibold">
                    Nenhum chaveiro do sistema detectado (basic_text)
                  </div>
                  <p className="text-[12px] text-[var(--muted)] mt-[2px]">
                    O backend <code className="font-mono">basic_text</code> do Electron está ativo
                    nesta sessão Linux. Os segredos serão salvos com proteção básica em disco (sem
                    criptografia do chaveiro do SO). Deseja continuar mesmo assim?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-[8px]">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setBasicTextConfirmPending(false)}
                  className="h-[28px] px-[10px] rounded-[7px] text-[12px] bg-[var(--hover)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void executeSave(true)}
                  className="h-[28px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--amber-btn)] text-white hover:opacity-95 cursor-pointer"
                >
                  Confirmar e salvar mesmo assim
                </button>
              </div>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]"
            >
              {saveError}
            </div>
          )}
        </div>

        <div className="flex items-center gap-[8px] px-[20px] py-[13px] border-t border-[var(--line)] bg-[var(--bg)] shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="h-[32px] px-[13px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] border border-[var(--line)] hover:bg-[var(--hover)] cursor-pointer disabled:opacity-45"
          >
            Cancelar
          </button>
          <span className="flex-1" />
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleTestConnection()}
            className="inline-flex items-center gap-[6px] h-[32px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] disabled:opacity-40 cursor-pointer"
          >
            {isTesting ? (
              <Loader2 className="w-[13px] h-[13px] animate-spin" />
            ) : (
              <Zap className="w-[13px] h-[13px] text-[var(--accent-text)]" />
            )}
            <span>{isTesting ? 'Testando…' : 'Testar conexão'}</span>
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            autoFocus={preset.fields.length === 0}
            onClick={() => void executeSave(false)}
            className="inline-flex items-center gap-[6px] h-[32px] px-[14px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 disabled:opacity-40 cursor-pointer"
          >
            {isSaving && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
            <span>{isSaving ? 'Adicionando…' : 'Adicionar'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
