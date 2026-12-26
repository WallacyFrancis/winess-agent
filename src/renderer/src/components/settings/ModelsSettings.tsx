import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Cpu } from 'lucide-react'
import { ActiveAgentId } from '../../../../shared/agents'
import type {
  AgentId,
  AgentInfo,
  CliModelsCacheMap,
  ModelsSettings as ModelsSettingsType,
  ModelsSettingsUpdatePatch,
  VaultSecretMeta
} from '../../types'
import { InlineSelect } from '../shared/InlineSelect'
import { AutoQueue } from './AutoQueue'
import { AvailableModels } from './AvailableModels'
import { ProviderRow } from './ProviderRow'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import {
  buildAvailableModelsList,
  buildDefaultModelSelectOptions,
  buildProviderRows,
  DEFAULT_AGENT_PRIORITY,
  hasAnyAvailableProvider,
  PROVIDER_CLI_META,
  selectDefaultModelPatch,
  toggleAgentEnabledPatch,
  toggleModelVisibilityPatch
} from './modelsSettingsUtils'

export interface ModelsSettingsProps {
  agents: AgentInfo[]
  settings: ModelsSettingsType
  modelsCache: CliModelsCacheMap
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: ModelsSettingsUpdatePatch) => void | Promise<void>
  onRescanAgents: () => Promise<void>
  onRefreshModels: (agentId?: AgentId) => Promise<void> | void
  onReconfigureClis: () => void
}

