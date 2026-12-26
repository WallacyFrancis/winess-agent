import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { UsageHistoryItem } from '../../types/usage'
import {
  formatDateTime,
  formatDuration,
  formatTime,
  formatTokensCompact,
  formatTokensFull,
  formatUsd,
  getCliColor,
  getCliLabel,
  getOriginLabel
} from './dashboardUtils'

interface UsageHistoryTableProps {
  items: UsageHistoryItem[]
}

const PAGE_SIZE = 50

export const UsageHistoryTable: React.FC<UsageHistoryTableProps> = ({ items }) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE)

  const visibleItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount])
  const hasMore = items.length > visibleCount

  const toggleRow = (id: string): void => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] flex flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--line)]">
        <div className="flex items-center gap-2">
          <h2 className="text-[13.5px] font-medium text-[var(--text)]">Histórico de execuções</h2>
          <span className="text-[11px] mono text-[var(--faint)]">
            {items.length} {items.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>
        <span className="text-[11px] text-[var(--faint)]">
          Clique em uma linha para ver chamadas internas
        </span>
      </div>

      {items.length === 0 ? (
        <div className="py-10 px-4 text-center text-[12px] text-[var(--faint)]">
          Nenhuma execução encontrada neste período com os filtros atuais.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="bg-[var(--raise)]/60 text-[var(--muted)] text-[11px] font-medium border-b border-[var(--line)]">
                  <th className="py-2 pl-3 pr-1 w-6" aria-label="Expandir" />
                  <th className="py-2 px-2.5 whitespace-nowrap">Data</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Origem</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Agente ou chat</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Projeto</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">CLI</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Modelo</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">
                    Tokens entrada/saída
                  </th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Custo</th>
                  <th className="py-2 pl-2.5 pr-4 text-right whitespace-nowrap">Duração</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {visibleItems.map((item) => {
                  const isExpanded = Boolean(expandedIds[item.id])
                  const isRunning = item.status === 'running'
                  const isEstimated = item.quality === 'estimado'
                  const isUnreported = item.quality === 'nao_informado'
                  const tilde = isEstimated ? '~' : ''

                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() => toggleRow(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            toggleRow(item.id)
                          }
                        }}
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:bg-[var(--sel)] ${
                          isExpanded ? 'bg-[var(--sel)]/60' : 'hover:bg-[var(--hover)]'
                        }`}
                      >
                        <td className="py-2.5 pl-3 pr-1 text-[var(--faint)]">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </td>

                        {/* Data */}
                        <td className="py-2.5 px-2.5 mono text-[11.5px] text-[var(--muted)] whitespace-nowrap">
                          {formatDateTime(item.startedAt)}
                        </td>

                        {/* Origem */}
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[11px] bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)]">
                            {getOriginLabel(item.origin)}
                          </span>
                        </td>

                        {/* Agente ou chat */}
                        <td className="py-2.5 px-2.5 max-w-[200px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="truncate text-[var(--text)]"
                              title={item.agentOrChat}
                            >
                              {item.agentOrChat}
                            </span>
                            {isRunning && (
                              <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                                <span className="live-dot !w-[5px] !h-[5px]" />
                                em execução
                              </span>
                            )}
                            {item.status === 'error' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-[4px] text-[10px] bg-[var(--red-soft)] text-[var(--red-text)] shrink-0">
                                erro
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Projeto */}
                        <td className="py-2.5 px-2.5 max-w-[150px]">
                          <span
                            className={`truncate block ${
                              item.isProjectNone ? 'text-[var(--faint)]' : 'text-[var(--muted)]'
                            }`}
                            title={item.project}
                          >
                            {item.project}
                          </span>
                        </td>

                        {/* CLI */}
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: getCliColor(item.cli) }}
                            />
                            <span>{getCliLabel(item.cli)}</span>
                          </span>
                        </td>

                        {/* Modelo */}
                        <td className="py-2.5 px-2.5 max-w-[170px]">
                          <span
                            className="mono text-[11.5px] text-[var(--muted)] truncate block"
                            title={item.model || 'Não informado'}
                          >
                            {item.model || '—'}
                          </span>
                        </td>

                        {/* Tokens entrada/saída */}
                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          {isUnreported ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] bg-[var(--raise)] border border-[var(--line)] text-[var(--faint)]">
                              não informado
                            </span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span
                                className="mono text-[11.5px] text-[var(--text)]"
                                title={`Entrada: ${formatTokensFull(item.inputTokens)} · Saída: ${formatTokensFull(item.outputTokens)}${item.cacheReadTokens ? ` · Cache: ${formatTokensFull(item.cacheReadTokens)}` : ''}`}
                              >
                                {tilde}
                                {formatTokensCompact(item.inputTokens)} / {tilde}
                                {formatTokensCompact(item.outputTokens)}
                              </span>
                              {isEstimated && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[var(--amber-text)]">
                                  estimado
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Custo */}
                        <td className="py-2.5 px-2.5 text-right mono text-[11.5px] whitespace-nowrap">
                          {isUnreported || item.costUsd === null ? (
                            <span className="text-[var(--faint)]">—</span>
                          ) : (
                            <span className="text-[var(--text)]">
                              {formatUsd(item.costUsd, tilde)}
                            </span>
                          )}
                        </td>

                        {/* Duração */}
                        <td className="py-2.5 pl-2.5 pr-4 text-right mono text-[11.5px] text-[var(--muted)] whitespace-nowrap">
                          {isRunning ? 'em execução' : formatDuration(item.durationMs)}
                        </td>
                      </tr>

                      {/* Expanded detail row */}
                      {isExpanded && (
                        <tr className="bg-[var(--bg)]/70">
                          <td colSpan={10} className="px-5 py-3.5">
                            <div className="flex flex-col gap-2.5">
                              {item.promptPreview && (
                                <div className="text-[11.5px] text-[var(--muted)] flex items-baseline gap-2">
                                  <span className="text-[var(--faint)] shrink-0">Prompt:</span>
                                  <span className="truncate">{item.promptPreview}</span>
                                </div>
                              )}

                              {item.error && (
                                <div className="text-[11.5px] text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red)]/25 rounded-[7px] px-3 py-1.5">
                                  {item.error}
                                </div>
                              )}

                              {item.internalCalls.length > 0 ? (
                                <div className="rounded-[8px] border border-[var(--line)] overflow-hidden">
                                  <table className="w-full text-left border-collapse text-[11.5px]">
                                    <thead>
                                      <tr className="bg-[var(--raise)] text-[var(--faint)] text-[10.5px] font-medium border-b border-[var(--line)]">
                                        <th className="py-1.5 px-3">Horário</th>
                                        <th className="py-1.5 px-3">Modelo</th>
                                        <th className="py-1.5 px-3 text-right">Entrada</th>
                                        <th className="py-1.5 px-3 text-right">Saída</th>
                                        <th className="py-1.5 px-3 text-right">Cache hit</th>
                                        <th className="py-1.5 px-3 text-right">Duração</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--line)]">
                                      {item.internalCalls.map((call, idx) => (
                                        <tr
                                          key={`${item.id}-call-${idx}`}
                                          className="bg-[var(--panel)]/60"
                                        >
                                          <td className="py-1.5 px-3 mono text-[var(--muted)]">
                                            {formatTime(call.timestamp)}
                                          </td>
                                          <td className="py-1.5 px-3 mono text-[var(--text)]">
                                            {call.model || item.model || '—'}
                                          </td>
                                          <td className="py-1.5 px-3 text-right mono text-[var(--text)]">
                                            {formatTokensFull(call.inputTokens)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right mono text-[var(--text)]">
                                            {formatTokensFull(call.outputTokens)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right mono text-[var(--muted)]">
                                            {call.cacheHit
                                              ? call.cacheReadTokens !== null &&
                                                call.cacheReadTokens > 0
                                                ? `Sim (${formatTokensCompact(call.cacheReadTokens)})`
                                                : 'Sim'
                                              : 'Não'}
                                          </td>
                                          <td className="py-1.5 px-3 text-right mono text-[var(--muted)]">
                                            {formatDuration(call.durationMs)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              ) : isUnreported ? (
                                <div className="text-[11.5px] text-[var(--muted)] bg-[var(--raise)]/60 border border-[var(--line)] rounded-[8px] px-3 py-2">
                                  Tokens e chamadas internas <strong className="font-medium text-[var(--text)]">não informados</strong> por este CLI nesta execução. Esta execução permanece fora dos totais de tokens e de custo.
                                </div>
                              ) : isEstimated ? (
                                <div className="text-[11.5px] text-[var(--muted)] bg-[var(--raise)]/60 border border-[var(--line)] rounded-[8px] px-3 py-2">
                                  Este CLI não retornou telemetria estruturada de chamadas internas. Os tokens foram <strong className="font-medium text-[var(--amber-text)]">estimados</strong> a partir do volume de texto de entrada e saída.
                                </div>
                              ) : (
                                <div className="text-[11.5px] text-[var(--muted)] bg-[var(--raise)]/60 border border-[var(--line)] rounded-[8px] px-3 py-2">
                                  {isRunning
                                    ? 'Execução em andamento — chamadas internas serão exibidas conforme reportadas pelo CLI.'
                                    : 'O CLI reportou apenas o total consolidado desta execução, sem detalhamento individual de chamadas internas.'}
                                  {item.cacheReadTokens !== null && item.cacheReadTokens > 0 && (
                                    <span className="ml-1.5 mono text-[var(--text)]">
                                      (Cache lido: {formatTokensFull(item.cacheReadTokens)})
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          {hasMore && (
            <div className="px-4 py-2.5 border-t border-[var(--line)] flex items-center justify-between text-[11.5px] text-[var(--muted)]">
              <span>
                Exibindo {visibleItems.length} de {items.length} execuções
              </span>
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-2.5 py-1 rounded-[6px] bg-[var(--raise)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer"
              >
                Carregar mais
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
