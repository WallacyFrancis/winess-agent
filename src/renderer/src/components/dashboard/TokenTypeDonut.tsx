import React from 'react'
import { UsageByTokenType } from '../../types/usage'
import { formatPercent, formatTokensCompact, formatTokensFull } from './dashboardUtils'

interface TokenTypeDonutProps {
  data: UsageByTokenType
}

const SEGMENTS = [
  { key: 'input' as const, label: 'Entrada', color: '#6366f1' },
  { key: 'output' as const, label: 'Saída', color: '#38bdf8' },
  { key: 'cache' as const, label: 'Cache', color: '#34d399' }
]

export const TokenTypeDonut: React.FC<TokenTypeDonutProps> = ({ data }) => {
  const total = data.total > 0 ? data.total : data.input + data.output + data.cache
  const radius = 50
  const strokeWidth = 14
  const size = 132
  const center = size / 2
  const circumference = 2 * Math.PI * radius

  let cumulativeOffset = 0
  const arcs = SEGMENTS.map((seg) => {
    const value = data[seg.key] || 0
    const share = total > 0 ? value / total : 0
    const length = share * circumference
    const dashOffset = -cumulativeOffset
    cumulativeOffset += length
    return {
      ...seg,
      value,
      sharePercent: share * 100,
      length,
      dashOffset
    }
  })

  return (
    <section className="rounded-[12px] bg-[var(--panel)] border border-[var(--line)] p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-medium text-[var(--text)]">Por tipo de token</h2>
        <span className="text-[11px] text-[var(--faint)]">Distribuição</span>
      </div>

      {total <= 0 ? (
        <div className="flex-1 min-h-[150px] flex items-center justify-center text-[12px] text-[var(--faint)]">
          Sem tokens contabilizados neste período.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5 py-1">
          <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              className="-rotate-90"
              aria-label="Gráfico de rosca por tipo de token"
            >
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="var(--raise)"
                strokeWidth={strokeWidth}
              />
              {arcs.map((arc) =>
                arc.length > 0 ? (
                  <circle
                    key={arc.key}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${arc.length} ${circumference}`}
                    strokeDashoffset={arc.dashOffset}
                    strokeLinecap="butt"
                  />
                ) : null
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span
                className="text-[15px] font-semibold text-[var(--text)] mono leading-tight"
                title={formatTokensFull(total)}
              >
                {formatTokensCompact(total)}
              </span>
              <span className="text-[10px] text-[var(--faint)]">tokens</span>
            </div>
          </div>

          <div className="flex-1 w-full flex flex-col gap-2.5">
            {arcs.map((arc) => (
              <div
                key={arc.key}
                className="flex items-center justify-between gap-3 text-[12.5px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{ backgroundColor: arc.color }}
                  />
                  <span className="text-[var(--text)] truncate">{arc.label}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 mono text-[12px]">
                  <span
                    className="text-[var(--text)]"
                    title={formatTokensFull(arc.value)}
                  >
                    {formatTokensCompact(arc.value)}
                  </span>
                  <span className="text-[var(--faint)] w-[44px] text-right">
                    {formatPercent(arc.sharePercent)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