export const ModelsSettings: React.FC<ModelsSettingsProps> = ({
  agents,
  settings,
  modelsCache,
  saveState,
  lastSavedAt,
  onUpdate,
  onRescanAgents,
  onRefreshModels,
  onReconfigureClis
}) => {
  const [testingAgentIds, setTestingAgentIds] = useState<Set<ActiveAgentId>>(() => new Set())
  const [refreshingAgentIds, setRefreshingAgentIds] = useState<Set<ActiveAgentId>>(
    () => new Set()
  )
  const [isRefreshingAll, setIsRefreshingAll] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [vaultSecrets, setVaultSecrets] = useState<VaultSecretMeta[]>([])

  useEffect(() => {
    let active = true
    window.winessAPI?.vault
      ?.list()
      .then((list) => {
        if (active) setVaultSecrets(list)
      })
      .catch(() => {})
    const unsub = window.winessAPI?.vault?.onChanged((list) => {
      if (active) setVaultSecrets(list)
    })
    return () => {
      active = false
      unsub?.()
    }
  }, [])

  const hasAnyAvailable = useMemo(() => hasAnyAvailableProvider(agents), [agents])

  const providerRows = useMemo(
    () => buildProviderRows(agents, modelsCache, settings.enabledAgents),
    [agents, modelsCache, settings.enabledAgents]
  )

  const activeProviders = useMemo(
    () => providerRows.filter((provider) => provider.available && provider.enabled),
    [providerRows]
  )

  const availableModelsItems = useMemo(
    () => buildAvailableModelsList(agents, modelsCache, settings),
    [agents, modelsCache, settings]
  )

  const handleTestProvider = useCallback(
    async (agentId: ActiveAgentId): Promise<void> => {
      setTestingAgentIds((prev) => {
        const next = new Set(prev)
        next.add(agentId)
        return next
      })
      try {
        await onRescanAgents()
      } finally {
        setTestingAgentIds((prev) => {
          const next = new Set(prev)
          next.delete(agentId)
          return next
        })
      }
    },
    [onRescanAgents]
  )

  const handleRefreshProviderModels = useCallback(
    async (agentId: ActiveAgentId): Promise<void> => {
      setRefreshingAgentIds((prev) => {
        const next = new Set(prev)
        next.add(agentId)
        return next
      })
      try {
        await Promise.resolve(onRefreshModels(agentId))
      } finally {
        setRefreshingAgentIds((prev) => {
          const next = new Set(prev)
          next.delete(agentId)
          return next
        })
      }
    },
    [onRefreshModels]
  )

  const handleRefreshAllModels = useCallback(async (): Promise<void> => {
    if (isRefreshingAll) return
    setIsRefreshingAll(true)
    try {
      await Promise.resolve(onRefreshModels())
    } finally {
      setIsRefreshingAll(false)
    }
  }, [isRefreshingAll, onRefreshModels])

  return (
    <>
      <SettingsHeader
        title="Modelos e provedores"
        description="Quais CLIs os agentes usam, em que ordem e com qual modelo"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Card 1 — Provedores */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)] flex items-center justify-between gap-3">
          <h2 className="text-[13px] font-semibold text-[var(--text)] leading-snug">
            Provedores
          </h2>
          {hasAnyAvailable && (
            <button
              type="button"
              onClick={onReconfigureClis}
              className="h-[26px] px-[10px] rounded-[8px] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              Reconfigurar CLIs
            </button>
          )}
        </div>

        {!hasAnyAvailable ? (
          <div className="px-6 py-8 flex flex-col items-center text-center gap-3">
            <div className="w-10 h-10 rounded-[10px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)]">
              <Cpu className="w-5 h-5" strokeWidth={1.6} />
            </div>
            <div className="flex flex-col items-center gap-1">
              <div className="text-[13.5px] font-medium text-[var(--text)]">
                Nenhum CLI encontrado
              </div>
              <p className="text-[12px] text-[var(--muted)] max-w-[380px] leading-relaxed">
                Instale o Codex, Cursor Agent, Antigravity, Gemini ou Claude Code e clique em
                Reconfigurar CLIs.
              </p>
            </div>
            <button
              type="button"
              onClick={onReconfigureClis}
              className="h-[32px] px-[14px] rounded-[8px] bg-[var(--accent)] hover:opacity-90 text-white text-[12.5px] font-medium transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              Reconfigurar CLIs
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {providerRows.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                isTesting={testingAgentIds.has(provider.id)}
                isRefreshingModels={refreshingAgentIds.has(provider.id)}
                secretRef={settings.providerSecretRefs?.[provider.id] || ''}
                vaultSecrets={vaultSecrets}
                onToggleEnabled={(agentId, enabled) =>
                  void onUpdate(toggleAgentEnabledPatch(settings.enabledAgents, agentId, enabled))
                }
                onTest={handleTestProvider}
                onRefreshModels={handleRefreshProviderModels}
                onChangeSecretRef={(agentId, ref) =>
                  void onUpdate({ providerSecretRefs: { [agentId]: ref } })
                }
              />
            ))}
          </div>
        )}
      </section>

      {/* Card 2 — Modelos padrão */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)] text-[13px] font-semibold text-[var(--text)] leading-snug">
          Modelos padrão
        </div>

        {!hasAnyAvailable ? (
          <div className="divide-y divide-[var(--line)]">
            {DEFAULT_AGENT_PRIORITY.map((agentId) => {
              const meta = PROVIDER_CLI_META[agentId]
              return (
                <SettingRow
                  key={agentId}
                  title={meta.defaultName}
                  description={`Modelo usado quando o ${meta.defaultName} roda.`}
                  disabled
                >
                  <InlineSelect
                    variant="field"
                    align="right"
                    disabled
                    value=""
                    options={[]}
                    placeholder="Nenhum modelo disponível"
                    ariaLabel={`Modelo padrão para ${meta.defaultName}`}
                    onChange={() => {}}
                  />
                </SettingRow>
              )
            })}
          </div>
        ) : activeProviders.length === 0 ? (
          <div className="px-[14px] py-4 text-[12px] text-[var(--muted)]">
            Ative ao menos um CLI em Provedores para definir seu modelo padrão.
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {activeProviders.map((provider) => {
              const selectConfig = buildDefaultModelSelectOptions(
                provider.id,
                modelsCache,
                settings.selectedModels[provider.id]
              )
              return (
                <SettingRow
                  key={provider.id}
                  title={provider.name}
                  description={`Modelo usado quando o ${provider.name} roda.`}
                >
                  <InlineSelect
                    variant="field"
                    align="right"
                    className="max-w-[260px]"
                    ariaLabel={`Modelo padrão para ${provider.name}`}
                    placeholder="Nenhum modelo disponível"
                    disabled={selectConfig.disabled}
                    value={selectConfig.value}
                    options={selectConfig.options}
                    renderValue={(selected) => {
                      if (!selected) {
                        return (
                          <span className="text-[var(--faint)] truncate">
                            Nenhum modelo disponível
                          </span>
                        )
                      }
                      if (!selected.value || selected.label === selected.value) {
                        return <span className="truncate">{selected.label}</span>
                      }
                      return (
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{selected.label}</span>
                          <span className="font-mono text-[11px] text-[var(--muted)] truncate">
                            {selected.value}
                          </span>
                        </span>
                      )
                    }}
                    onChange={(val) =>
                      void onUpdate(selectDefaultModelPatch(settings, provider.id, val))
                    }
                  />
                </SettingRow>
              )
            })}
          </div>
        )}
      </section>

      {/* Card 3 — Fila AUTO */}
      {hasAnyAvailable && (
        <AutoQueue
          providers={providerRows}
          agentPriority={settings.agentPriority}
          testingAgentIds={testingAgentIds}
          onReorder={(nextPriority) => void onUpdate({ agentPriority: nextPriority })}
        />
      )}

      {/* Card 4 — Modelos disponíveis */}
      {hasAnyAvailable && (
        <AvailableModels
          items={availableModelsItems}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          isRefreshingAll={isRefreshingAll}
          onRefreshAllModels={handleRefreshAllModels}
          onToggleVisibility={(agentId, modelId, visible) =>
            void onUpdate(
              toggleModelVisibilityPatch(settings.hiddenModels, agentId, modelId, visible)
            )
          }
        />
      )}
    </>
  )
}
