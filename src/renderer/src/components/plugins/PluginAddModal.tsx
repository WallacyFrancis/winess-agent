import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Plug,
  Plus,
  ShieldAlert,
  Terminal,
  Trash2,
  Upload,
  X,
  Zap
} from 'lucide-react'
import {
  AgentProfile,
  MachineIdentity,
  ParsedJsonMcpEntry,
  PluginAuthType,
  PluginAvailability,
  PluginAvailabilityScope,
  PluginDraftInput,
  PluginRecord,
  PluginTestResult,
  PluginVaultStatus,
  Project
} from '../../types'
import { EmojiPicker } from '../shared/EmojiPicker'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { ToastVariant } from '../Toast'

export type PluginAddTab = 'local' | 'remote' | 'json'

export interface PluginAddModalProps {
  isOpen: boolean
  initialTab?: PluginAddTab
  currentMachine: MachineIdentity | null
  customAgents?: AgentProfile[]
  projects?: Project[]
  onClose: () => void
  onSaved: (created: PluginRecord[]) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

interface KeyValueRow {
  id: string
  key: string
  value: string
  revealed: boolean
  isSecret: boolean
}

const SECRET_KEY_RE =
  /(token|secret|key|pass|pwd|auth|bearer|credential|cookie|session|private|pat|jwt|api[_-]?key)/i

function looksLikeSecretKey(key: string): boolean {
  return SECRET_KEY_RE.test(key.trim())
}

function makeRowId(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Splits a shell-style argument string into an argv array, respecting single and double quotes.
 */
function parseArgsString(raw: string): string[] {
  const args: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current.length > 0) {
    args.push(current)
  }
  return args
}

export const PluginAddModal: React.FC<PluginAddModalProps> = ({
  isOpen,
  initialTab = 'local',
  currentMachine,
  customAgents = [],
  projects = [],
  onClose,
  onSaved,
  onToast
}) => {
  const emojiBtnRef = useRef<HTMLButtonElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const parseSeqRef = useRef(0)

  const [activeTab, setActiveTab] = useState<PluginAddTab>(initialTab)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('🔌')
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)

  // Local (stdio) fields
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [envRows, setEnvRows] = useState<KeyValueRow[]>([])

  // Remote (http) fields
  const [url, setUrl] = useState('')
  const [headerRows, setHeaderRows] = useState<KeyValueRow[]>([])

  // Shared Auth, Availability, Machine
  const [authType, setAuthType] = useState<PluginAuthType>('none')
  const [authToken, setAuthToken] = useState('')
  const [authTokenRevealed, setAuthTokenRevealed] = useState(false)
  const [availabilityScope, setAvailabilityScope] = useState<PluginAvailabilityScope>('all')
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [machineScope, setMachineScope] = useState<'all' | 'this'>('this')

  // JSON Import tab fields
  const [jsonText, setJsonText] = useState('')
  const [isParsingJson, setIsParsingJson] = useState(false)
  const [jsonParseError, setJsonParseError] = useState<string | null>(null)
  const [parsedEntries, setParsedEntries] = useState<ParsedJsonMcpEntry[]>([])
  const [selectedEntryNames, setSelectedEntryNames] = useState<string[]>([])

  // Connection test state
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<PluginTestResult | null>(null)

  // Save & Linux basic_text safeStorage warning state
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [vaultStatus, setVaultStatus] = useState<PluginVaultStatus | null>(null)
  const [basicTextConfirmPending, setBasicTextConfirmPending] = useState(false)

  const machineId = currentMachine?.id || 'local'
  const machineLabel = currentMachine?.name || 'esta máquina'

  const projectOptions = useMemo<InlineSelectOption[]>(
    () => [
      { value: '', label: 'Selecione um projeto…' },
      ...projects.map((p) => ({ value: p.id, label: `📁 ${p.name}` }))
    ],
    [projects]
  )

  // Reset form on open
  useEffect(() => {
    if (!isOpen) return
    setActiveTab(initialTab)
    setName('')
    setIcon('🔌')
    setEmojiPickerOpen(false)
    setCommand('')
    setArgsText('')
    setEnvRows([])
    setUrl('')
    setHeaderRows([])
    setAuthType('none')
    setAuthToken('')
    setAuthTokenRevealed(false)
    setAvailabilityScope('all')
    setSelectedAgentIds([])
    setSelectedProjectId(projects[0]?.id || '')
    setMachineScope(initialTab === 'remote' ? 'all' : 'this')
    setJsonText('')
    setIsParsingJson(false)
    setJsonParseError(null)
    setParsedEntries([])
    setSelectedEntryNames([])
    setIsTesting(false)
    setTestResult(null)
    setIsSaving(false)
    setSaveError(null)
    setBasicTextConfirmPending(false)
    parseSeqRef.current += 1

    void window.winessAPI?.plugins
      ?.getVaultStatus()
      .then((status) => setVaultStatus(status))
      .catch(() => setVaultStatus(null))
  }, [isOpen, initialTab, projects])

