import React, { useMemo } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import { AgentId } from '../../types'
import { AvailableModelItem, filterAvailableModels } from './modelsSettingsUtils'
import { Toggle } from './Toggle'

export interface AvailableModelsProps {
  items: readonly AvailableModelItem[]
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  isRefreshingAll: boolean
  onRefreshAllModels: () => void | Promise<void>
  onToggleVisibility: (
    agentId: AgentId,
    modelId: string,
    visible: boolean
  ) => void | Promise<void>
}

export const AvailableModels: React.FC<AvailableModelsProps> = ({
  items,
  searchQuery,
  onSearchQueryChange,
  isRefreshingAll,
  onRefreshAllModels,
  onToggleVisibility
}) => {
  const filteredItems = useMemo(
    () => filterAvailableModels(items, searchQuery),
    [items, searchQuery]
  )

  return (
    <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
      <div className="px-[14px] py-[10px] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-[13px] font-semibold text-[var(--text)] leading-snug">
          Modelos disponíveis
        </h2>

        <div className="flex items-center gap-2 flex-1 justify-end min-w-[240px]">
          <div className="relative w-full max-w-[220px]">
            <Search
              className="w-[13px] h-[13px] text-[var(--faint)] absolute left-[9px] top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Buscar modelo"
              aria-label="Buscar modelo"
              className="h-[28px] w-full rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] pl-[28px] pr-[24px] text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="Limpar busca"
                className="absolute right-[6px] top-1/2 -translate-y-1/2 w-[16px] h-[16px] rounded-[4px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <X className="w-[11px] h-[11px]" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void onRefreshAllModels()}
            disabled={isRefreshingAll}
            className="h-[28px] px-[10px] rounded-[8px] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] inline-flex items-center gap-[6px] shrink-0 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <RefreshCw
              className={`w-[12px] h-[12px] ${
                isRefreshingAll ? 'animate-spin text-[var(--accent-text)]' : ''
              }`}
            />
            <span>Atualizar lista</span>
          </button>
        </div>
      </div>

      <div className="px-[14px] py-[6px] border-b border-[var(--line)] flex items-center justify-between text-[11px] font-medium text-[var(--faint)]">
        <span>Modelo</span>
        <span>No seletor</span>
      </div>

      {filteredItems.length === 0 ? (
        <div className="px-[14px] py-8 text-center text-[12.5px] text-[var(--muted)]">
          Nenhum modelo encontrado
        </div>
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {filteredItems.map((item) => (
            <div
              key={item.key}
              className="py-[10px] px-[14px] flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                <code className="font-mono text-[12.5px] text-[var(--text)] truncate">
                  {item.modelId}
                </code>

                {item.modelLabel && item.modelLabel !== item.modelId && (
                  <span className="text-[11.5px] text-[var(--muted)] truncate">
                    {item.modelLabel}
                  </span>
                )}

                <span className="text-[11.5px] text-[var(--faint)] shrink-0">
                  {item.agentName}
                </span>

                {item.isDefault && (
                  <span className="inline-flex items-center h-[18px] px-[6px] rounded-full bg-[var(--accent-soft)] text-[10.5px] font-medium text-[var(--accent-text)] shrink-0">
                    Padrão
                  </span>
                )}
              </div>

              <Toggle
                checked={item.isInSelector}
                disabled={item.isDefault}
                title={item.isDefault ? 'O modelo padrão da CLI não pode ser ocultado' : undefined}
                ariaLabel={`Exibir ${item.modelId} (${item.agentName}) no seletor`}
                onChange={(visible) =>
                  void onToggleVisibility(item.agentId, item.modelId, visible)
                }
              />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
