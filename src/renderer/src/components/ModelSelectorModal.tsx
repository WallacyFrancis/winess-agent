import React, { useEffect, useState } from 'react'
import { Check, Cpu, Layers, RefreshCw, X } from 'lucide-react'
import { AgentId, AgentInfo, CliModelsCacheMap } from '../types'
import { getVisibleModelsForProvider } from '../constants/models'

interface ModelSelectorModalProps {
  isOpen: boolean
  enabledAgents: AgentInfo[]
  currentAgentId: AgentId
  selectedModels?: Partial<Record<AgentId, string>>
  hiddenModels?: Partial<Record<AgentId, string[]>>
  modelsCache?: CliModelsCacheMap
  onRefreshModels?: (agentId?: AgentId) => Promise<void> | void
  onClose: () => void
  onConfirm: (agentId: AgentId, modelId: string) => void
}

export const ModelSelectorModal: React.FC<ModelSelectorModalProps> = ({
  isOpen,
  enabledAgents,
  currentAgentId,
  selectedModels,
  hiddenModels,
  modelsCache,
  onRefreshModels,
  onClose,
  onConfirm
}) => {
  const [draftAgentId, setDraftAgentId] = useState<AgentId>(currentAgentId)
  const [draftModelId, setDraftModelId] = useState<string>(
    selectedModels?.[currentAgentId] || 'default'
  )
  const [localCache, setLocalCache] = useState<CliModelsCacheMap>(modelsCache || {})
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [customModelId, setCustomModelId] = useState('')
  const [showCustomInput, setShowCustomInput] = useState(false)

  useEffect(() => {
    if (modelsCache) {
      setLocalCache(modelsCache)
    }
  }, [modelsCache])

  const effectiveCache = modelsCache && Object.keys(modelsCache).length > 0 ? modelsCache : localCache

  useEffect(() => {
    if (!isOpen) return
    if (!modelsCache || Object.keys(modelsCache).length === 0) {
      window.winessAPI
        .modelsList()
        .then((res) => {
          setLocalCache(res)
        })
        .catch(() => {
          // ignore
        })
    }
  }, [isOpen, modelsCache])

  useEffect(() => {
    if (!isOpen) return
    const validAgent =
      enabledAgents.find((a) => a.id === currentAgentId)?.id ||
      enabledAgents[0]?.id ||
      currentAgentId
    setDraftAgentId(validAgent)
    const savedModel = selectedModels?.[validAgent] || 'default'
    const models = getVisibleModelsForProvider(effectiveCache, validAgent, {
      hiddenModelIds: hiddenModels?.[validAgent],
      selectedModelId: savedModel
    })
    setDraftModelId(savedModel)
    if (savedModel !== 'default' && !models.some((m) => m.id === savedModel)) {
      setCustomModelId(savedModel)
      setShowCustomInput(true)
    } else {
      setCustomModelId('')
      setShowCustomInput(false)
    }
  }, [isOpen, currentAgentId, enabledAgents, selectedModels, hiddenModels, effectiveCache])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const activeProvider = enabledAgents.find((a) => a.id === draftAgentId)
  const protectedSavedModel = selectedModels?.[draftAgentId]
  const protectedDraftModel =
    !showCustomInput && draftModelId && draftModelId !== 'default' ? draftModelId : undefined
  const effectiveHiddenForDraft = (hiddenModels?.[draftAgentId] || []).filter(
    (id) => id !== protectedSavedModel && id !== protectedDraftModel
  )
  const providerModels = getVisibleModelsForProvider(effectiveCache, draftAgentId, {
    hiddenModelIds: effectiveHiddenForDraft,
    selectedModelId: protectedDraftModel || protectedSavedModel
  })
  const discoveredCount = Math.max(0, providerModels.length - 1)

  const handleProviderChange = (nextAgentId: AgentId): void => {
    setDraftAgentId(nextAgentId)
    const savedModel = selectedModels?.[nextAgentId] || 'default'
    const models = getVisibleModelsForProvider(effectiveCache, nextAgentId, {
      hiddenModelIds: hiddenModels?.[nextAgentId],
      selectedModelId: savedModel
    })
    setDraftModelId(savedModel)
    if (savedModel !== 'default' && !models.some((m) => m.id === savedModel)) {
      setCustomModelId(savedModel)
      setShowCustomInput(true)
    } else {
      setCustomModelId('')
      setShowCustomInput(false)
    }
  }

  const handleRefresh = async (): Promise<void> => {
    if (isRefreshing) return
    setIsRefreshing(true)
    try {
      if (onRefreshModels) {
        await onRefreshModels(draftAgentId)
      } else {
        const refreshed = await window.winessAPI.modelsRefresh({ agentId: draftAgentId })
        setLocalCache(refreshed)
      }
    } catch {
      // ignore
    } finally {
      setIsRefreshing(false)
    }
  }

  const handleApply = (): void => {
    if (!enabledAgents.length) return
    const finalModelId =
      showCustomInput && customModelId.trim() ? customModelId.trim() : draftModelId || 'default'
    onConfirm(draftAgentId, finalModelId)
    onClose()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-selector-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--side)] border border-[var(--line)] rounded-[12px] overflow-hidden shadow-2xl"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-[7px] bg-[var(--accent-soft)] flex items-center justify-center text-[var(--accent-text)]">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="model-selector-modal-title"
                className="text-[13.5px] font-semibold text-[var(--text)]"
              >
                Selecionar Provedor & Modelo
              </h2>
              <p className="text-[11px] text-[var(--muted)]">
                Escolha um provedor configurado e o modelo descoberto pelo CLI
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="p-1.5 rounded-[7px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex flex-col gap-4">
          {enabledAgents.length === 0 ? (
            <div className="rounded-[8px] bg-[var(--raise)] border border-[var(--line)] p-4 text-center text-xs text-[var(--muted)]">
              Nenhum provedor habilitado encontrado. Abra <strong>Configurações</strong> no topo
              para selecionar seus provedores locais.
            </div>
          ) : (
            <>
              {/* Step 1: Provider Select */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="provider-select"
                  className="text-xs font-medium text-[var(--muted)] flex items-center gap-1.5"
                >
                  <Cpu className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>1. Provedor</span>
                </label>
                <select
                  id="provider-select"
                  value={draftAgentId}
                  onChange={(e) => handleProviderChange(e.target.value as AgentId)}
                  className="w-full rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] px-3 py-2 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none transition-colors cursor-pointer"
                >
                  {enabledAgents.map((agent) => (
                    <option
                      key={agent.id}
                      value={agent.id}
                      className="bg-[var(--side)] text-[var(--text)]"
                    >
                      {agent.name} ({agent.command})
                      {agent.quotaStatus === 'exhausted' ? ' — [limite de cota]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Models List */}
              <div className="flex flex-col gap-1.5">
                <div className="text-xs font-medium text-[var(--muted)] flex items-center justify-between">
                  <span>
                    2. Modelos de{' '}
                    <span className="text-[var(--accent-text)]">
                      {activeProvider?.name || draftAgentId}
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-[var(--faint)]">
                      {providerModels.length} opções
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRefresh()}
                      disabled={isRefreshing}
                      aria-label="Atualizar lista de modelos"
                      title="Atualizar lista de modelos do CLI"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] border border-[var(--line)] text-[11px] text-[var(--text)] transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isRefreshing ? 'animate-spin text-[var(--accent-text)]' : 'text-[var(--muted)]'}`}
                      />
                      <span>Atualizar</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-0.5">
                  {providerModels.map((model) => {
                    const isSelected = !showCustomInput && draftModelId === model.id
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => {
                          setShowCustomInput(false)
                          setDraftModelId(model.id)
                        }}
                        className={`w-full text-left rounded-[8px] px-3.5 py-2.5 border transition-colors flex items-start justify-between gap-3 ${
                          isSelected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                            : 'bg-[var(--raise)] border-[var(--line)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text)]">
                              {model.label}
                            </span>
                            {!model.isDefault && (
                              <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--code)] border border-[var(--line)] text-[var(--accent-text)]">
                                {model.id}
                              </code>
                            )}
                          </div>
                          {model.description && (
                            <p className="text-[11px] text-[var(--muted)] mt-0.5 leading-relaxed">
                              {model.description}
                            </p>
                          )}
                        </div>

                        <div
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 border transition-colors ${
                            isSelected
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                              : 'border-[var(--line)] bg-[var(--field)]'
                          }`}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5" />}
                        </div>
                      </button>
                    )
                  })}

                  {(discoveredCount === 0 || showCustomInput) && (
                    <div
                      onClick={() => setShowCustomInput(true)}
                      className={`w-full rounded-[8px] px-3.5 py-2.5 border transition-colors flex flex-col gap-1.5 ${
                        showCustomInput
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'bg-[var(--raise)] border-[var(--line)] hover:bg-[var(--hover)] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          Informar ID do modelo…
                        </span>
                        <span className="text-[10.5px] text-[var(--muted)]">
                          {discoveredCount === 0
                            ? 'Este CLI não expõe listagem automática'
                            : 'ID manual'}
                        </span>
                      </div>
                      {showCustomInput && (
                        <input
                          type="text"
                          value={customModelId}
                          onChange={(e) => {
                            setCustomModelId(e.target.value)
                            setDraftModelId(e.target.value.trim() || 'default')
                          }}
                          placeholder="Ex.: id-do-modelo"
                          aria-label="ID manual do modelo"
                          className="w-full rounded-[6px] bg-[var(--field)] border border-[var(--fieldline)] px-2.5 py-1.5 text-xs font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--line)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-[7px] bg-[var(--raise)] hover:bg-[var(--sel)] border border-[var(--line)] text-[var(--text)] text-xs font-medium transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={enabledAgents.length === 0}
            className="px-3.5 py-1.5 rounded-[7px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-medium transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Aplicar seleção
          </button>
        </div>
      </div>
    </div>
  )
}
