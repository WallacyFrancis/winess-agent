import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Download,
  Laptop,
  Link2,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Upload,
  X
} from 'lucide-react'
import {
  AgentProfile,
  DetectedCliMcpEntry,
  MachineIdentity,
  PluginRecord,
  PluginVaultStatus,
  Project
} from '../../types'
import { ToastVariant } from '../Toast'
import { PluginAddModal } from './PluginAddModal'
import { PluginCatalogCard } from './PluginCatalogCard'
import { PluginCatalogModal } from './PluginCatalogModal'
import { CatalogPreset, findCatalogMatch, PLUGIN_CATALOG } from '../../../../shared/pluginCatalog'
import { PluginDetail } from './PluginDetail'
import { PluginCard } from './PluginCard'
import { DetectedPluginCard } from './DetectedPluginCard'
import { PluginEmptyState } from './PluginEmptyState'
import { PluginExpiredBanner } from './PluginExpiredBanner'
import { PluginReconnectModal } from './PluginReconnectModal'
import { PluginMachineConfigModal } from './PluginMachineConfigModal'
import { PluginBridgeModal } from './PluginBridgeModal'
import {
  downloadJsonFile,
  getEffectivePluginStatus,
  isEditableTarget
} from './pluginUtils'

export interface PluginsViewProps {
  plugins?: PluginRecord[]
  onPluginsChange?: (plugins: PluginRecord[]) => void
  customAgents: AgentProfile[]
  projects: Project[]
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins: controlledPlugins,
  onPluginsChange,
  customAgents,
  projects,
  onToast
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const overflowMenuRef = useRef<HTMLDivElement>(null)
  const importFileInputRef = useRef<HTMLInputElement>(null)

  const [internalPlugins, setInternalPlugins] = useState<PluginRecord[]>(controlledPlugins || [])
  const isControlled = controlledPlugins !== undefined
  const plugins = isControlled ? controlledPlugins : internalPlugins

  const pluginsRef = useRef<PluginRecord[]>(plugins)
  pluginsRef.current = plugins

  const onPluginsChangeRef = useRef(onPluginsChange)
  onPluginsChangeRef.current = onPluginsChange

  const setPluginsState = useCallback(
    (updater: PluginRecord[] | ((prev: PluginRecord[]) => PluginRecord[])) => {
      const next = typeof updater === 'function' ? updater(pluginsRef.current) : updater
      pluginsRef.current = next
      setInternalPlugins(next)
      onPluginsChangeRef.current?.(next)
    },
    []
  )