  // Escape to close
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isSaving) {
        if (emojiPickerOpen) {
          setEmojiPickerOpen(false)
          return
        }
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, isSaving, emojiPickerOpen, onClose])

  const handleTabChange = (nextTab: PluginAddTab): void => {
    if (nextTab === activeTab) return
    setActiveTab(nextTab)
    setTestResult(null)
    setSaveError(null)
    setBasicTextConfirmPending(false)
    if (nextTab === 'local') {
      setMachineScope('this')
    } else if (nextTab === 'remote') {
      setMachineScope('all')
    }
  }

  const runJsonParse = useCallback(async (raw: string): Promise<void> => {
    const seq = ++parseSeqRef.current
    const trimmed = raw.trim()
    if (!trimmed) {
      setParsedEntries([])
      setSelectedEntryNames([])
      setJsonParseError(null)
      setIsParsingJson(false)
      return
    }
    setIsParsingJson(true)
    setJsonParseError(null)
    try {
      const res = await window.winessAPI.plugins.parseJsonImport(trimmed)
      if (seq !== parseSeqRef.current) return
      if (!res.ok || !res.entries || res.entries.length === 0) {
        setParsedEntries([])
        setSelectedEntryNames([])
        setJsonParseError(res.error || 'Nenhum servidor MCP válido encontrado no JSON.')
      } else {
        setParsedEntries(res.entries)
        setSelectedEntryNames(res.entries.map((entry) => entry.name))
        setJsonParseError(null)
      }
    } catch (err) {
      if (seq !== parseSeqRef.current) return
      const msg = err instanceof Error ? err.message : 'Falha ao validar JSON.'
      setParsedEntries([])
      setSelectedEntryNames([])
      setJsonParseError(msg)
    } finally {
      if (seq === parseSeqRef.current) {
        setIsParsingJson(false)
      }
    }
  }, [])

  // Debounced JSON validation
  useEffect(() => {
    if (!isOpen || activeTab !== 'json') return
    if (!jsonText.trim()) {
      setParsedEntries([])
      setSelectedEntryNames([])
      setJsonParseError(null)
      return
    }
    const timer = window.setTimeout(() => {
      void runJsonParse(jsonText)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [isOpen, activeTab, jsonText, runJsonParse])

  if (!isOpen) return null

  const buildAvailability = (): PluginAvailability => {
    if (availabilityScope === 'agents') {
      return { scope: 'agents', agentIds: selectedAgentIds }
    }
    if (availabilityScope === 'project') {
      return { scope: 'project', projectId: selectedProjectId || undefined }
    }
    return { scope: 'all' }
  }

  const buildSingleDraft = (allowBasicText?: boolean): PluginDraftInput => {
    const isLocal = activeTab === 'local'
    const env: Record<string, string> = {}
    const headers: Record<string, string> = {}
    const secretKeys: string[] = []

    if (isLocal) {
      for (const row of envRows) {
        const k = row.key.trim()
        if (!k) continue
        env[k] = row.value
        if (row.isSecret || looksLikeSecretKey(k)) {
          secretKeys.push(k)
        }
      }
    } else {
      for (const row of headerRows) {
        const k = row.key.trim()
        if (!k) continue
        headers[k] = row.value
        if (row.isSecret || looksLikeSecretKey(k)) {
          secretKeys.push(k)
        }
      }
    }

    return {
      name: name.trim(),
      icon: icon.trim() || '🔌',
      type: isLocal ? 'stdio' : 'http',
      command: isLocal ? command.trim() : undefined,
      args: isLocal ? parseArgsString(argsText) : undefined,
      url: !isLocal ? url.trim() : undefined,
      env: isLocal && Object.keys(env).length > 0 ? env : undefined,
      headers: !isLocal && Object.keys(headers).length > 0 ? headers : undefined,
      secretKeys: secretKeys.length > 0 ? Array.from(new Set(secretKeys)) : undefined,
      authType,
      authToken: authType === 'token' && authToken.trim() ? authToken.trim() : undefined,
      availability: buildAvailability(),
      machineScope: machineScope === 'all' ? 'all' : machineId,
      enabled: true,
      tools: testResult?.ok && testResult.tools ? testResult.tools : undefined,
      allowBasicText
    }
  }

  const hasSecretsToStore = (): boolean => {
    if (activeTab === 'json') {
      return parsedEntries
        .filter((e) => selectedEntryNames.includes(e.name))
        .some((e) => e.hasPlaintextSecrets || e.secretKeys.length > 0)
    }
    if (authType === 'token' && authToken.trim().length > 0) return true
    const rows = activeTab === 'local' ? envRows : headerRows
    return rows.some(
      (r) => r.key.trim().length > 0 && r.value.length > 0 && (r.isSecret || looksLikeSecretKey(r.key))
    )
  }

  const canTestConnection =
    !isTesting &&
    !isSaving &&
    ((activeTab === 'local' && command.trim().length > 0) ||
      (activeTab === 'remote' && url.trim().length > 0))

  const canSave = (() => {
    if (isSaving || isTesting) return false
    if (activeTab === 'json') {
      return !isParsingJson && selectedEntryNames.length > 0
    }
    if (!name.trim()) return false
    if (availabilityScope === 'project' && !selectedProjectId) return false
    if (activeTab === 'local') return command.trim().length > 0
    return url.trim().length > 0
  })()

  const handleTestConnection = async (): Promise<void> => {
    if (!canTestConnection) return
    setIsTesting(true)
    setTestResult(null)
    setSaveError(null)
    try {
      const draft = buildSingleDraft(true)
      if (!draft.name) {
        draft.name = activeTab === 'local' ? command.trim() : url.trim()
      }
      const res = await window.winessAPI.plugins.testConnection({
        draft,
        timeoutMs: 15000
      })
      setTestResult(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao testar conexão.'
      setTestResult({
        ok: false,
        status: 'error',
        error: msg,
        testedAt: new Date().toISOString()
      })
    } finally {
      setIsTesting(false)
    }
  }

  const executeSave = async (allowBasicText: boolean): Promise<void> => {
    setIsSaving(true)
    setSaveError(null)
    try {
      // Pre-check vault status if secrets are present and user hasn't confirmed basic_text yet
      if (!allowBasicText && hasSecretsToStore()) {
        const latestVault =
          vaultStatus || (await window.winessAPI.plugins.getVaultStatus().catch(() => null))
        if (latestVault) setVaultStatus(latestVault)
        if (latestVault?.isBasicText) {
          setBasicTextConfirmPending(true)
          setIsSaving(false)
          return
        }
      }

      if (activeTab === 'json') {
        const toImport = parsedEntries.filter((e) => selectedEntryNames.includes(e.name))
        const created: PluginRecord[] = []
        const errors: string[] = []

        for (const entry of toImport) {
          const entryMachineScope =
            entry.type === 'stdio' ? machineId : 'all'
          const draft: PluginDraftInput = {
            name: entry.name,
            icon: entry.type === 'stdio' ? '💻' : '🌐',
            type: entry.type,
            command: entry.command,
            args: entry.args,
            url: entry.url,
            env: Object.keys(entry.env || {}).length > 0 ? entry.env : undefined,
            headers: Object.keys(entry.headers || {}).length > 0 ? entry.headers : undefined,
            secretKeys: entry.secretKeys.length > 0 ? entry.secretKeys : undefined,
            authType: 'none',
            availability: buildAvailability(),
            machineScope: entryMachineScope,
            enabled: true,
            allowBasicText
          }
          const res = await window.winessAPI.plugins.create(draft)
          if (res.requiresBasicTextConfirm) {
            setBasicTextConfirmPending(true)
            setIsSaving(false)
            return
          }
          if (res.ok && res.plugin) {
            created.push(res.plugin)
          } else {
            errors.push(`${entry.name}: ${res.error || 'erro desconhecido'}`)
          }
        }

        if (created.length > 0) {
          onSaved(created)
          onToast?.(
            created.length === 1
              ? `Plugin "${created[0].name}" importado`
              : `${created.length} plugins importados`,
            'info'
          )
        }
        if (errors.length > 0) {
          setSaveError(`Alguns plugins falharam: ${errors.join(' · ')}`)
        } else {
          onClose()
        }
        return
      }

      // Local or Remote single save
      const draft = buildSingleDraft(allowBasicText)
      const res = await window.winessAPI.plugins.create(draft)
      if (res.requiresBasicTextConfirm) {
        setBasicTextConfirmPending(true)
        setIsSaving(false)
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
      const msg = err instanceof Error ? err.message : 'Erro inesperado ao salvar plugin.'
      setSaveError(msg)
    } finally {
      setIsSaving(false)
    }
  }

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      setJsonText(text)
      void runJsonParse(text)
    }
    reader.onerror = () => {
      setJsonParseError('Falha ao ler o arquivo JSON selecionado.')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const addKvRow = (target: 'env' | 'header'): void => {
    const row: KeyValueRow = {
      id: makeRowId(),
      key: '',
      value: '',
      revealed: false,
      isSecret: true
    }
    if (target === 'env') {
      setEnvRows((prev) => [...prev, row])
    } else {
      setHeaderRows((prev) => [...prev, row])
    }
  }

  const updateKvRow = (
    target: 'env' | 'header',
    id: string,
    patch: Partial<KeyValueRow>
  ): void => {
    const updater = (prev: KeyValueRow[]): KeyValueRow[] =>
      prev.map((row) => {
        if (row.id !== id) return row
        const next = { ...row, ...patch }
        if (patch.key !== undefined && looksLikeSecretKey(patch.key)) {
          next.isSecret = true
        }
        return next
      })
    if (target === 'env') setEnvRows(updater)
    else setHeaderRows(updater)
  }

  const removeKvRow = (target: 'env' | 'header', id: string): void => {
    if (target === 'env') setEnvRows((prev) => prev.filter((r) => r.id !== id))
    else setHeaderRows((prev) => prev.filter((r) => r.id !== id))
  }

  const toggleAgentSelection = (agentId: string): void => {
    setSelectedAgentIds((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId]
    )
  }

  const toggleEntrySelection = (entryName: string): void => {
    setSelectedEntryNames((prev) =>
      prev.includes(entryName) ? prev.filter((n) => n !== entryName) : [...prev, entryName]
    )
  }

  const renderKvEditor = (
    target: 'env' | 'header',
    rows: KeyValueRow[],
    label: string,
    keyPlaceholder: string,
    valuePlaceholder: string
  ): React.ReactNode => (
    <div className="flex flex-col gap-[6px]">
      <div className="flex items-center justify-between">
        <label className="text-[12px] font-medium text-[var(--muted)]">{label}</label>
        <button
          type="button"
          onClick={() => addKvRow(target)}
          className="inline-flex items-center gap-[4px] h-[24px] px-[8px] rounded-[6px] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors cursor-pointer"
        >
          <Plus className="w-[11px] h-[11px]" />
          <span>Adicionar</span>
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="text-[11.5px] text-[var(--faint)] px-[10px] py-[7px] rounded-[8px] bg-[var(--hover)] border border-dashed border-[var(--line)]">
          Nenhuma entrada configurada.
        </div>
      ) : (
        <div className="flex flex-col gap-[6px]">
          {rows.map((row) => (
            <div key={row.id} className="flex items-center gap-[6px]">
              <input
                type="text"
                value={row.key}
                onChange={(e) => updateKvRow(target, row.id, { key: e.target.value })}
                placeholder={keyPlaceholder}
                aria-label={`${label} chave`}
                className="w-[38%] h-[32px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="relative flex-1 min-w-0">
                <input
                  type={row.revealed ? 'text' : 'password'}
                  value={row.value}
                  onChange={(e) => updateKvRow(target, row.id, { value: e.target.value })}
                  placeholder={valuePlaceholder}
                  aria-label={`${label} valor`}
                  className="w-full h-[32px] pl-[9px] pr-[30px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => updateKvRow(target, row.id, { revealed: !row.revealed })}
                  aria-label={row.revealed ? 'Ocultar valor' : 'Mostrar valor'}
                  title={row.revealed ? 'Ocultar valor' : 'Mostrar valor'}
                  className="absolute right-[4px] top-1/2 -translate-y-1/2 w-[24px] h-[24px] rounded-[5px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] cursor-pointer"
                >
                  {row.revealed ? (
                    <EyeOff className="w-[12.5px] h-[12.5px]" />
                  ) : (
                    <Eye className="w-[12.5px] h-[12.5px]" />
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() => updateKvRow(target, row.id, { isSecret: !row.isSecret })}
                title={
                  row.isSecret
                    ? 'Salvo no cofre criptografado'
                    : 'Valor comum (clique para proteger no cofre)'
                }
                aria-label="Alternar proteção no cofre"
                className={`w-[28px] h-[32px] rounded-[7px] grid place-items-center border transition-colors cursor-pointer shrink-0 ${
                  row.isSecret
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-line)] text-[var(--accent-text)]'
                    : 'bg-[var(--hover)] border-[var(--line)] text-[var(--faint)] hover:text-[var(--text)]'
                }`}
              >
                <Lock className="w-[12px] h-[12px]" />
              </button>
              <button
                type="button"
                onClick={() => removeKvRow(target, row.id)}
                aria-label="Remover linha"
                className="w-[28px] h-[32px] rounded-[7px] grid place-items-center text-[var(--faint)] hover:text-[var(--red-text)] hover:bg-[var(--red-soft)] transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-[12.5px] h-[12.5px]" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adicionar plugin MCP"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSaving) {
          onClose()
        }
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-[600px] max-h-[90vh] flex flex-col bg-[var(--modal)] border border-[var(--menuline)] rounded-[14px] shadow-winess-modal overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-[20px] py-[14px] border-b border-[var(--line)] shrink-0">
          <div className="flex items-center gap-[8px]">
            <Plug className="w-[15px] h-[15px] text-[var(--accent-text)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--text)] tracking-[-0.01em]">
              Adicionar plugin MCP
            </h2>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-[14px] h-[14px]" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-[20px] py-[16px] flex flex-col gap-[14px]">
          {/* 3 Tabs: Local | Remoto | JSON */}
          <div
            role="tablist"
            aria-label="Tipo de plugin MCP"
            className="grid grid-cols-3 gap-[3px] p-[3px] rounded-[9px] bg-[var(--hover)] border border-[var(--line)]"
          >
            {(
              [
                { id: 'local', label: 'Local', icon: Terminal },
                { id: 'remote', label: 'Remoto', icon: Globe },
                { id: 'json', label: 'JSON', icon: Code2 }
              ] as Array<{ id: PluginAddTab; label: string; icon: React.ElementType }>
            ).map((tab) => {
              const Icon = tab.icon
              const isOn = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isOn}
                  onClick={() => handleTabChange(tab.id)}
                  className={`flex items-center justify-center gap-[6px] h-[30px] rounded-[6px] text-[12.5px] font-medium transition-colors cursor-pointer ${
                    isOn
                      ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="w-[13px] h-[13px]" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          {/* LOCAL & REMOTE FORMS */}
          {(activeTab === 'local' || activeTab === 'remote') && (
            <>
              {/* Name + Icon Row */}
              <div className="flex items-end gap-[10px]">
                <div className="flex flex-col gap-[5px] shrink-0">
                  <label className="text-[12px] font-medium text-[var(--muted)]">Ícone</label>
                  <button
                    ref={emojiBtnRef}
                    type="button"
                    onClick={() => setEmojiPickerOpen((prev) => !prev)}
                    title="Escolher ícone"
                    aria-label="Escolher ícone do plugin"
                    className="w-[36px] h-[34px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] hover:bg-[var(--sel)] grid place-items-center text-[18px] cursor-pointer emo"
                  >
                    {icon || '🔌'}
                  </button>
                </div>

                <div className="flex-1 flex flex-col gap-[5px] min-w-0">
                  <label className="text-[12px] font-medium text-[var(--muted)]">Nome</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={activeTab === 'local' ? 'Ex.: GitHub Local, Postgres…' : 'Ex.: Linear, Notion, Sentry…'}
                    aria-label="Nome do plugin"
                    className="w-full h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Transport Specific Fields */}
              {activeTab === 'local' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-[10px]">
                    <div className="flex flex-col gap-[5px]">
                      <label className="text-[12px] font-medium text-[var(--muted)]">Comando</label>
                      <input
                        type="text"
                        value={command}
                        onChange={(e) => setCommand(e.target.value)}
                        placeholder="npx, uvx, node…"
                        aria-label="Comando do servidor MCP"
                        className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-col gap-[5px]">
                      <label className="text-[12px] font-medium text-[var(--muted)]">
                        Argumentos
                      </label>
                      <input
                        type="text"
                        value={argsText}
                        onChange={(e) => setArgsText(e.target.value)}
                        placeholder="-y @modelcontextprotocol/server-github"
                        aria-label="Argumentos do comando"
                        className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>

                  {renderKvEditor(
                    'env',
                    envRows,
                    'Variáveis de ambiente',
                    'GITHUB_TOKEN',
                    'Valor (criptografado no cofre)'
                  )}
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-[5px]">
                    <label className="text-[12px] font-medium text-[var(--muted)]">URL do servidor</label>
                    <input
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://mcp.example.com/mcp"
                      aria-label="URL do servidor MCP remoto"
                      className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  {renderKvEditor(
                    'header',
                    headerRows,
                    'Cabeçalhos (Headers)',
                    'X-API-Key',
                    'Valor do cabeçalho'
                  )}
                </>
              )}

              {/* Authentication */}
              <div className="flex flex-col gap-[7px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">Autenticação</label>
                <div className="flex items-center gap-[8px]">
                  <div
                    role="radiogroup"
                    aria-label="Tipo de autenticação"
                    className="inline-flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] border border-[var(--line)]"
                  >
                    {(
                      [
                        { id: 'none', label: 'Nenhuma' },
                        { id: 'token', label: 'Token' }
                      ] as Array<{ id: PluginAuthType; label: string }>
                    ).map((opt) => {
                      const isOn = authType === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={isOn}
                          onClick={() => setAuthType(opt.id)}
                          className={`text-[12px] px-[11px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                            isOn
                              ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {authType === 'token' && (
                  <div className="flex flex-col gap-[5px]">
                    <div className="relative">
                      <input
                        type={authTokenRevealed ? 'text' : 'password'}
                        value={authToken}
                        onChange={(e) => setAuthToken(e.target.value)}
                        placeholder="Cole o token de acesso…"
                        aria-label="Token de autenticação"
                        className="w-full h-[34px] pl-[11px] pr-[34px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAuthTokenRevealed((prev) => !prev)}
                        aria-label={authTokenRevealed ? 'Ocultar token' : 'Mostrar token'}
                        className="absolute right-[5px] top-1/2 -translate-y-1/2 w-[24px] h-[24px] rounded-[5px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {authTokenRevealed ? (
                          <EyeOff className="w-[13px] h-[13px]" />
                        ) : (
                          <Eye className="w-[13px] h-[13px]" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--faint)]">
                      {activeTab === 'remote'
                        ? 'Enviado automaticamente como cabeçalho Authorization: Bearer <token> e armazenado no cofre criptografado.'
                        : 'Armazenado no cofre criptografado do sistema e nunca gravado em plugins.json.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Availability */}
              <div className="flex flex-col gap-[7px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">Disponível em</label>
                <div
                  role="radiogroup"
                  aria-label="Disponibilidade do plugin"
                  className="inline-flex self-start gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] border border-[var(--line)] flex-wrap"
                >
                  {(
                    [
                      { id: 'all', label: 'Todos os agentes' },
                      { id: 'agents', label: 'Agentes escolhidos' },
                      { id: 'project', label: 'Projeto' }
                    ] as Array<{ id: PluginAvailabilityScope; label: string }>
                  ).map((opt) => {
                    const isOn = availabilityScope === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isOn}
                        onClick={() => setAvailabilityScope(opt.id)}
                        className={`text-[12px] px-[10px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>

                {availabilityScope === 'agents' && (
                  <div className="flex flex-wrap gap-[6px] pt-[2px]">
                    {customAgents.length === 0 ? (
                      <span className="text-[11.5px] text-[var(--faint)]">
                        Nenhum agente customizado criado ainda. Você pode vincular depois no editor do agente.
                      </span>
                    ) : (
                      customAgents.map((agent) => {
                        const isChecked = selectedAgentIds.includes(agent.id)
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            onClick={() => toggleAgentSelection(agent.id)}
                            className={`inline-flex items-center gap-[5px] h-[26px] px-[9px] rounded-full text-[12px] border transition-colors cursor-pointer ${
                              isChecked
                                ? 'bg-[var(--accent-soft)] border-[var(--accent-line)] text-[var(--accent-text)]'
                                : 'bg-[var(--hover)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            <i className="emo text-[12px]">{agent.emoji || '🤖'}</i>
                            <span className="max-w-[140px] truncate">{agent.name}</span>
                          </button>
                        )
                      })
                    )}
                  </div>
                )}

                {availabilityScope === 'project' && (
                  <div className="pt-[2px]">
                    <InlineSelect
                      ariaLabel="Projeto do plugin"
                      value={selectedProjectId}
                      options={projectOptions}
                      onChange={setSelectedProjectId}
                    />
                  </div>
                )}
              </div>

              {/* Machine Scope */}
              <div className="flex flex-col gap-[6px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">Máquina</label>
                <div
                  role="radiogroup"
                  aria-label="Escopo de máquina"
                  className="inline-flex self-start gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] border border-[var(--line)]"
                >
                  {(
                    [
                      { id: 'this', label: `Só esta máquina (${machineLabel})` },
                      { id: 'all', label: 'Todas as máquinas' }
                    ] as Array<{ id: 'this' | 'all'; label: string }>
                  ).map((opt) => {
                    const isOn = machineScope === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isOn}
                        onClick={() => setMachineScope(opt.id)}
                        className={`text-[12px] px-[10px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Test Connection Result */}
              {testResult && (
                <div
                  className={`px-[12px] py-[10px] rounded-[10px] border text-[12.5px] leading-[1.45] flex flex-col gap-[6px] ${
                    testResult.ok
                      ? 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
                      : 'bg-[var(--red-soft)] border-[var(--red-line)] text-[var(--red-text)]'
                  }`}
                >
                  <div className="flex items-center gap-[7px] font-medium">
                    {testResult.ok ? (
                      <CheckCircle2 className="w-[14px] h-[14px] shrink-0" />
                    ) : (
                      <AlertTriangle className="w-[14px] h-[14px] shrink-0" />
                    )}
                    <span>
                      {testResult.ok
                        ? `Conectado · ${(testResult.tools || []).length} ${
                            (testResult.tools || []).length === 1 ? 'ferramenta' : 'ferramentas'
                          }`
                        : testResult.error || 'Falha ao conectar ao servidor MCP.'}
                    </span>
                  </div>

                  {testResult.ok && testResult.tools && testResult.tools.length > 0 && (
                    <div className="flex flex-wrap gap-[5px] max-h-[96px] overflow-y-auto pt-[2px]">
                      {testResult.tools.map((tool) => (
                        <span
                          key={tool.name}
                          className="inline-flex items-center gap-[4px] px-[7px] py-[2px] rounded-[5px] bg-[var(--field)] border border-[var(--fieldline)] text-[11px] font-mono text-[var(--text)]"
                        >
                          <span>{tool.name}</span>
                          <span
                            className={`text-[9.5px] font-sans px-[4px] rounded ${
                              tool.access === 'read'
                                ? 'bg-[var(--green-soft)] text-[var(--green-text)]'
                                : 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                            }`}
                          >
                            {tool.access === 'read' ? 'leitura' : 'escrita'}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* JSON TAB */}
          {activeTab === 'json' && (
            <div className="flex flex-col gap-[12px]">
              <div className="flex items-center justify-between gap-[8px]">
                <div className="flex flex-col">
                  <label className="text-[12px] font-medium text-[var(--muted)]">
                    Configuração JSON (<code className="font-mono text-[11px]">mcpServers</code>)
                  </label>
                  <span className="text-[11px] text-[var(--faint)]">
                    Compatível com Cursor, Codex e agy.
                  </span>
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileImport}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-[5px] h-[28px] px-[10px] rounded-[7px] text-[12px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer"
                  >
                    <Upload className="w-[12.5px] h-[12.5px]" />
                    <span>Importar .json</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={7}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder={`{\n  "mcpServers": {\n    "github": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-github"],\n      "env": { "GITHUB_TOKEN": "ghp_..." }\n    }\n  }\n}`}
                aria-label="JSON de servidores MCP"
                className="w-full bg-[var(--field)] border border-[var(--fieldline)] rounded-[10px] px-[12px] py-[10px] font-mono text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] leading-[1.55] focus:border-[var(--accent)] focus:outline-none resize-y"
              />

              {isParsingJson && (
                <div className="flex items-center gap-[8px] px-[12px] py-[9px] rounded-[9px] bg-[var(--raise)] border border-[var(--line)] text-[12px] text-[var(--muted)]">
                  <Loader2 className="w-[13px] h-[13px] animate-spin text-[var(--accent-text)]" />
                  <span>Validando servidores…</span>
                </div>
              )}

              {jsonParseError && !isParsingJson && (
                <div className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]">
                  {jsonParseError}
                </div>
              )}

              {!isParsingJson && parsedEntries.length > 0 && (
                <div className="flex flex-col gap-[8px]">
                  <div className="flex items-center justify-between text-[11.5px] text-[var(--faint)] font-medium">
                    <span>
                      {parsedEntries.length}{' '}
                      {parsedEntries.length === 1
                        ? 'servidor detectado'
                        : 'servidores detectados'}{' '}
                      ({selectedEntryNames.length} selecionado
                      {selectedEntryNames.length === 1 ? '' : 's'})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedEntryNames.length === parsedEntries.length) {
                          setSelectedEntryNames([])
                        } else {
                          setSelectedEntryNames(parsedEntries.map((e) => e.name))
                        }
                      }}
                      className="text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      {selectedEntryNames.length === parsedEntries.length
                        ? 'Desmarcar todos'
                        : 'Selecionar todos'}
                    </button>
                  </div>

                  <div className="flex flex-col gap-[6px] max-h-[210px] overflow-y-auto pr-[2px]">
                    {parsedEntries.map((entry) => {
                      const isChecked = selectedEntryNames.includes(entry.name)
                      const secretCount = entry.secretKeys.length
                      return (
                        <div
                          key={entry.name}
                          onClick={() => toggleEntrySelection(entry.name)}
                          className={`flex items-start gap-[10px] p-[10px] rounded-[9px] border transition-colors cursor-pointer ${
                            isChecked
                              ? 'bg-[var(--accent-tint)] border-[var(--accent-line)]'
                              : 'bg-[var(--raise)] border-[var(--line)]'
                          }`}
                        >
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isChecked}
                            aria-label={`Selecionar ${entry.name}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleEntrySelection(entry.name)
                            }}
                            className={`mt-[2px] w-[16px] h-[16px] rounded-[4px] border grid place-items-center shrink-0 transition-colors cursor-pointer ${
                              isChecked
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                : 'bg-[var(--field)] border-[var(--fieldline)]'
                            }`}
                          >
                            {isChecked && <Check className="w-[11px] h-[11px] stroke-[2.5]" />}
                          </button>

                          <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                            <div className="flex items-center gap-[6px] flex-wrap">
                              <span className="text-[13px] font-semibold text-[var(--text)] truncate">
                                {entry.name}
                              </span>
                              <span className="text-[10.5px] px-[6px] py-[1px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[var(--muted)]">
                                {entry.type === 'stdio' ? 'Local · stdio' : 'Remoto · HTTP'}
                              </span>
                              {(entry.hasPlaintextSecrets || secretCount > 0) && (
                                <span className="inline-flex items-center gap-[4px] text-[10.5px] px-[6px] py-[1px] rounded-full bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[var(--amber-text)]">
                                  <Lock className="w-[9.5px] h-[9.5px]" />
                                  <span>
                                    {secretCount > 0
                                      ? `${secretCount} segredo${secretCount === 1 ? '' : 's'} → cofre`
                                      : 'Tokens movidos para o cofre'}
                                  </span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--faint)] truncate">
                              {entry.type === 'stdio'
                                ? `${entry.command || ''} ${(entry.args || []).join(' ')}`.trim()
                                : entry.url || ''}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Linux basic_text safeStorage confirmation warning */}
          {basicTextConfirmPending && (
            <div className="p-[12px] rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[8px]">
              <div className="flex items-start gap-[8px] text-[12.5px] text-[var(--amber-text)] leading-[1.45]">
                <ShieldAlert className="w-[16px] h-[16px] shrink-0 mt-[1px]" />
                <div>
                  <div className="font-semibold">Nenhum chaveiro do sistema detectado (basic_text)</div>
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

          {/* Save Error */}
          {saveError && (
            <div className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]">
              {saveError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-[8px] px-[20px] py-[13px] border-t border-[var(--line)] bg-[var(--bg)] shrink-0">
          {(activeTab === 'local' || activeTab === 'remote') && (
            <button
              type="button"
              disabled={!canTestConnection}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-[6px] h-[32px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors disabled:opacity-40 cursor-pointer"
            >
              {isTesting ? (
                <Loader2 className="w-[13px] h-[13px] animate-spin" />
              ) : (
                <Zap className="w-[13px] h-[13px] text-[var(--accent-text)]" />
              )}
              <span>{isTesting ? 'Testando…' : 'Testar conexão'}</span>
            </button>
          )}

          <span className="flex-1" />

          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="inline-flex items-center gap-[6px] h-[32px] px-[13px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-45"
          >
            <span>Cancelar</span>
          </button>

          <button
            type="button"
            disabled={!canSave}
            onClick={() => void executeSave(false)}
            className="inline-flex items-center gap-[6px] h-[32px] px-[14px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity disabled:opacity-40 cursor-pointer"
          >
            {isSaving && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
            <span>
              {isSaving
                ? 'Salvando…'
                : activeTab === 'json'
                  ? selectedEntryNames.length > 1
                    ? `Importar (${selectedEntryNames.length})`
                    : 'Importar'
                  : 'Adicionar plugin'}
            </span>
          </button>
        </div>
      </div>

      {emojiPickerOpen && (
        <EmojiPicker
          anchorRect={emojiBtnRef.current?.getBoundingClientRect() || null}
          onSelect={(picked) => setIcon(picked)}
          onRemove={() => setIcon('🔌')}
          onClose={() => setEmojiPickerOpen(false)}
        />
      )}
    </div>
  )
}
