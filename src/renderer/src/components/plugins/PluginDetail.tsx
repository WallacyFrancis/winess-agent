import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Folder,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  Wrench,
  Zap
} from 'lucide-react'
import {
  AgentProfile,
  MachineIdentity,
  PluginAuthType,
  PluginAvailability,
  PluginAvailabilityScope,
  PluginRecord,
  PluginTestResult,
  PluginUpdatePayload,
  PluginVaultStatus,
  Project
} from '../../types'
import { EmojiPicker } from '../shared/EmojiPicker'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { ToastVariant } from '../Toast'

export type PluginDetailTab = 'tools' | 'access' | 'config'

export interface PluginDetailProps {
  plugin: PluginRecord
  currentMachine: MachineIdentity | null
  customAgents: AgentProfile[]
  projects: Project[]
  onBack: () => void
  onUpdated: (plugin: PluginRecord) => void
  onDeleted: (pluginId: string) => void
  onReconnect?: (plugin: PluginRecord) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

interface EditableKvRow {
  id: string
  originalKey?: string
  key: string
  value: string
  hasStoredSecret: boolean
  isSecret: boolean
  revealed: boolean
}

const SECRET_KEY_RE =
  /(token|secret|key|pass|pwd|auth|bearer|credential|cookie|session|private|pat|jwt|api[_-]?key)/i

function looksLikeSecretKey(key: string): boolean {
  return SECRET_KEY_RE.test(key.trim())
}

function makeRowId(): string {
  return `kv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function formatArgsArray(args?: string[]): string {
  if (!args || args.length === 0) return ''
  return args
    .map((arg) => (/\s|["']/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg))
    .join(' ')
}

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
      if (ch === quote) quote = null
      else current += ch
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
  if (current.length > 0) args.push(current)
  return args
}

function buildRowsFromPlugin(plugin: PluginRecord): EditableKvRow[] {
  const names = plugin.type === 'stdio' ? plugin.envNames || [] : plugin.headerNames || []
  const plainValues = plugin.type === 'stdio' ? plugin.envValues || {} : plugin.headerValues || {}
  const secretRefs = plugin.secretRefs || {}

  return names.map((key) => {
    const hasStoredSecret = Boolean(secretRefs[key])
    return {
      id: makeRowId(),
      originalKey: key,
      key,
      value: hasStoredSecret ? '' : plainValues[key] ?? '',
      hasStoredSecret,
      isSecret: hasStoredSecret || looksLikeSecretKey(key),
      revealed: false
    }
  })
}

export const PluginDetail: React.FC<PluginDetailProps> = ({
  plugin,
  currentMachine,
  customAgents,
  projects,
  onBack,
  onUpdated,
  onDeleted,
  onReconnect,
  onToast
}) => {
  const emojiBtnRef = useRef<HTMLButtonElement>(null)

  const [activeTab, setActiveTab] = useState<PluginDetailTab>('tools')
  const [isTogglingMaster, setIsTogglingMaster] = useState(false)
  const [togglingToolName, setTogglingToolName] = useState<string | null>(null)
  const [isRefreshingTools, setIsRefreshingTools] = useState(false)
  const [toolsError, setToolsError] = useState<string | null>(null)

  // Access tab state
  const [availabilityScope, setAvailabilityScope] = useState<PluginAvailabilityScope>(
    plugin.availability?.scope || 'all'
  )
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>(
    plugin.availability?.agentIds || []
  )
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    plugin.availability?.projectId || projects[0]?.id || ''
  )
  const [machineScopeValue, setMachineScopeValue] = useState<string>(plugin.machineScope || 'all')
  const [isSavingAccess, setIsSavingAccess] = useState(false)

  // Config tab state
  const [name, setName] = useState(plugin.name)
  const [icon, setIcon] = useState(plugin.icon || '🔌')
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [command, setCommand] = useState(plugin.command || '')
  const [argsText, setArgsText] = useState(() => formatArgsArray(plugin.args))
  const [url, setUrl] = useState(plugin.url || '')
  const [kvRows, setKvRows] = useState<EditableKvRow[]>(() => buildRowsFromPlugin(plugin))
  const [removedKeys, setRemovedKeys] = useState<string[]>([])
  const [authType, setAuthType] = useState<PluginAuthType>(plugin.authType || 'none')
  const [newAuthToken, setNewAuthToken] = useState('')
  const [authTokenRevealed, setAuthTokenRevealed] = useState(false)
  const [clearAuthToken, setClearAuthToken] = useState(false)

  const [isTestingConfig, setIsTestingConfig] = useState(false)
  const [configTestResult, setConfigTestResult] = useState<PluginTestResult | null>(null)
  const [isSavingConfig, setIsSavingConfig] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)
  const [vaultStatus, setVaultStatus] = useState<PluginVaultStatus | null>(null)
  const [basicTextConfirmPending, setBasicTextConfirmPending] = useState(false)

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const currentMachineId = currentMachine?.id || 'local'
  const currentMachineName = currentMachine?.name || 'esta máquina'
  const isOtherMachine =
    plugin.machineScope !== 'all' &&
    Boolean(currentMachine?.id) &&
    plugin.machineScope !== currentMachine?.id

  const effectiveStatus = isOtherMachine ? 'unavailable' : plugin.status

  const hasStoredAuthToken = Boolean(
    plugin.secretRefs &&
      (plugin.secretRefs['__auth_token__'] ||
        plugin.secretRefs['authToken'] ||
        plugin.secretRefs['Authorization'])
  )

  // Sync local form state when switching to a different plugin or when plugin updates
  useEffect(() => {
    setAvailabilityScope(plugin.availability?.scope || 'all')
    setSelectedAgentIds(plugin.availability?.agentIds || [])
    setSelectedProjectId(plugin.availability?.projectId || projects[0]?.id || '')
    setMachineScopeValue(plugin.machineScope || 'all')

    setName(plugin.name)
    setIcon(plugin.icon || '🔌')
    setCommand(plugin.command || '')
    setArgsText(formatArgsArray(plugin.args))
    setUrl(plugin.url || '')
    setKvRows(buildRowsFromPlugin(plugin))
    setRemovedKeys([])
    setAuthType(plugin.authType || 'none')
    setNewAuthToken('')
    setClearAuthToken(false)
    setConfigTestResult(null)
    setConfigError(null)
    setBasicTextConfirmPending(false)
    setConfirmDeleteOpen(false)
  }, [plugin.id, plugin.updatedAt, projects])

  useEffect(() => {
    void window.winessAPI?.plugins
      ?.getVaultStatus()
      .then((s) => setVaultStatus(s))
      .catch(() => setVaultStatus(null))
  }, [])

  const projectOptions = useMemo<InlineSelectOption[]>(
    () => [
      { value: '', label: 'Selecione um projeto…' },
      ...projects.map((p) => ({ value: p.id, label: `📁 ${p.name}` }))
    ],
    [projects]
  )

  // Compute "Usado por" lists (agents and projects referencing/using this plugin)
  const usedByAgents = useMemo(() => {
    const scope = plugin.availability?.scope || 'all'
    const scopeAgentIds = new Set(plugin.availability?.agentIds || [])
    return customAgents.filter((agent) => {
      if (Array.isArray(agent.pluginIds) && agent.pluginIds.includes(plugin.id)) {
        return true
      }
      if (scope === 'all') return true
      if (scope === 'agents') return scopeAgentIds.has(agent.id)
      if (scope === 'project' && plugin.availability?.projectId) {
        return agent.scopeProjectId === plugin.availability.projectId
      }
      return false
    })
  }, [customAgents, plugin.availability, plugin.id])

  const usedByProjects = useMemo(() => {
    const scope = plugin.availability?.scope || 'all'
    if (scope === 'project' && plugin.availability?.projectId) {
      return projects.filter((p) => p.id === plugin.availability.projectId)
    }
    if (scope === 'all') {
      return projects
    }
    const projectIdsFromAgents = new Set(
      usedByAgents.map((a) => a.scopeProjectId).filter((id): id is string => Boolean(id))
    )
    return projects.filter((p) => projectIdsFromAgents.has(p.id))
  }, [projects, plugin.availability, usedByAgents])

  const enabledToolsCount = useMemo(
    () => (plugin.tools || []).filter((t) => t.enabled).length,
    [plugin.tools]
  )

  const handleToggleMaster = async (): Promise<void> => {
    if (isTogglingMaster) return
    setIsTogglingMaster(true)
    try {
      const res = await window.winessAPI.plugins.toggleEnabled({
        pluginId: plugin.id,
        enabled: !plugin.enabled
      })
      if (res.ok && res.plugin) {
        onUpdated(res.plugin)
      } else {
        onToast?.(res.error || 'Falha ao alternar status do plugin.', 'error')
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Falha ao alternar plugin.', 'error')
    } finally {
      setIsTogglingMaster(false)
    }
  }

  const handleToggleTool = async (toolName: string, nextEnabled: boolean): Promise<void> => {
    if (togglingToolName) return
    setTogglingToolName(toolName)
    try {
      const res = await window.winessAPI.plugins.toggleTool({
        pluginId: plugin.id,
        toolName,
        enabled: nextEnabled
      })
      if (res.ok && res.plugin) {
        onUpdated(res.plugin)
      } else {
        onToast?.(res.error || 'Falha ao atualizar ferramenta.', 'error')
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Falha ao atualizar ferramenta.', 'error')
    } finally {
      setTogglingToolName(null)
    }
  }

  const handleRefreshTools = async (): Promise<void> => {
    if (isRefreshingTools) return
    setIsRefreshingTools(true)
    setToolsError(null)
    try {
      const res = await window.winessAPI.plugins.testConnection({
        pluginId: plugin.id,
        timeoutMs: 15000
      })
      const refreshed = await window.winessAPI.plugins.get(plugin.id)
      if (refreshed) {
        onUpdated(refreshed)
      }
      if (res.ok) {
        const count = (res.tools || []).length
        onToast?.(
          `Conectado · ${count} ${count === 1 ? 'ferramenta encontrada' : 'ferramentas encontradas'}`,
          'info'
        )
      } else {
        setToolsError(res.error || 'Falha ao atualizar ferramentas.')
      }
    } catch (err) {
      setToolsError(err instanceof Error ? err.message : 'Erro ao testar conexão.')
    } finally {
      setIsRefreshingTools(false)
    }
  }

  const handleSaveAccess = async (): Promise<void> => {
    if (isSavingAccess) return
    setIsSavingAccess(true)
    try {
      const availability: PluginAvailability =
        availabilityScope === 'agents'
          ? { scope: 'agents', agentIds: selectedAgentIds }
          : availabilityScope === 'project'
            ? { scope: 'project', projectId: selectedProjectId || undefined }
            : { scope: 'all' }

      const res = await window.winessAPI.plugins.update({
        id: plugin.id,
        availability,
        machineScope: machineScopeValue
      })
      if (res.ok && res.plugin) {
        onUpdated(res.plugin)
        onToast?.('Permissões de acesso atualizadas', 'info')
      } else {
        onToast?.(res.error || 'Falha ao atualizar acesso.', 'error')
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Falha ao atualizar acesso.', 'error')
    } finally {
      setIsSavingAccess(false)
    }
  }

  const buildConfigUpdatePayload = (allowBasicText?: boolean): PluginUpdatePayload => {
    const isLocal = plugin.type === 'stdio'
    const env: Record<string, string> = {}
    const headers: Record<string, string> = {}
    const secretKeys: string[] = []

    for (const row of kvRows) {
      const k = row.key.trim()
      if (!k) continue
      // Only include value if non-secret OR if user typed a new value for a secret
      if (row.hasStoredSecret && row.value.length === 0) {
        // Keep existing stored secret untouched
        secretKeys.push(k)
        continue
      }
      if (isLocal) env[k] = row.value
      else headers[k] = row.value
      if (row.isSecret || looksLikeSecretKey(k)) {
        secretKeys.push(k)
      }
    }

    return {
      id: plugin.id,
      name: name.trim() || plugin.name,
      icon: icon.trim() || '🔌',
      type: plugin.type,
      command: isLocal ? command.trim() : undefined,
      args: isLocal ? parseArgsString(argsText) : undefined,
      url: !isLocal ? url.trim() : undefined,
      env: isLocal && Object.keys(env).length > 0 ? env : undefined,
      headers: !isLocal && Object.keys(headers).length > 0 ? headers : undefined,
      secretKeys: secretKeys.length > 0 ? Array.from(new Set(secretKeys)) : undefined,
      removedEnvNames: isLocal && removedKeys.length > 0 ? removedKeys : undefined,
      removedHeaderNames: !isLocal && removedKeys.length > 0 ? removedKeys : undefined,
      authType,
      authToken: authType === 'token' && newAuthToken.trim() ? newAuthToken.trim() : undefined,
      clearAuthToken: authType === 'none' || clearAuthToken ? true : undefined,
      allowBasicText
    }
  }

  const hasNewSecretsInConfig = (): boolean => {
    if (authType === 'token' && newAuthToken.trim().length > 0) return true
    return kvRows.some(
      (r) => r.key.trim().length > 0 && r.value.length > 0 && (r.isSecret || looksLikeSecretKey(r.key))
    )
  }

  const handleTestConfig = async (): Promise<void> => {
    if (isTestingConfig) return
    setIsTestingConfig(true)
    setConfigTestResult(null)
    setConfigError(null)
    try {
      const payload = buildConfigUpdatePayload(true)
      const res = await window.winessAPI.plugins.testConnection({
        draft: {
          name: payload.name || plugin.name,
          icon: payload.icon,
          type: plugin.type,
          command: payload.command,
          args: payload.args,
          url: payload.url,
          env: payload.env,
          headers: payload.headers,
          secretKeys: payload.secretKeys,
          authType: payload.authType,
          authToken: payload.authToken
        },
        existingPluginId: plugin.id,
        timeoutMs: 15000
      })
      setConfigTestResult(res)
    } catch (err) {
      setConfigTestResult({
        ok: false,
        status: 'error',
        error: err instanceof Error ? err.message : 'Falha ao testar conexão.',
        testedAt: new Date().toISOString()
      })
    } finally {
      setIsTestingConfig(false)
    }
  }

  const handleSaveConfig = async (allowBasicText: boolean): Promise<void> => {
    if (isSavingConfig) return
    setIsSavingConfig(true)
    setConfigError(null)
    try {
      if (!allowBasicText && hasNewSecretsInConfig()) {
        const latestVault =
          vaultStatus || (await window.winessAPI.plugins.getVaultStatus().catch(() => null))
        if (latestVault) setVaultStatus(latestVault)
        if (latestVault?.isBasicText) {
          setBasicTextConfirmPending(true)
          setIsSavingConfig(false)
          return
        }
      }

      const payload = buildConfigUpdatePayload(allowBasicText)
      const res = await window.winessAPI.plugins.update(payload)
      if (res.requiresBasicTextConfirm) {
        setBasicTextConfirmPending(true)
        setIsSavingConfig(false)
        return
      }
      if (!res.ok || !res.plugin) {
        setConfigError(res.error || 'Falha ao salvar configuração.')
        return
      }
      setBasicTextConfirmPending(false)
      setNewAuthToken('')
      setClearAuthToken(false)
      setRemovedKeys([])
      onUpdated(res.plugin)
      onToast?.('Configuração do plugin salva', 'info')
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao salvar configuração.')
    } finally {
      setIsSavingConfig(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (isDeleting) return
    setIsDeleting(true)
    try {
      const res = await window.winessAPI.plugins.delete(plugin.id)
      if (!res.ok) {
        setConfigError(res.error || 'Falha ao excluir plugin.')
        return
      }
      onToast?.(`Plugin "${plugin.name}" removido`, 'info')
      onDeleted(plugin.id)
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Erro ao excluir plugin.')
    } finally {
      setIsDeleting(false)
    }
  }

  const statusBadge = (() => {
    switch (effectiveStatus) {
      case 'connected':
        return {
          label: 'Conectado',
          dot: 'bg-[var(--green)]',
          cls: 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
        }
      case 'expired':
        return {
          label: 'Expirado',
          dot: 'bg-[var(--amber)]',
          cls: 'bg-[var(--amber-soft)] border-[var(--amber-line)] text-[var(--amber-text)]'
        }
      case 'unavailable':
        return {
          label: 'Indisponível nesta máquina',
          dot: 'bg-[var(--faint)]',
          cls: 'bg-[var(--hover)] border-[var(--line)] text-[var(--muted)]'
        }
      default:
        return {
          label: 'Erro',
          dot: 'bg-[var(--red)]',
          cls: 'bg-[var(--red-soft)] border-[var(--red-line)] text-[var(--red-text)]'
        }
    }
  })()

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Header */}
      <div className="flex items-start gap-[14px] pt-[18px] px-[28px] pb-[14px] shrink-0 select-none">
        <button
          type="button"
          onClick={onBack}
          aria-label="Voltar para lista de plugins"
          className="mt-[6px] w-[30px] h-[30px] rounded-[8px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-[14px] h-[14px]" />
        </button>

        <div className="w-[48px] h-[48px] rounded-[12px] bg-[var(--sel)] grid place-items-center text-[26px] shrink-0 emo">
          {plugin.icon || '🔌'}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-[8px] flex-wrap">
            <h1 className="text-[19px] font-semibold tracking-[-0.025em] leading-[1.25] text-[var(--text)] truncate">
              {plugin.name}
            </h1>
            <span className="inline-flex items-center gap-[4px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[var(--muted)]">
              {plugin.type === 'stdio' ? (
                <>
                  <Terminal className="w-[10.5px] h-[10.5px]" />
                  <span>Local · stdio</span>
                </>
              ) : (
                <>
                  <Globe className="w-[10.5px] h-[10.5px]" />
                  <span>Remoto · HTTP</span>
                </>
              )}
            </span>
            <span
              className={`inline-flex items-center gap-[5px] text-[11px] px-[8px] py-[1.5px] rounded-full border ${statusBadge.cls}`}
            >
              <span className={`w-[6px] h-[6px] rounded-full ${statusBadge.dot}`} />
              <span>{statusBadge.label}</span>
            </span>
          </div>

          <div className="text-[11.5px] font-mono text-[var(--faint)] truncate mt-[4px]">
            {plugin.type === 'stdio'
              ? `${plugin.command || ''} ${(plugin.args || []).join(' ')}`.trim()
              : plugin.url || ''}
          </div>
        </div>

        {/* Right Controls: Reconnect (if expired) + Master Toggle */}
        <div className="flex items-center gap-[10px] pt-[6px] shrink-0">
          {effectiveStatus === 'expired' && onReconnect && (
            <button
              type="button"
              onClick={() => onReconnect(plugin)}
              className="inline-flex items-center gap-[5px] h-[30px] px-[11px] rounded-[8px] text-[12px] font-medium bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[var(--amber-text)] hover:bg-[var(--amber-soft-hover)] transition-colors cursor-pointer"
            >
              <KeyRound className="w-[12.5px] h-[12.5px]" />
              <span>Reconectar</span>
            </button>
          )}

          <div className="flex items-center gap-[8px] text-[12px] text-[var(--muted)]">
            <span>{plugin.enabled ? 'Ativo' : 'Desativado'}</span>
            <button
              type="button"
              role="switch"
              disabled={isTogglingMaster}
              aria-checked={plugin.enabled}
              aria-label={plugin.enabled ? 'Desativar plugin' : 'Ativar plugin'}
              onClick={() => void handleToggleMaster()}
              className={`w-[30px] h-[17px] rounded-full relative shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                plugin.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
              }`}
            >
              <span
                className={`absolute top-[2px] w-[13px] h-[13px] rounded-full bg-white transition-all ${
                  plugin.enabled ? 'left-[15px]' : 'left-[2px]'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Tabs: Ferramentas | Acesso | Configuração */}
      <div
        role="tablist"
        aria-label="Abas do plugin"
        className="flex items-end gap-[20px] px-[28px] h-[40px] border-b border-[var(--line)] shrink-0 select-none"
      >
        {(
          [
            { id: 'tools', label: `Ferramentas (${(plugin.tools || []).length})` },
            { id: 'access', label: 'Acesso' },
            { id: 'config', label: 'Configuração' }
          ] as Array<{ id: PluginDetailTab; label: string }>
        ).map((tab) => {
          const isOn = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isOn}
              onClick={() => setActiveTab(tab.id)}
              className={`pb-[10px] text-[13px] border-b-[1.5px] -mb-[1px] transition-colors cursor-pointer ${
                isOn
                  ? 'text-[var(--text)] border-[var(--accent)] font-medium'
                  : 'text-[var(--faint)] border-transparent hover:text-[var(--muted)]'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-[28px] py-[20px]">
        <div className="max-w-[760px] w-full mx-auto flex flex-col gap-[16px]">
          {/* TAB 1: FERRAMENTAS */}
          {activeTab === 'tools' && (
            <>
              <div className="flex items-center justify-between gap-[10px] flex-wrap">
                <div className="text-[12.5px] text-[var(--muted)]">
                  {(plugin.tools || []).length === 0
                    ? 'Nenhuma ferramenta descoberta ainda.'
                    : `${enabledToolsCount} de ${plugin.tools.length} ferramenta${
                        plugin.tools.length === 1 ? '' : 's'
                      } ativa${enabledToolsCount === 1 ? '' : 's'}. Ferramentas de escrita vêm desativadas por padrão na importação.`}
                </div>
                <button
                  type="button"
                  disabled={isRefreshingTools || isOtherMachine}
                  onClick={() => void handleRefreshTools()}
                  className="inline-flex items-center gap-[6px] h-[30px] px-[11px] rounded-[8px] text-[12px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <RefreshCw
                    className={`w-[12.5px] h-[12.5px] ${isRefreshingTools ? 'animate-spin' : ''}`}
                  />
                  <span>{isRefreshingTools ? 'Atualizando…' : 'Atualizar ferramentas'}</span>
                </button>
              </div>

              {toolsError && (
                <div className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12.5px] text-[var(--red-text)]">
                  {toolsError}
                </div>
              )}

              {plugin.lastError && !toolsError && effectiveStatus === 'error' && (
                <div className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12.5px] text-[var(--red-text)]">
                  Último erro: {plugin.lastError}
                </div>
              )}

              {(plugin.tools || []).length === 0 ? (
                <div className="p-[24px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] flex flex-col items-center text-center gap-[10px]">
                  <Wrench className="w-[22px] h-[22px] text-[var(--faint)]" />
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    Lista de ferramentas vazia
                  </div>
                  <p className="text-[12px] text-[var(--muted)] max-w-[360px]">
                    Execute um teste de conexão para consultar <code className="font-mono">tools/list</code>{' '}
                    neste servidor MCP e habilitar individualmente cada ferramenta.
                  </p>
                  <button
                    type="button"
                    disabled={isRefreshingTools || isOtherMachine}
                    onClick={() => void handleRefreshTools()}
                    className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 disabled:opacity-45 cursor-pointer"
                  >
                    <Zap className="w-[12.5px] h-[12.5px]" />
                    <span>Testar e listar ferramentas</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line)] rounded-[11px] bg-[var(--raise)] border border-[var(--line)] overflow-hidden">
                  {plugin.tools.map((tool) => {
                    const isRead = tool.access === 'read'
                    const isBusy = togglingToolName === tool.name
                    return (
                      <div
                        key={tool.name}
                        className="flex items-start justify-between gap-[14px] px-[14px] py-[11px] hover:bg-[var(--hover)] transition-colors"
                      >
                        <div className="min-w-0 flex-1 flex flex-col gap-[3px]">
                          <div className="flex items-center gap-[7px] flex-wrap">
                            <span className="font-mono text-[12.5px] font-medium text-[var(--text)] break-all">
                              {tool.name}
                            </span>
                            <span
                              className={`text-[10.5px] font-medium px-[7px] py-[1px] rounded-full border ${
                                isRead
                                  ? 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
                                  : 'bg-[var(--amber-soft)] border-[var(--amber-line)] text-[var(--amber-text)]'
                              }`}
                            >
                              {isRead ? 'leitura' : 'escrita'}
                            </span>
                          </div>
                          {tool.description && (
                            <p className="text-[12px] text-[var(--muted)] leading-[1.45]">
                              {tool.description}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          role="switch"
                          disabled={isBusy}
                          aria-checked={tool.enabled}
                          aria-label={`${tool.enabled ? 'Desativar' : 'Ativar'} ferramenta ${tool.name}`}
                          onClick={() => void handleToggleTool(tool.name, !tool.enabled)}
                          className={`mt-[2px] w-[28px] h-[16px] rounded-full relative shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                            tool.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
                          }`}
                        >
                          <span
                            className={`absolute top-[2px] w-[12px] h-[12px] rounded-full bg-white transition-all ${
                              tool.enabled ? 'left-[14px]' : 'left-[2px]'
                            }`}
                          />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {/* TAB 2: ACESSO */}
          {activeTab === 'access' && (
            <>
              <div className="p-[16px] rounded-[11px] bg-[var(--raise)] border border-[var(--line)] flex flex-col gap-[14px]">
                <div className="flex flex-col gap-[7px]">
                  <label className="text-[12.5px] font-medium text-[var(--text)]">
                    Disponível em
                  </label>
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
                          className={`text-[12px] px-[11px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                            isOn
                              ? 'bg-[var(--bg)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>

                  {availabilityScope === 'agents' && (
                    <div className="flex flex-wrap gap-[6px] pt-[4px]">
                      {customAgents.length === 0 ? (
                        <span className="text-[12px] text-[var(--faint)]">
                          Nenhum agente customizado criado ainda.
                        </span>
                      ) : (
                        customAgents.map((agent) => {
                          const isChecked = selectedAgentIds.includes(agent.id)
                          return (
                            <button
                              key={agent.id}
                              type="button"
                              onClick={() =>
                                setSelectedAgentIds((prev) =>
                                  prev.includes(agent.id)
                                    ? prev.filter((id) => id !== agent.id)
                                    : [...prev, agent.id]
                                )
                              }
                              className={`inline-flex items-center gap-[5px] h-[27px] px-[10px] rounded-full text-[12px] border transition-colors cursor-pointer ${
                                isChecked
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-line)] text-[var(--accent-text)]'
                                  : 'bg-[var(--hover)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                              }`}
                            >
                              <i className="emo text-[12px]">{agent.emoji || '🤖'}</i>
                              <span className="max-w-[160px] truncate">{agent.name}</span>
                            </button>
                          )
                        })
                      )}
                    </div>
                  )}

                  {availabilityScope === 'project' && (
                    <div className="pt-[4px]">
                      <InlineSelect
                        ariaLabel="Projeto com acesso ao plugin"
                        value={selectedProjectId}
                        options={projectOptions}
                        onChange={setSelectedProjectId}
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-[7px] pt-[6px] border-t border-[var(--line)]">
                  <label className="text-[12.5px] font-medium text-[var(--text)]">
                    Escopo de máquina
                  </label>
                  <div
                    role="radiogroup"
                    aria-label="Escopo de máquina"
                    className="inline-flex self-start gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] border border-[var(--line)] flex-wrap"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={machineScopeValue === 'all'}
                      onClick={() => setMachineScopeValue('all')}
                      className={`text-[12px] px-[11px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                        machineScopeValue === 'all'
                          ? 'bg-[var(--bg)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Todas as máquinas
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={machineScopeValue === currentMachineId}
                      onClick={() => setMachineScopeValue(currentMachineId)}
                      className={`text-[12px] px-[11px] py-[4px] rounded-[6px] transition-colors cursor-pointer ${
                        machineScopeValue === currentMachineId
                          ? 'bg-[var(--bg)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      Só esta máquina ({currentMachineName})
                    </button>
                    {isOtherMachine && machineScopeValue === plugin.machineScope && (
                      <span className="inline-flex items-center px-[9px] text-[11.5px] text-[var(--faint)]">
                        Atual: Só {plugin.machineName || plugin.machineScope}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex justify-end pt-[4px]">
                  <button
                    type="button"
                    disabled={isSavingAccess}
                    onClick={() => void handleSaveAccess()}
                    className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 disabled:opacity-45 cursor-pointer"
                  >
                    {isSavingAccess && <Loader2 className="w-[12.5px] h-[12.5px] animate-spin" />}
                    <span>Salvar acesso</span>
                  </button>
                </div>
              </div>

              {/* Usado por */}
              <div className="p-[16px] rounded-[11px] bg-[var(--raise)] border border-[var(--line)] flex flex-col gap-[12px]">
                <div className="text-[13px] font-semibold text-[var(--text)]">Usado por</div>

                <div className="flex flex-col gap-[6px]">
                  <div className="text-[11.5px] font-medium text-[var(--faint)] uppercase tracking-[0.04em]">
                    Agentes ({usedByAgents.length})
                  </div>
                  {usedByAgents.length === 0 ? (
                    <div className="text-[12px] text-[var(--muted)]">
                      Nenhum agente vinculado no momento.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-[6px]">
                      {usedByAgents.map((agent) => (
                        <span
                          key={agent.id}
                          className="inline-flex items-center gap-[6px] h-[27px] px-[10px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                        >
                          <i className="emo text-[12.5px]">{agent.emoji || '🤖'}</i>
                          <span className="max-w-[180px] truncate">{agent.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-[6px] pt-[8px] border-t border-[var(--line)]">
                  <div className="text-[11.5px] font-medium text-[var(--faint)] uppercase tracking-[0.04em]">
                    Projetos ({usedByProjects.length})
                  </div>
                  {usedByProjects.length === 0 ? (
                    <div className="text-[12px] text-[var(--muted)]">
                      Nenhum projeto específico vinculado.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-[6px]">
                      {usedByProjects.map((project) => (
                        <span
                          key={project.id}
                          className="inline-flex items-center gap-[6px] h-[27px] px-[10px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                        >
                          <Folder className="w-[12px] h-[12px] text-[var(--faint)]" />
                          <span className="max-w-[200px] truncate">{project.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* TAB 3: CONFIGURAÇÃO */}
          {activeTab === 'config' && (
            <div className="flex flex-col gap-[14px]">
              {/* Name + Icon */}
              <div className="flex items-end gap-[10px]">
                <div className="flex flex-col gap-[5px] shrink-0">
                  <label className="text-[12px] font-medium text-[var(--muted)]">Ícone</label>
                  <button
                    ref={emojiBtnRef}
                    type="button"
                    onClick={() => setEmojiPickerOpen((prev) => !prev)}
                    aria-label="Alterar ícone do plugin"
                    className="w-[38px] h-[34px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] hover:bg-[var(--sel)] grid place-items-center text-[18px] cursor-pointer emo"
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
                    aria-label="Nome do plugin"
                    className="w-full h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Command/Args or URL */}
              {plugin.type === 'stdio' ? (
                <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-[10px]">
                  <div className="flex flex-col gap-[5px]">
                    <label className="text-[12px] font-medium text-[var(--muted)]">Comando</label>
                    <input
                      type="text"
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      aria-label="Comando do plugin"
                      className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-[5px]">
                    <label className="text-[12px] font-medium text-[var(--muted)]">Argumentos</label>
                    <input
                      type="text"
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      aria-label="Argumentos do plugin"
                      className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-[5px]">
                  <label className="text-[12px] font-medium text-[var(--muted)]">URL</label>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    aria-label="URL do plugin"
                    className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              )}

              {/* Env Vars or Headers */}
              <div className="flex flex-col gap-[6px]">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-medium text-[var(--muted)]">
                    {plugin.type === 'stdio' ? 'Variáveis de ambiente' : 'Cabeçalhos (Headers)'}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setKvRows((prev) => [
                        ...prev,
                        {
                          id: makeRowId(),
                          key: '',
                          value: '',
                          hasStoredSecret: false,
                          isSecret: true,
                          revealed: false
                        }
                      ])
                    }
                    className="inline-flex items-center gap-[4px] h-[24px] px-[8px] rounded-[6px] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] cursor-pointer"
                  >
                    <Plus className="w-[11px] h-[11px]" />
                    <span>Adicionar</span>
                  </button>
                </div>

                {kvRows.length === 0 ? (
                  <div className="text-[11.5px] text-[var(--faint)] px-[10px] py-[8px] rounded-[8px] bg-[var(--hover)] border border-dashed border-[var(--line)]">
                    Nenhuma entrada configurada.
                  </div>
                ) : (
                  <div className="flex flex-col gap-[6px]">
                    {kvRows.map((row) => (
                      <div key={row.id} className="flex items-center gap-[6px]">
                        <input
                          type="text"
                          value={row.key}
                          onChange={(e) => {
                            const nextKey = e.target.value
                            setKvRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      key: nextKey,
                                      isSecret: r.hasStoredSecret || looksLikeSecretKey(nextKey) || r.isSecret
                                    }
                                  : r
                              )
                            )
                          }}
                          placeholder={plugin.type === 'stdio' ? 'CHAVE_ENV' : 'X-Header'}
                          className="w-[36%] h-[32px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={row.revealed ? 'text' : 'password'}
                            value={row.value}
                            onChange={(e) => {
                              const nextVal = e.target.value
                              setKvRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, value: nextVal } : r))
                              )
                            }}
                            placeholder={
                              row.hasStoredSecret
                                ? '•••••••• (salvo no cofre — digite para atualizar)'
                                : 'Valor'
                            }
                            className="w-full h-[32px] pl-[9px] pr-[30px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setKvRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, revealed: !r.revealed } : r
                                )
                              )
                            }
                            aria-label={row.revealed ? 'Ocultar valor' : 'Mostrar valor digitado'}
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
                          onClick={() =>
                            setKvRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, isSecret: !r.isSecret } : r
                              )
                            )
                          }
                          title={
                            row.isSecret
                              ? 'Protegido no cofre criptografado'
                              : 'Valor comum (clique para proteger no cofre)'
                          }
                          className={`w-[28px] h-[32px] rounded-[7px] grid place-items-center border cursor-pointer shrink-0 ${
                            row.isSecret
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-line)] text-[var(--accent-text)]'
                              : 'bg-[var(--hover)] border-[var(--line)] text-[var(--faint)] hover:text-[var(--text)]'
                          }`}
                        >
                          <Lock className="w-[12px] h-[12px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (row.originalKey) {
                              setRemovedKeys((prev) =>
                                prev.includes(row.originalKey!) ? prev : [...prev, row.originalKey!]
                              )
                            }
                            setKvRows((prev) => prev.filter((r) => r.id !== row.id))
                          }}
                          aria-label="Remover entrada"
                          className="w-[28px] h-[32px] rounded-[7px] grid place-items-center text-[var(--faint)] hover:text-[var(--red-text)] hover:bg-[var(--red-soft)] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-[12.5px] h-[12.5px]" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Auth Type */}
              <div className="flex flex-col gap-[7px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">Autenticação</label>
                <div className="inline-flex self-start gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] border border-[var(--line)]">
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
                        onClick={() => {
                          setAuthType(opt.id)
                          if (opt.id === 'none') setClearAuthToken(true)
                          else setClearAuthToken(false)
                        }}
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

                {authType === 'token' && (
                  <div className="flex flex-col gap-[5px]">
                    <div className="relative">
                      <input
                        type={authTokenRevealed ? 'text' : 'password'}
                        value={newAuthToken}
                        onChange={(e) => {
                          setNewAuthToken(e.target.value)
                          setClearAuthToken(false)
                        }}
                        placeholder={
                          hasStoredAuthToken && !clearAuthToken
                            ? '•••••••• (token salvo no cofre — digite para substituir)'
                            : 'Digite o token de autenticação…'
                        }
                        aria-label="Novo token de autenticação"
                        className="w-full h-[34px] pl-[11px] pr-[34px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAuthTokenRevealed((prev) => !prev)}
                        aria-label={authTokenRevealed ? 'Ocultar token' : 'Mostrar token digitado'}
                        className="absolute right-[5px] top-1/2 -translate-y-1/2 w-[24px] h-[24px] rounded-[5px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {authTokenRevealed ? (
                          <EyeOff className="w-[13px] h-[13px]" />
                        ) : (
                          <Eye className="w-[13px] h-[13px]" />
                        )}
                      </button>
                    </div>
                    {plugin.type === 'http' && (
                      <p className="text-[11px] text-[var(--faint)]">
                        Enviado no cabeçalho <code className="font-mono">Authorization: Bearer</code>.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Test Connection Result */}
              {configTestResult && (
                <div
                  className={`px-[12px] py-[10px] rounded-[10px] border text-[12.5px] leading-[1.45] flex items-center gap-[8px] ${
                    configTestResult.ok
                      ? 'bg-[var(--green-soft)] border-[var(--green-line)] text-[var(--green-text)]'
                      : 'bg-[var(--red-soft)] border-[var(--red-line)] text-[var(--red-text)]'
                  }`}
                >
                  {configTestResult.ok ? (
                    <CheckCircle2 className="w-[14px] h-[14px] shrink-0" />
                  ) : (
                    <AlertTriangle className="w-[14px] h-[14px] shrink-0" />
                  )}
                  <span>
                    {configTestResult.ok
                      ? `Conectado · ${(configTestResult.tools || []).length} ${
                          (configTestResult.tools || []).length === 1 ? 'ferramenta' : 'ferramentas'
                        }`
                      : configTestResult.error || 'Falha ao testar conexão.'}
                  </span>
                </div>
              )}

              {/* Linux basic_text safeStorage warning */}
              {basicTextConfirmPending && (
                <div className="p-[12px] rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex flex-col gap-[8px]">
                  <div className="flex items-start gap-[8px] text-[12.5px] text-[var(--amber-text)] leading-[1.45]">
                    <ShieldAlert className="w-[16px] h-[16px] shrink-0 mt-[1px]" />
                    <div>
                      <div className="font-semibold">
                        Nenhum chaveiro do sistema detectado (basic_text)
                      </div>
                      <p className="text-[12px] text-[var(--muted)] mt-[2px]">
                        Os segredos atualizados serão salvos com proteção básica em disco. Deseja
                        confirmar e salvar?
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-[8px]">
                    <button
                      type="button"
                      onClick={() => setBasicTextConfirmPending(false)}
                      className="h-[28px] px-[10px] rounded-[7px] text-[12px] bg-[var(--hover)] text-[var(--muted)] cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isSavingConfig}
                      onClick={() => void handleSaveConfig(true)}
                      className="h-[28px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--amber-btn)] text-white cursor-pointer"
                    >
                      Confirmar e salvar
                    </button>
                  </div>
                </div>
              )}

              {configError && (
                <div className="px-[12px] py-[10px] rounded-[9px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]">
                  {configError}
                </div>
              )}

              {/* Action Bar: Delete (left) | Test + Save (right) */}
              <div className="flex items-center gap-[8px] pt-[12px] border-t border-[var(--line)] flex-wrap">
                {!confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-[6px] h-[30px] px-[11px] rounded-[8px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-[13px] h-[13px]" />
                    <span>Excluir plugin</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-[6px]">
                    <span className="text-[12px] text-[var(--red-text)]">Confirmar exclusão?</span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleDelete()}
                      className="h-[28px] px-[10px] rounded-[7px] bg-[var(--red)] text-white text-[12px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      {isDeleting ? 'Excluindo…' : 'Confirmar'}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="h-[28px] px-[9px] rounded-[7px] bg-[var(--hover)] text-[var(--muted)] text-[12px] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}

                <span className="flex-1" />

                <button
                  type="button"
                  disabled={isTestingConfig || isSavingConfig}
                  onClick={() => void handleTestConfig()}
                  className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {isTestingConfig ? (
                    <Loader2 className="w-[12.5px] h-[12.5px] animate-spin" />
                  ) : (
                    <Zap className="w-[12.5px] h-[12.5px] text-[var(--accent-text)]" />
                  )}
                  <span>{isTestingConfig ? 'Testando…' : 'Testar conexão'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSavingConfig || !name.trim()}
                  onClick={() => void handleSaveConfig(false)}
                  className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 disabled:opacity-45 cursor-pointer"
                >
                  {isSavingConfig && <Loader2 className="w-[12.5px] h-[12.5px] animate-spin" />}
                  <span>{isSavingConfig ? 'Salvando…' : 'Salvar alterações'}</span>
                </button>
              </div>
            </div>
          )}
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