  const [currentMachine, setCurrentMachine] = useState<MachineIdentity | null>(null)
  const [vaultStatus, setVaultStatus] = useState<PluginVaultStatus | null>(null)
  const [detectedEntries, setDetectedEntries] = useState<DetectedCliMcpEntry[]>([])
  const [isLoadingInitial, setIsLoadingInitial] = useState(true)
  const [isScanningDetected, setIsScanningDetected] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null)
  const [overflowOpen, setOverflowOpen] = useState(false)

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addModalInitialTab, setAddModalInitialTab] = useState<'local' | 'remote' | 'json'>('local')
  const [reconnectPlugin, setReconnectPlugin] = useState<PluginRecord | null>(null)
  const [machineConfigPlugin, setMachineConfigPlugin] = useState<PluginRecord | null>(null)
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false)
  const [catalogPreset, setCatalogPreset] = useState<CatalogPreset | null>(null)

  // Machine name edit modal
  const [machineModalOpen, setMachineModalOpen] = useState(false)
  const [machineNameDraft, setMachineNameDraft] = useState('')
  const [savingMachineName, setSavingMachineName] = useState(false)

  // Import plugins.json config modal
  const [importConfigOpen, setImportConfigOpen] = useState(false)
  const [importConfigJson, setImportConfigJson] = useState('')
  const [isImportingConfig, setIsImportingConfig] = useState(false)
  const [importConfigError, setImportConfigError] = useState<string | null>(null)

  const selectedPlugin = useMemo(
    () => plugins.find((p) => p.id === selectedPluginId) || null,
    [plugins, selectedPluginId]
  )

  const loadDetected = useCallback(async (): Promise<void> => {
    if (!window.winessAPI?.plugins) return
    setIsScanningDetected(true)
    try {
      const list = await window.winessAPI.plugins.detectCliMcps()
      setDetectedEntries(list)
    } catch (err) {
      console.warn('[Winess] Failed to detect CLI MCPs:', err)
    } finally {
      setIsScanningDetected(false)
    }
  }, [])

  // Load initial data once on mount (with cancellation guard)
  useEffect(() => {
    if (!window.winessAPI?.plugins) {
      setIsLoadingInitial(false)
      return
    }
    let cancelled = false
    setIsLoadingInitial(true)

    Promise.all([
      window.winessAPI.plugins.list(),
      window.winessAPI.plugins.getMachine().catch(() => null),
      window.winessAPI.plugins.getVaultStatus().catch(() => null),
      window.winessAPI.plugins.detectCliMcps().catch(() => [] as DetectedCliMcpEntry[])
    ])
      .then(([loadedPlugins, machine, vault, detected]) => {
        if (cancelled) return
        setPluginsState(loadedPlugins)
        setCurrentMachine(machine)
        setVaultStatus(vault)
        setDetectedEntries(detected)
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('[Winess] Failed to initialize PluginsView:', err)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingInitial(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [setPluginsState])

  // Subscribe to plugins-changed events only when running uncontrolled (App.tsx already subscribes when controlled)
  useEffect(() => {
    if (isControlled || !window.winessAPI?.plugins?.onChanged) return
    const unsub = window.winessAPI.plugins.onChanged((updated) => {
      setPluginsState(updated)
    })
    return () => unsub()
  }, [isControlled, setPluginsState])

  // Close overflow menu on outside click
  useEffect(() => {
    if (!overflowOpen) return
    const handleMouseDown = (e: MouseEvent): void => {
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(e.target as Node)) {
        setOverflowOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [overflowOpen])

  // Press '/' to focus search when not typing in an input/textarea and no modal is open
  useEffect(() => {
    const anyModalOpen =
      addModalOpen ||
      Boolean(reconnectPlugin) ||
      Boolean(machineConfigPlugin) ||
      bridgeModalOpen ||
      machineModalOpen ||
      importConfigOpen ||
      Boolean(catalogPreset)

    if (selectedPlugin || anyModalOpen) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (isEditableTarget(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    selectedPlugin,
    addModalOpen,
    reconnectPlugin,
    machineConfigPlugin,
    bridgeModalOpen,
    machineModalOpen,
    importConfigOpen,
    catalogPreset
  ])

  const expiredPlugins = useMemo(
    () =>
      plugins.filter(
        (p) => getEffectivePluginStatus(p, currentMachine) === 'expired'
      ),
    [plugins, currentMachine]
  )

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredPlugins = useMemo(() => {
    if (!normalizedQuery) return plugins
    return plugins.filter((p) => {
      const toolMatch = p.tools.some((t) => t.name.toLowerCase().includes(normalizedQuery))
      return (
        p.name.toLowerCase().includes(normalizedQuery) ||
        (p.command && p.command.toLowerCase().includes(normalizedQuery)) ||
        (p.url && p.url.toLowerCase().includes(normalizedQuery)) ||
        (p.machineName && p.machineName.toLowerCase().includes(normalizedQuery)) ||
        toolMatch
      )
    })
  }, [plugins, normalizedQuery])

  const filteredDetected = useMemo(() => {
    if (!normalizedQuery) return detectedEntries
    return detectedEntries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(normalizedQuery) ||
        entry.sourceLabel.toLowerCase().includes(normalizedQuery) ||
        (entry.command && entry.command.toLowerCase().includes(normalizedQuery)) ||
        (entry.url && entry.url.toLowerCase().includes(normalizedQuery)) ||
        (entry.projectName && entry.projectName.toLowerCase().includes(normalizedQuery))
    )
  }, [detectedEntries, normalizedQuery])

  const filteredCatalog = useMemo(() => {
    if (!normalizedQuery) return PLUGIN_CATALOG
    return PLUGIN_CATALOG.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery) ||
        item.description.toLowerCase().includes(normalizedQuery)
    )
  }, [normalizedQuery])

  const catalogMatches = useMemo(
    () => new Map(PLUGIN_CATALOG.map((preset) => [preset.id, findCatalogMatch(preset, plugins)])),
    [plugins]
  )

  const openAddModal = (tab: 'local' | 'remote' | 'json' = 'local'): void => {
    setAddModalInitialTab(tab)
    setAddModalOpen(true)
  }

  const upsertPlugin = useCallback(
    (updated: PluginRecord) => {
      setPluginsState((prev) => {
        const exists = prev.some((p) => p.id === updated.id)
        return exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev]
      })
    },
    [setPluginsState]
  )

  const handleSavedPlugins = useCallback(
    (created: PluginRecord[]) => {
      if (!created || created.length === 0) return
      setPluginsState((prev) => {
        const createdIds = new Set(created.map((p) => p.id))
        return [...created, ...prev.filter((p) => !createdIds.has(p.id))]
      })
      void loadDetected()
    },
    [setPluginsState, loadDetected]
  )

  const handleDeletedPlugin = useCallback(
    (pluginId: string) => {
      setPluginsState((prev) => prev.filter((p) => p.id !== pluginId))
      if (selectedPluginId === pluginId) {
        setSelectedPluginId(null)
      }
      void loadDetected()
    },
    [setPluginsState, selectedPluginId, loadDetected]
  )

  const handleImportDetected = async (
    entry: DetectedCliMcpEntry,
    options: { removeFromCli: boolean; allowBasicText: boolean }
  ): Promise<boolean> => {
    const res = await window.winessAPI.plugins.importDetectedMcp({
      source: entry.source,
      name: entry.name,
      configPath: entry.configPath,
      projectId: entry.projectId,
      removeFromCli: options.removeFromCli,
      allowBasicText: options.allowBasicText || undefined
    })

    if (!res.ok || !res.plugin) {
      throw new Error(res.error || 'Falha ao importar servidor MCP.')
    }

    upsertPlugin(res.plugin)

    const removedNote = res.removedFromCli ? ' e removido do CLI (.bak criado)' : ''
    onToast?.(`"${res.plugin.name}" importado${removedNote}`, 'info')
    await loadDetected()
    return true
  }

  const handleExportConfig = async (): Promise<void> => {
    setOverflowOpen(false)
    try {
      const bundle = await window.winessAPI.plugins.exportConfig()
      downloadJsonFile('winess-plugins-config.json', bundle)
      onToast?.(
        `Configuração exportada sem segredos (${bundle.plugins.length} ${
          bundle.plugins.length === 1 ? 'plugin' : 'plugins'
        })`,
        'info'
      )
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Falha ao exportar configuração.',
        'error'
      )
    }
  }

  const handleOpenMachineNameModal = (): void => {
    setOverflowOpen(false)
    setMachineNameDraft(currentMachine?.name || '')
    setMachineModalOpen(true)
  }

  const handleSaveMachineName = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = machineNameDraft.trim()
    if (!trimmed || savingMachineName) return
    setSavingMachineName(true)
    try {
      const updated = await window.winessAPI.plugins.updateMachineName(trimmed)
      setCurrentMachine(updated)
      setMachineModalOpen(false)
      onToast?.(`Nome da máquina atualizado para "${updated.name}"`, 'info')
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Falha ao atualizar nome da máquina.',
        'error'
      )
    } finally {
      setSavingMachineName(false)
    }
  }

  const handleImportConfigFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      setImportConfigJson(text)
      setImportConfigError(null)
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleSubmitImportConfig = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const raw = importConfigJson.trim()
    if (!raw || isImportingConfig) return
    setIsImportingConfig(true)
    setImportConfigError(null)
    try {
      const res = await window.winessAPI.plugins.importConfig({ json: raw, mode: 'merge' })
      if (!res.ok) {
        setImportConfigError(res.error || 'Falha ao importar configuração.')
        return
      }
      if (res.plugins) {
        setPluginsState(res.plugins)
      } else {
        const refreshed = await window.winessAPI.plugins.list()
        setPluginsState(refreshed)
      }
      setImportConfigOpen(false)
      setImportConfigJson('')
      const needsSecretsNote =
        res.pluginsNeedingSecrets.length > 0
          ? ` (${res.pluginsNeedingSecrets.length} aguardando segredos locais)`
          : ''
      onToast?.(
        `${res.importedCount} ${
          res.importedCount === 1 ? 'plugin importado' : 'plugins importados'
        }${needsSecretsNote}`,
        'info'
      )
    } catch (err) {
      setImportConfigError(
        err instanceof Error ? err.message : 'JSON inválido ou erro ao importar.'
      )
    } finally {
      setIsImportingConfig(false)
    }
  }

  // Detail View
  if (selectedPlugin) {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        <PluginDetail
          plugin={selectedPlugin}
          currentMachine={currentMachine}
          customAgents={customAgents}
          projects={projects}
          onBack={() => setSelectedPluginId(null)}
          onUpdated={upsertPlugin}
          onDeleted={handleDeletedPlugin}
          onReconnect={(p) => setReconnectPlugin(p)}
          onToast={onToast}
        />

        <PluginReconnectModal
          plugin={reconnectPlugin}
          vaultStatus={vaultStatus}
          onClose={() => setReconnectPlugin(null)}
          onReconnected={upsertPlugin}
          onToast={onToast}
        />
      </main>
    )
  }

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)] select-none">
      {/* Header */}
      <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Plugins
          </h1>
          <div className="text-[12px] text-[var(--muted)] mt-[1px] flex items-center gap-[6px]">
            <span>
              {plugins.length === 0
                ? 'Nenhum plugin conectado'
                : `${plugins.length} ${plugins.length === 1 ? 'plugin' : 'plugins'}`}
            </span>
            {currentMachine?.name && (
              <>
                <span className="text-[var(--faint)]">·</span>
                <span className="text-[var(--faint)] truncate max-w-[200px]">
                  {currentMachine.name}
                </span>
              </>
            )}
          </div>
        </div>

        <span className="flex-1" />

        {/* Search Field */}
        <div className="flex items-center gap-[7px] w-[210px] h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[var(--faint)] text-[12.5px] focus-within:border-[var(--accent)]">
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchQuery('')
                e.currentTarget.blur()
              }
            }}
            placeholder="Buscar plugins"
            aria-label="Buscar plugins"
            className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
          />
          <span className="ml-auto font-mono text-[10.5px] text-[var(--faint)]">/</span>
        </div>

        {/* + Adicionar */}
        <button
          type="button"
          onClick={() => openAddModal('local')}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <Plus className="w-[13px] h-[13px]" />
          <span>Adicionar</span>
        </button>

        {/* Overflow menu ("...") */}
        <div ref={overflowMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setOverflowOpen((prev) => !prev)}
            aria-label="Mais opções de plugins"
            aria-haspopup="menu"
            aria-expanded={overflowOpen}
            className="w-[30px] h-[30px] rounded-[8px] grid place-items-center bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <MoreHorizontal className="w-[15px] h-[15px]" />
          </button>

          {overflowOpen && (
            <div
              role="menu"
              className="absolute right-0 top-[36px] z-40 w-[265px] rounded-[10px] bg-[var(--panel)] border border-[var(--line)] shadow-xl p-[5px] flex flex-col gap-[2px]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleExportConfig()}
                className="w-full flex items-center gap-[9px] px-[10px] py-[7px] rounded-[7px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] text-left transition-colors cursor-pointer"
              >
                <Download className="w-[13.5px] h-[13.5px] text-[var(--muted)] shrink-0" />
                <span>Exportar configuração (sem segredos)</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOverflowOpen(false)
                  setImportConfigJson('')
                  setImportConfigError(null)
                  setImportConfigOpen(true)
                }}
                className="w-full flex items-center gap-[9px] px-[10px] py-[7px] rounded-[7px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] text-left transition-colors cursor-pointer"
              >
                <Upload className="w-[13.5px] h-[13.5px] text-[var(--muted)] shrink-0" />
                <span>Importar configuração</span>
              </button>

              <div className="h-[1px] bg-[var(--line)] my-[3px]" />

              <button
                type="button"
                role="menuitem"
                onClick={handleOpenMachineNameModal}
                className="w-full flex items-center gap-[9px] px-[10px] py-[7px] rounded-[7px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] text-left transition-colors cursor-pointer"
              >
                <Laptop className="w-[13.5px] h-[13.5px] text-[var(--muted)] shrink-0" />
                <span className="truncate">Nome desta máquina</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOverflowOpen(false)
                  setBridgeModalOpen(true)
                }}
                className="w-full flex items-center gap-[9px] px-[10px] py-[7px] rounded-[7px] text-[12.5px] text-[var(--text)] hover:bg-[var(--hover)] text-left transition-colors cursor-pointer"
              >
                <Link2 className="w-[13.5px] h-[13.5px] text-[var(--muted)] shrink-0" />
                <span>Integração com CLIs (ponte winess)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Expired Banner */}
      <PluginExpiredBanner
        expiredPlugins={expiredPlugins}
        onReconnect={(plugin) => setReconnectPlugin(plugin)}
      />

      {/* Scrollable Sections */}
      <div className="flex-1 overflow-y-auto px-[28px] py-[20px] flex flex-col gap-[28px]">
        {/* Section 1: Conectados */}
        <section className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between gap-[10px]">
            <div className="flex items-center gap-[8px]">
              <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
                Conectados
              </h2>
              <span className="text-[11px] font-mono px-[6px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] border border-[var(--line)]">
                {filteredPlugins.length}
              </span>
            </div>
          </div>

          {isLoadingInitial && plugins.length === 0 ? (
            <div className="py-[32px] flex items-center justify-center gap-[8px] text-[12.5px] text-[var(--muted)]">
              <Loader2 className="w-[14px] h-[14px] animate-spin" />
              <span>Carregando plugins...</span>
            </div>
          ) : plugins.length === 0 && !normalizedQuery ? (
            <PluginEmptyState
              onAddPlugin={() => openAddModal('local')}
              onImportJson={() => openAddModal('json')}
              compact={detectedEntries.length > 0}
            />
          ) : filteredPlugins.length === 0 ? (
            <div className="py-[28px] px-[20px] rounded-[12px] border border-[var(--line)] bg-[var(--raise)]/40 text-center flex flex-col items-center gap-[8px]">
              <p className="text-[12.5px] text-[var(--muted)]">
                Nenhum plugin conectado corresponde a "{searchQuery.trim()}".
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="h-[27px] px-[10px] rounded-[7px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[12px] text-[var(--text)] border border-[var(--line)] cursor-pointer"
              >
                Limpar busca
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-[14px]">
              {filteredPlugins.map((plugin) => (
                <PluginCard
                  key={plugin.id}
                  plugin={plugin}
                  currentMachine={currentMachine}
                  customAgents={customAgents}
                  projects={projects}
                  onOpenDetail={(p) => setSelectedPluginId(p.id)}
                  onReconnect={(p) => setReconnectPlugin(p)}
                  onConfigureLocal={(p) => setMachineConfigPlugin(p)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Section 2: Detectados nos CLIs */}
        <section className="flex flex-col gap-[12px]">
          <div className="flex items-center justify-between gap-[10px]">
            <div className="flex items-center gap-[8px]">
              <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
                Detectados nos CLIs
              </h2>
              <span className="text-[11px] font-mono px-[6px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] border border-[var(--line)]">
                {filteredDetected.length}
              </span>
            </div>

            <button
              type="button"
              disabled={isScanningDetected}
              onClick={() => void loadDetected()}
              className="inline-flex items-center gap-[5px] h-[25px] px-[9px] rounded-[6px] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-[11.5px] h-[11.5px] ${isScanningDetected ? 'animate-spin' : ''}`} />
              <span>Reescanear</span>
            </button>
          </div>

          {filteredDetected.length === 0 ? (
            <div className="px-[14px] py-[12px] rounded-[10px] border border-[var(--line)] bg-[var(--raise)]/35 text-[12px] text-[var(--faint)]">
              {normalizedQuery
                ? 'Nenhum MCP detectado corresponde à busca.'
                : 'Nenhum servidor MCP externo detectado em agy, Codex ou Cursor.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-[12px]">
              {filteredDetected.map((entry) => (
                <DetectedPluginCard
                  key={entry.id}
                  entry={entry}
                  vaultStatus={vaultStatus}
                  onImport={handleImportDetected}
                />
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Catálogo */}
        <section className="flex flex-col gap-[12px] pb-[16px]">
          <div>
            <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[var(--muted)]">
              Catálogo
            </h2>
            <p className="text-[12px] text-[var(--faint)] mt-[2px]">
              Servidores MCP conhecidos, prontos para configurar.
            </p>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="px-[14px] py-[12px] rounded-[10px] border border-[var(--line)] bg-[var(--raise)]/35 text-[12px] text-[var(--faint)]">
              Nenhum item do catálogo corresponde à busca.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[12px]">
              {filteredCatalog.map((preset) => {
                const match = catalogMatches.get(preset.id)
                return (
                  <PluginCatalogCard
                    key={preset.id}
                    preset={preset}
                    added={Boolean(match)}
                    onSelect={() =>
                      match ? setSelectedPluginId(match.id) : setCatalogPreset(preset)
                    }
                  />
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Add Plugin Modal (@ui-forms) */}
      <PluginAddModal
        isOpen={addModalOpen}
        initialTab={addModalInitialTab}
        currentMachine={currentMachine}
        customAgents={customAgents}
        projects={projects}
        onClose={() => setAddModalOpen(false)}
        onSaved={handleSavedPlugins}
        onToast={onToast}
      />

      {catalogPreset && (
        <PluginCatalogModal
          key={catalogPreset.id}
          preset={catalogPreset}
          currentMachine={currentMachine}
          onClose={() => setCatalogPreset(null)}
          onSaved={handleSavedPlugins}
          onToast={onToast}
        />
      )}

      {/* Reconnect Modal */}
      <PluginReconnectModal
        plugin={reconnectPlugin}
        vaultStatus={vaultStatus}
        onClose={() => setReconnectPlugin(null)}
        onReconnected={upsertPlugin}
        onToast={onToast}
      />

      {/* Local Machine Reconfig Modal */}
      <PluginMachineConfigModal
        plugin={machineConfigPlugin}
        currentMachine={currentMachine}
        vaultStatus={vaultStatus}
        onClose={() => setMachineConfigPlugin(null)}
        onConfigured={upsertPlugin}
        onToast={onToast}
      />

      {/* CLI Bridge Modal */}
      <PluginBridgeModal
        isOpen={bridgeModalOpen}
        onClose={() => setBridgeModalOpen(false)}
        onToast={onToast}
      />

      {/* Machine Name Modal */}
      {machineModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="machine-name-modal-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-[20px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingMachineName) {
              setMachineModalOpen(false)
            }
          }}
        >
          <form
            onSubmit={(e) => void handleSaveMachineName(e)}
            className="w-full max-w-[400px] rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-center justify-between px-[18px] py-[14px] border-b border-[var(--line)]">
              <h2
                id="machine-name-modal-title"
                className="text-[14px] font-semibold text-[var(--text)]"
              >
                Nome desta máquina
              </h2>
              <button
                type="button"
                disabled={savingMachineName}
                onClick={() => setMachineModalOpen(false)}
                aria-label="Fechar"
                className="w-[26px] h-[26px] rounded-[6px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <X className="w-[14px] h-[14px]" />
              </button>
            </div>

            <div className="p-[18px] flex flex-col gap-[10px]">
              <p className="text-[12px] text-[var(--muted)] leading-[1.45]">
                Usado para identificar plugins locais exclusivos deste computador ao sincronizar
                configurações.
              </p>
              <input
                type="text"
                value={machineNameDraft}
                onChange={(e) => setMachineNameDraft(e.target.value)}
                placeholder="ex: meu-pc · trabalho"
                autoFocus
                disabled={savingMachineName}
                className="h-[34px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[13px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="px-[18px] py-[12px] border-t border-[var(--line)] flex items-center justify-end gap-[8px] bg-[var(--raise)]/40">
              <button
                type="button"
                disabled={savingMachineName}
                onClick={() => setMachineModalOpen(false)}
                className="h-[29px] px-[11px] rounded-[7px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingMachineName || !machineNameDraft.trim()}
                className="inline-flex items-center gap-[5px] h-[29px] px-[12px] rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
              >
                {savingMachineName && <Loader2 className="w-[12px] h-[12px] animate-spin" />}
                <span>Salvar</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Config JSON Modal */}
      {importConfigOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-config-modal-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-[20px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !isImportingConfig) {
              setImportConfigOpen(false)
            }
          }}
        >
          <form
            onSubmit={(e) => void handleSubmitImportConfig(e)}
            className="w-full max-w-[500px] rounded-[14px] bg-[var(--panel)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-center justify-between px-[18px] py-[14px] border-b border-[var(--line)]">
              <h2
                id="import-config-modal-title"
                className="text-[14px] font-semibold text-[var(--text)]"
              >
                Importar configuração de plugins
              </h2>
              <button
                type="button"
                disabled={isImportingConfig}
                onClick={() => setImportConfigOpen(false)}
                aria-label="Fechar"
                className="w-[26px] h-[26px] rounded-[6px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <X className="w-[14px] h-[14px]" />
              </button>
            </div>

            <div className="p-[18px] flex flex-col gap-[12px]">
              <p className="text-[12px] text-[var(--muted)] leading-[1.45]">
                Selecione ou cole um arquivo exportado do Winess (sem segredos). Plugins que
                precisam de tokens locais ficarão prontos para reconfiguração nesta máquina.
              </p>

              <div className="flex items-center gap-[8px]">
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportConfigFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importFileInputRef.current?.click()}
                  className="inline-flex items-center gap-[6px] h-[29px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] cursor-pointer"
                >
                  <Upload className="w-[12.5px] h-[12.5px] text-[var(--muted)]" />
                  <span>Escolher arquivo JSON</span>
                </button>
              </div>

              <textarea
                value={importConfigJson}
                onChange={(e) => {
                  setImportConfigJson(e.target.value)
                  setImportConfigError(null)
                }}
                placeholder='{"version": 1, "plugins": [...]}'
                rows={7}
                disabled={isImportingConfig}
                className="w-full p-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[11.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)] resize-y"
              />

              {importConfigError && (
                <div className="text-[12px] text-[var(--red-text)]">{importConfigError}</div>
              )}
            </div>

            <div className="px-[18px] py-[12px] border-t border-[var(--line)] flex items-center justify-end gap-[8px] bg-[var(--raise)]/40">
              <button
                type="button"
                disabled={isImportingConfig}
                onClick={() => setImportConfigOpen(false)}
                className="h-[29px] px-[11px] rounded-[7px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isImportingConfig || !importConfigJson.trim()}
                className="inline-flex items-center gap-[5px] h-[29px] px-[12px] rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
              >
                {isImportingConfig && <Loader2 className="w-[12px] h-[12px] animate-spin" />}
                <span>Importar</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}
