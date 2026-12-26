import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BarChart3,
  Download,
  ExternalLink,
  Loader2,
  TrendingDown,
  TrendingUp
} from 'lucide-react'
import {
  UsageDashboardData,
  UsageDashboardFilter,
  UsagePeriod
} from '../../types/usage'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { ToastVariant } from '../Toast'
import {
  formatDateShort,
  formatDateTime,
  formatPercent,
  formatRenewalDate,
  formatTokensCompact,
  formatTokensFull,
  formatUsd,
  getCliColor,
  getCliLabel,
  getDefaultCustomRange
} from './dashboardUtils'
import { UsageTimeSeriesChart } from './UsageTimeSeriesChart'
import { TokenTypeDonut } from './TokenTypeDonut'
import { PricingPopover } from './PricingPopover'
import { UsageHistoryTable } from './UsageHistoryTable'

export interface DashboardViewProps {
  onToast?: (message: string, variant?: ToastVariant) => void
}

const PERIOD_OPTIONS: Array<{ id: UsagePeriod; label: string }> = [
  { id: 'today', label: 'Hoje' },
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'this_month', label: 'Este mês' },
  { id: 'custom', label: 'Personalizado' }
]

export const DashboardView: React.FC<DashboardViewProps> = ({ onToast }) => {
  const defaultCustom = useMemo(() => getDefaultCustomRange(), [])

  const [period, setPeriod] = useState<UsagePeriod>('7d')
  const [customStart, setCustomStart] = useState<string>(defaultCustom.start)
  const [customEnd, setCustomEnd] = useState<string>(defaultCustom.end)
  const [cliFilter, setCliFilter] = useState<string>('all')
  const [projectFilter, setProjectFilter] = useState<string>('all')

  const [data, setData] = useState<UsageDashboardData | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isExporting, setIsExporting] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [pricingOpen, setPricingOpen] = useState<boolean>(false)

  const filter: UsageDashboardFilter = useMemo(
    () => ({
      period,
      customStart: period === 'custom' ? customStart : undefined,
      customEnd: period === 'custom' ? customEnd : undefined,
      cli: cliFilter,
      project: projectFilter
    }),
    [period, customStart, customEnd, cliFilter, projectFilter]
  )

  const filterRef = useRef<UsageDashboardFilter>(filter)
  filterRef.current = filter

  const fetchDashboard = useCallback(async (currentFilter: UsageDashboardFilter, silent = false) => {
    if (!window.winessAPI?.usage?.getDashboard) {
      setIsLoading(false)
      return
    }
    if (!silent) {
      setIsLoading(true)
    }
    try {
      const result = await window.winessAPI.usage.getDashboard(currentFilter)
      setData(result)
      setError(null)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível carregar os dados de uso.'
      setError(msg)
    } finally {
      if (!silent) {
        setIsLoading(false)
      }
    }
  }, [])

  // Fetch when filters change
  useEffect(() => {
    void fetchDashboard(filter, data !== null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, fetchDashboard])

  // Live updates via window.winessAPI.usage.onUpdated
  useEffect(() => {
    if (!window.winessAPI?.usage?.onUpdated) return
    let timer: number | null = null
    const unsub = window.winessAPI.usage.onUpdated(() => {
      if (timer !== null) {
        window.clearTimeout(timer)
      }
      timer = window.setTimeout(() => {
        timer = null
        void fetchDashboard(filterRef.current, true)
      }, 200)
    })

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer)
      }
      unsub()
    }
  }, [fetchDashboard])

  const cliOptions: InlineSelectOption[] = useMemo(() => {
    const list = data?.filterOptions.clis || []
    const base: InlineSelectOption[] = [{ value: 'all', label: 'Todos os CLIs' }]
    for (const cli of list) {
      base.push({
        value: cli,
        label: getCliLabel(cli),
        icon: (
          <span
            className="w-2 h-2 rounded-full inline-block"
            style={{ backgroundColor: getCliColor(cli) }}
          />
        )
      })
    }
    return base
  }, [data?.filterOptions.clis])

  const projectOptions: InlineSelectOption[] = useMemo(() => {
    const list = data?.filterOptions.projects || []
    const base: InlineSelectOption[] = [
      { value: 'all', label: 'Todos os projetos' },
      { value: '__none__', label: 'Sem projeto' }
    ]
    for (const proj of list) {
      base.push({ value: proj, label: proj })
    }
    return base
  }, [data?.filterOptions.projects])

  const handleExportCsv = async (): Promise<void> => {
    if (!window.winessAPI?.usage?.exportCsv || isExporting) return
    setIsExporting(true)
    try {
      const res = await window.winessAPI.usage.exportCsv(filter)
      if (res.saved) {
        onToast?.(
          `CSV exportado (${res.rowCount} ${res.rowCount === 1 ? 'linha' : 'linhas'}).`,
          'info'
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao exportar CSV.'
      onToast?.(msg, 'error')
    } finally {
      setIsExporting(false)
    }
  }

  const maxAgentTokens = useMemo(
    () => (data?.byAgent || []).reduce((m, item) => Math.max(m, item.tokens), 0),
    [data?.byAgent]
  )

  const maxProjectTokens = useMemo(
    () => (data?.byProject || []).reduce((m, item) => Math.max(m, item.tokens), 0),
    [data?.byProject]
  )

  return (
    <main className="flex-1 flex flex-col min-h-0 min-w-0 bg-[var(--bg)] overflow-y-auto">
      <div className="max-w-[1240px] w-full mx-auto px-6 sm:px-8 py-6 flex flex-col gap-5 flex-1">
        {/* Top bar */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)] leading-tight">
                Painel
              </h1>
              <p className="text-[12px] text-[var(--muted)] mt-0.5">
                Consumo de tokens, execuções e equivalente em API
              </p>
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={isExporting || !data?.hasAnyRecords}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[8px] text-[12px] font-medium bg-[var(--raise)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              ) : (
                <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
              )}
              <span>Exportar CSV</span>
            </button>
          </div>

          {/* Controls row (ONLY Period, CLI, Projeto) */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Period segmented control */}
            <div
              role="group"
              aria-label="Período"
              className="inline-flex items-center p-[3px] rounded-[9px] bg-[var(--panel)] border border-[var(--line)]"
            >
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    aria-pressed={active}
                    className={`h-[26px] px-2.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                      active
                        ? 'bg-[var(--sel)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            {/* Custom date inputs when Personalizado is active */}
            {period === 'custom' && (
              <div className="inline-flex items-center gap-1.5 px-2.5 h-[32px] rounded-[9px] bg-[var(--panel)] border border-[var(--line)] text-[12px]">
                <input
                  type="date"
                  aria-label="Data inicial"
                  value={customStart}
                  max={customEnd || undefined}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="bg-transparent text-[var(--text)] text-[12px] mono outline-none"
                />
                <span className="text-[var(--faint)]">até</span>
                <input
                  type="date"
                  aria-label="Data final"
                  value={customEnd}
                  min={customStart || undefined}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="bg-transparent text-[var(--text)] text-[12px] mono outline-none"
                />
              </div>
            )}

            <div className="flex items-center gap-2 sm:ml-auto">
              {/* CLI dropdown */}
              <div className="inline-flex items-center gap-1 h-[32px] px-1.5 rounded-[9px] bg-[var(--panel)] border border-[var(--line)]">
                <span className="text-[11px] text-[var(--faint)] pl-1.5 select-none">CLI</span>
                <InlineSelect
                  value={cliFilter}
                  options={cliOptions}
                  onChange={setCliFilter}
                  ariaLabel="Filtrar por CLI"
                  className="!h-[24px] !px-2 !text-[12px]"
                />
              </div>

              {/* Projeto dropdown */}
              <div className="inline-flex items-center gap-1 h-[32px] px-1.5 rounded-[9px] bg-[var(--panel)] border border-[var(--line)]">
                <span className="text-[11px] text-[var(--faint)] pl-1.5 select-none">Projeto</span>
                <InlineSelect
                  value={projectFilter}
                  options={projectOptions}
                  onChange={setProjectFilter}
                  ariaLabel="Filtrar por projeto"
                  align="right"
                  className="!h-[24px] !px-2 !text-[12px] max-w-[180px]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Loading state (initial) */}
        {isLoading && !data ? (
          <div className="flex-1 min-h-[300px] flex items-center justify-center">
            <div className="inline-flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>Carregando painel de uso…</span>
            </div>
          </div>
        ) : error && !data ? (
          <div className="rounded-[12px] bg-[var(--red-soft)] border border-[var(--red)]/30 p-4 text-[12.5px] text-[var(--red-text)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : data && !data.hasAnyRecords ? (
          /* Empty state (zero records ever recorded) */
          <div className="flex-1 min-h-[360px] flex items-center justify-center">
            <div className="max-w-[440px] w-full rounded-[14px] bg-[var(--panel)] border border-[var(--line)] p-7 text-center flex flex-col items-center gap-3">
              <div className="w-11 h-11 rounded-[11px] bg-[var(--accent-soft)] text-[var(--accent-text)] grid place-items-center">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                Nenhuma execução registrada ainda
              </h2>
              <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                O uso de tokens passa a ser registrado automaticamente em{' '}
                <code className="mono text-[11.5px] px-1.5 py-0.5 rounded bg-[var(--raise)] text-[var(--text)] border border-[var(--line)]">
                  ~/.winess/usage.jsonl
                </code>{' '}
                a partir desta versão, sem importação de histórico anterior.
              </p>
              <p className="text-[11.5px] text-[var(--faint)]">
                Inicie um chat, agente, rotina ou card no Kanban para ver os dados aqui em tempo real.
              </p>
            </div>
          </div>
        ) : data ? (
          <>
            {/* Conditional banner: ONLY when unreportedTokensCount > 0 */}
            {data.cards.executions.unreportedTokensCount > 0 && (
              <div
                role="status"
                className="rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] px-3.5 py-2.5 flex items-center gap-2.5 text-[12px] text-[var(--amber-text)]"
              >
                <AlertCircle className="w-4 h-4 text-[var(--amber)] shrink-0" />
                <span>
                  {data.cards.executions.unreportedTokensCount}{' '}
                  {data.cards.executions.unreportedTokensCount === 1
                    ? 'execução'
                    : 'execuções'}{' '}
                  sem tokens informados, fora do total
                </span>
              </div>
            )}

            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {/* Card 1: Tokens totais */}
              <div className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)] font-medium">
                    Tokens totais
                  </span>
                  {data.cards.tokens.deltaPercent !== null && (
                    <span
                      title={`Período anterior: ${formatTokensFull(data.cards.tokens.previousPeriodTotal)}`}
                      className={`inline-flex items-center gap-0.5 text-[11px] mono px-1.5 py-0.5 rounded-[5px] ${
                        data.cards.tokens.deltaPercent > 0
                          ? 'bg-[var(--green-soft)] text-[var(--green-text)]'
                          : data.cards.tokens.deltaPercent < 0
                            ? 'bg-[var(--red-soft)] text-[var(--red-text)]'
                            : 'bg-[var(--raise)] text-[var(--muted)]'
                      }`}
                    >
                      {data.cards.tokens.deltaPercent > 0 ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : data.cards.tokens.deltaPercent < 0 ? (
                        <TrendingDown className="w-3 h-3" />
                      ) : null}
                      {data.cards.tokens.deltaPercent > 0 ? '+' : ''}
                      {formatPercent(data.cards.tokens.deltaPercent)}
                    </span>
                  )}
                </div>

                <div
                  className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text)] mono leading-none"
                  title={formatTokensFull(data.cards.tokens.total)}
                >
                  {formatTokensCompact(data.cards.tokens.total)}
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-[var(--line)] text-[11px]">
                  <div className="flex items-center justify-between gap-2 text-[var(--muted)] mono">
                    <span title={formatTokensFull(data.cards.tokens.input)}>
                      entrada {formatTokensCompact(data.cards.tokens.input)}
                    </span>
                    <span title={formatTokensFull(data.cards.tokens.output)}>
                      saída {formatTokensCompact(data.cards.tokens.output)}
                    </span>
                    <span title={formatTokensFull(data.cards.tokens.cache)}>
                      cache {formatTokensCompact(data.cards.tokens.cache)}
                    </span>
                  </div>
                  <div className="text-[var(--faint)] mono">
                    {formatTokensCompact(data.cards.tokens.reportedTotal)} reportados · ~
                    {formatTokensCompact(data.cards.tokens.estimatedTotal)} estimados
                  </div>
                </div>
              </div>

              {/* Card 2: Equivalente em API */}
              <div className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)] font-medium">
                    Equivalente em API
                  </span>
                  <button
                    type="button"
                    onClick={() => setPricingOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded"
                  >
                    <span>Preços por 1M</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </button>
                </div>

                <div className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text)] mono leading-none">
                  {formatUsd(data.cards.apiEquivalent.totalUsd)}
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-[var(--line)] text-[11px]">
                  <div className="text-[var(--muted)]">
                    CLIs por assinatura · valor equivalente de API
                  </div>
                  <div className="text-[var(--faint)] truncate">
                    {data.cards.apiEquivalent.pricingSources.length > 0
                      ? `${data.cards.apiEquivalent.pricingSources
                          .map((s) => s.provider.toUpperCase())
                          .join(', ')} · ${formatDateShort(data.cards.apiEquivalent.pricingUpdatedAt)}`
                      : `Tabela oficial · ${formatDateShort(data.cards.apiEquivalent.pricingUpdatedAt)}`}
                  </div>
                </div>
              </div>

              {/* Card 3: Execuções */}
              <div className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)] font-medium">Execuções</span>
                  {data.cards.executions.activeCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent-text)]">
                      <span className="live-dot !w-[5px] !h-[5px]" />
                      {data.cards.executions.activeCount} em execução
                    </span>
                  )}
                </div>

                <div className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text)] mono leading-none">
                  {formatTokensFull(data.cards.executions.total)}
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-[var(--line)] text-[11px] text-[var(--faint)]">
                  <span>
                    {data.cards.executions.activeCount > 0
                      ? 'Atualização em tempo real ativa'
                      : 'Chats, agentes, rotinas e Kanban'}
                  </span>
                </div>
              </div>

              {/* Card 4: Modelo mais usado */}
              <div className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[var(--muted)] font-medium">
                    Modelo mais usado
                  </span>
                  {data.cards.topModel && (
                    <span className="text-[11px] mono text-[var(--accent-text)]">
                      {formatPercent(data.cards.topModel.sharePercent)}
                    </span>
                  )}
                </div>

                <div
                  className="text-[16px] font-semibold text-[var(--text)] mono truncate leading-tight py-1"
                  title={data.cards.topModel?.model || '—'}
                >
                  {data.cards.topModel ? data.cards.topModel.model : '—'}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--line)] text-[11px] text-[var(--faint)] mono">
                  {data.cards.topModel ? (
                    <>
                      <span title={formatTokensFull(data.cards.topModel.tokens)}>
                        {formatTokensCompact(data.cards.topModel.tokens)} tokens
                      </span>
                      <span>
                        {data.cards.topModel.executions}{' '}
                        {data.cards.topModel.executions === 1 ? 'execução' : 'execuções'}
                      </span>
                    </>
                  ) : (
                    <span>Sem dados no período</span>
                  )}
                </div>
              </div>
            </div>

            {/* Main Chart: Tokens por dia / Tokens por hora */}
            <UsageTimeSeriesChart buckets={data.timeSeries} granularity={data.granularity} />

            {/* Breakdown Row 1: Modelos mais usados + Por tipo de token */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Modelos mais usados (2 cols) */}
              <section className="lg:col-span-2 rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-medium text-[var(--text)]">
                    Modelos mais usados
                  </h2>
                  <span className="text-[11px] text-[var(--faint)]">
                    Participação, tokens e equivalente
                  </span>
                </div>

                {data.topModels.length === 0 ? (
                  <div className="flex-1 min-h-[140px] flex items-center justify-center text-[12px] text-[var(--faint)]">
                    Nenhum modelo contabilizado neste período.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {data.topModels.slice(0, 8).map((item) => (
                      <div key={item.model} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="mono font-medium text-[var(--text)] truncate"
                              title={item.model}
                            >
                              {item.model}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.clis.map((cli) => (
                                <span
                                  key={cli}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-[4px] text-[10px] bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)]"
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: getCliColor(cli) }}
                                  />
                                  {getCliLabel(cli)}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 mono text-[11.5px] shrink-0">
                            <span className="text-[var(--muted)]">
                              {formatPercent(item.sharePercent)}
                            </span>
                            <span
                              className="text-[var(--text)] w-[60px] text-right"
                              title={formatTokensFull(item.tokens)}
                            >
                              {formatTokensCompact(item.tokens)}
                            </span>
                            <span className="text-[var(--muted)] w-[62px] text-right">
                              {formatUsd(item.costUsd)}
                            </span>
                          </div>
                        </div>

                        <div className="h-[5px] w-full rounded-full bg-[var(--raise)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.max(Math.min(item.sharePercent, 100), 1)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Por tipo de token (1 col) */}
              <TokenTypeDonut data={data.byTokenType} />
            </div>

            {/* Breakdown Row 2: Por agente + Por projeto + Uso dos limites */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Por agente */}
              <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-medium text-[var(--text)]">Por agente</h2>
                  <span className="text-[11px] text-[var(--faint)]">Agentes e chats</span>
                </div>

                {data.byAgent.length === 0 ? (
                  <div className="py-8 text-center text-[12px] text-[var(--faint)]">
                    Sem execuções neste período.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {data.byAgent.slice(0, 8).map((item) => {
                      const pct = maxAgentTokens > 0 ? (item.tokens / maxAgentTokens) * 100 : 0
                      return (
                        <div key={item.name} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span
                              className="text-[var(--text)] truncate"
                              title={item.name}
                            >
                              {item.name}
                            </span>
                            <div className="flex items-center gap-2 mono text-[11.5px] shrink-0">
                              <span
                                className="text-[var(--text)]"
                                title={formatTokensFull(item.tokens)}
                              >
                                {formatTokensCompact(item.tokens)}
                              </span>
                              <span className="text-[var(--faint)] text-[10.5px]">
                                {formatUsd(item.costUsd)}
                              </span>
                            </div>
                          </div>
                          <div className="h-[4px] w-full rounded-full bg-[var(--raise)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#38bdf8]"
                              style={{ width: `${item.tokens > 0 ? Math.max(pct, 2) : 0}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Por projeto */}
              <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-medium text-[var(--text)]">Por projeto</h2>
                  <span className="text-[11px] text-[var(--faint)]">Inclui Sem projeto</span>
                </div>

                {data.byProject.length === 0 ? (
                  <div className="py-8 text-center text-[12px] text-[var(--faint)]">
                    Sem execuções neste período.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {data.byProject.slice(0, 8).map((item) => {
                      const pct =
                        maxProjectTokens > 0 ? (item.tokens / maxProjectTokens) * 100 : 0
                      return (
                        <div
                          key={`${item.isNone ? '__none__' : item.project}`}
                          className="flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span
                              className={`truncate ${
                                item.isNone ? 'text-[var(--muted)] italic' : 'text-[var(--text)]'
                              }`}
                              title={item.project}
                            >
                              {item.project}
                            </span>
                            <div className="flex items-center gap-2 mono text-[11.5px] shrink-0">
                              <span
                                className="text-[var(--text)]"
                                title={formatTokensFull(item.tokens)}
                              >
                                {formatTokensCompact(item.tokens)}
                              </span>
                              <span className="text-[var(--faint)] text-[10.5px]">
                                {formatUsd(item.costUsd)}
                              </span>
                            </div>
                          </div>
                          <div className="h-[4px] w-full rounded-full bg-[var(--raise)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#a78bfa]"
                              style={{ width: `${item.tokens > 0 ? Math.max(pct, 2) : 0}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Uso dos limites */}
              <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-medium text-[var(--text)]">Uso dos limites</h2>
                  <span className="text-[11px] text-[var(--faint)]">Por CLI</span>
                </div>

                {data.limitsByCli.length === 0 ? (
                  <div className="py-8 text-center text-[12px] text-[var(--faint)]">
                    Nenhum CLI registrado neste período.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.limitsByCli.map((item) => {
                      const hasHits = item.limitHitsInPeriod > 0
                      return (
                        <div
                          key={item.cli}
                          className="rounded-[9px] bg-[var(--raise)]/60 border border-[var(--line)] px-3 py-2.5 flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: getCliColor(item.cli) }}
                              />
                              {getCliLabel(item.cli)}
                            </span>
                            <span
                              className={`text-[11px] mono px-1.5 py-0.5 rounded-[5px] ${
                                hasHits
                                  ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                                  : 'bg-[var(--panel)] text-[var(--faint)]'
                              }`}
                            >
                              {hasHits
                                ? `${item.limitHitsInPeriod} ${item.limitHitsInPeriod === 1 ? 'limite atingido' : 'limites atingidos'}`
                                : 'Sem limites atingidos'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                            <span>Renovação:</span>
                            <span
                              className={`mono truncate ${
                                item.resetsAt ? 'text-[var(--text)]' : 'text-[var(--faint)]'
                              }`}
                              title={item.resetsAt || 'não informado pelo CLI'}
                            >
                              {formatRenewalDate(item.resetsAt)}
                            </span>
                          </div>

                          {item.lastHitAt && (
                            <div className="text-[10.5px] text-[var(--faint)] truncate">
                              Último evento em {formatDateTime(item.lastHitAt)}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Histórico de execuções */}
            <UsageHistoryTable
              key={`${period}|${customStart}|${customEnd}|${cliFilter}|${projectFilter}`}
              items={data.history}
            />
          </>
        ) : null}

        {/* Read-only footer note */}
        <footer className="mt-auto pt-2 pb-1 text-center text-[11.5px] text-[var(--faint)] select-none">
          Registro automático em ~/.winess/usage.jsonl · somente leitura
        </footer>
      </div>

      {/* Read-only Pricing Popover */}
      <PricingPopover open={pricingOpen} onClose={() => setPricingOpen(false)} />
    </main>
  )
}
