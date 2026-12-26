import React, { useMemo, useState } from 'react'
import { UsageGranularity, UsageTimeSeriesBucket } from '../../types/usage'
import {
  formatTokensCompact,
  formatTokensFull,
  getCliColor,
  getCliLabel
} from './dashboardUtils'

interface UsageTimeSeriesChartProps {
  buckets: UsageTimeSeriesBucket[]
  granularity: UsageGranularity
}

export const UsageTimeSeriesChart: React.FC<UsageTimeSeriesChartProps> = ({
  buckets,
  granularity
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)

  const clis = useMemo(() => {
    const totals = new Map<string, number>()
    for (const bucket of buckets) {
      for (const [cli, val] of Object.entries(bucket.byCli)) {
        if (val > 0) {
          totals.set(cli, (totals.get(cli) || 0) + val)
        }
      }
    }
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cli]) => cli)
  }, [buckets])

  const maxTotal = useMemo(() => {
    let max = 0
    for (const b of buckets) {
      if (b.total > max) max = b.total
    }
    return max
  }, [buckets])

  const hasData = maxTotal > 0

  const labelStep = useMemo(() => {
    const len = buckets.length
    if (len <= 10) return 1
    if (len <= 20) return 2
    if (len <= 32) return 4
    return Math.ceil(len / 8)
  }, [buckets.length])

  const hoveredBucket = hoveredIndex !== null ? buckets[hoveredIndex] : null

  const tooltipAlignClass = useMemo(() => {
    if (hoveredIndex === null || buckets.length <= 1) return '-translate-x-1/2'
    const ratio = hoveredIndex / (buckets.length - 1)
    if (ratio < 0.18) return 'translate-x-0'
    if (ratio > 0.82) return '-translate-x-full'
    return '-translate-x-1/2'
  }, [hoveredIndex, buckets.length])

  const tooltipLeftPercent = useMemo(() => {
    if (hoveredIndex === null || buckets.length === 0) return 50
    return ((hoveredIndex + 0.5) / buckets.length) * 100
  }, [hoveredIndex, buckets.length])

  return (
    <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[13.5px] font-medium text-[var(--text)]">
            {granularity === 'hour' ? 'Tokens por hora' : 'Tokens por dia'}
          </h2>
          <span className="text-[11px] text-[var(--faint)]">
            {granularity === 'hour' ? 'Empilhado por CLI · 24h' : 'Empilhado por CLI'}
          </span>
        </div>

        {clis.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {clis.map((cli) => (
              <div
                key={cli}
                className="flex items-center gap-1.5 text-[11.5px] text-[var(--muted)]"
              >
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: getCliColor(cli) }}
                />
                <span>{getCliLabel(cli)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!hasData ? (
        <div className="h-[190px] flex items-center justify-center text-[12px] text-[var(--faint)] border border-dashed border-[var(--line)] rounded-[8px]">
          Nenhum token contabilizado neste período com os filtros selecionados.
        </div>
      ) : (
        <div className="relative pt-2">
          {/* Y-axis + Plot area */}
          <div className="flex gap-2.5">
            {/* Y-axis ticks */}
            <div className="w-[46px] h-[176px] flex flex-col justify-between items-end pr-1 text-[10.5px] mono text-[var(--faint)] select-none shrink-0">
              <span>{formatTokensCompact(maxTotal)}</span>
              <span>{formatTokensCompact(maxTotal / 2)}</span>
              <span>0</span>
            </div>

            {/* Bars container */}
            <div className="relative flex-1 min-w-0">
              {/* Horizontal gridlines */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[176px] flex flex-col justify-between pointer-events-none"
              >
                <div className="border-t border-[var(--line)] w-full" />
                <div className="border-t border-[var(--line)] border-dashed w-full opacity-70" />
                <div className="border-t border-[var(--line)] w-full" />
              </div>

              {/* Hover tooltip */}
              {hoveredBucket && hoveredIndex !== null && (
                <div
                  style={{ left: `${tooltipLeftPercent}%` }}
                  className={`absolute -top-2 z-20 pointer-events-none transform ${tooltipAlignClass} -translate-y-full`}
                >
                  <div className="min-w-[164px] rounded-[9px] bg-[var(--menu)] border border-[var(--menuline)] px-3 py-2 shadow-winess-menu text-[11.5px]">
                    <div className="flex items-center justify-between gap-4 pb-1.5 mb-1.5 border-b border-[var(--line)]">
                      <span className="font-medium text-[var(--text)]">
                        {hoveredBucket.label}
                      </span>
                      <span className="mono text-[var(--text)] font-medium">
                        {formatTokensFull(hoveredBucket.total)}
                      </span>
                    </div>
                    {hoveredBucket.total === 0 ? (
                      <div className="text-[var(--faint)] text-[11px]">Sem tokens</div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {clis
                          .filter((cli) => (hoveredBucket.byCli[cli] || 0) > 0)
                          .map((cli) => (
                            <div
                              key={cli}
                              className="flex items-center justify-between gap-4 text-[11px]"
                            >
                              <span className="flex items-center gap-1.5 text-[var(--muted)]">
                                <span
                                  className="w-2 h-2 rounded-[2px] shrink-0"
                                  style={{ backgroundColor: getCliColor(cli) }}
                                />
                                <span>{getCliLabel(cli)}</span>
                              </span>
                              <span className="mono text-[var(--text)]">
                                {formatTokensFull(hoveredBucket.byCli[cli])}
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Stacked bar columns */}
              <div
                className="relative h-[176px] flex items-end gap-[3px] px-0.5"
                onMouseLeave={() => setHoveredIndex(null)}
              >
                {buckets.map((bucket, idx) => {
                  const isHovered = hoveredIndex === idx
                  const heightPercent = maxTotal > 0 ? (bucket.total / maxTotal) * 100 : 0
                  const segments = clis
                    .map((cli) => ({
                      cli,
                      value: bucket.byCli[cli] || 0
                    }))
                    .filter((s) => s.value > 0)

                  return (
                    <div
                      key={bucket.key}
                      onMouseEnter={() => setHoveredIndex(idx)}
                      className={`relative flex-1 h-full flex flex-col justify-end items-center rounded-t-[4px] transition-colors cursor-default ${
                        isHovered ? 'bg-[var(--hover)]' : ''
                      }`}
                    >
                      {bucket.total > 0 && (
                        <div
                          style={{
                            height: `${Math.max(heightPercent, 2)}%`
                          }}
                          className="w-full max-w-[28px] flex flex-col-reverse overflow-hidden rounded-t-[3px] transition-opacity"
                        >
                          {segments.map((seg) => {
                            const segPct = (seg.value / bucket.total) * 100
                            return (
                              <div
                                key={seg.cli}
                                style={{
                                  height: `${segPct}%`,
                                  backgroundColor: getCliColor(seg.cli)
                                }}
                                className="w-full min-h-[2px]"
                              />
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* X-axis labels */}
              <div className="flex items-center gap-[3px] px-0.5 pt-2">
                {buckets.map((bucket, idx) => {
                  const showLabel =
                    idx === 0 || idx === buckets.length - 1 || idx % labelStep === 0
                  return (
                    <div
                      key={bucket.key}
                      className="flex-1 min-w-0 text-center text-[10.5px] mono text-[var(--faint)] truncate select-none"
                    >
                      {showLabel ? bucket.label : ''}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
