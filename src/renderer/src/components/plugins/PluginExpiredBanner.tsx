import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { PluginRecord } from '../../types'

export interface PluginExpiredBannerProps {
  expiredPlugins: PluginRecord[]
  onReconnect: (plugin: PluginRecord) => void
}

export const PluginExpiredBanner: React.FC<PluginExpiredBannerProps> = ({
  expiredPlugins,
  onReconnect
}) => {
  if (expiredPlugins.length === 0) return null

  const names = expiredPlugins.map((p) => p.name)
  const summaryText =
    expiredPlugins.length === 1
      ? `A autenticação de "${names[0]}" expirou (401/403). Atualize o token para voltar a usar suas ferramentas.`
      : `A autenticação de ${expiredPlugins.length} plugins expirou (401/403): ${names.join(', ')}.`

  return (
    <div
      role="alert"
      className="mx-[28px] mt-[16px] px-[14px] py-[10px] rounded-[10px] bg-[var(--red-soft)] border border-[var(--red)]/30 flex items-center gap-[12px] flex-wrap shrink-0"
    >
      <div className="w-[28px] h-[28px] rounded-[8px] bg-[var(--red)]/15 grid place-items-center text-[var(--red-text)] shrink-0">
        <AlertTriangle className="w-[15px] h-[15px]" />
      </div>

      <div className="flex-1 min-w-[200px]">
        <div className="text-[12.5px] font-medium text-[var(--red-text)] leading-[1.4]">
          Autenticação expirada
        </div>
        <div className="text-[12px] text-[var(--muted)] leading-[1.4] mt-[1px]">
          {summaryText}
        </div>
      </div>

      <div className="flex items-center gap-[6px] flex-wrap shrink-0">
        {expiredPlugins.length === 1 ? (
          <button
            type="button"
            onClick={() => onReconnect(expiredPlugins[0])}
            className="inline-flex items-center gap-[6px] h-[28px] px-[11px] rounded-[7px] text-[12px] font-medium bg-[var(--red)]/20 hover:bg-[var(--red)]/30 text-[var(--red-text)] border border-[var(--red)]/35 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--red)]"
          >
            <RefreshCw className="w-[12px] h-[12px]" />
            <span>Reconectar</span>
          </button>
        ) : (
          expiredPlugins.map((plugin) => (
            <button
              key={plugin.id}
              type="button"
              onClick={() => onReconnect(plugin)}
              className="inline-flex items-center gap-[5px] h-[26px] px-[9px] rounded-[7px] text-[11.5px] font-medium bg-[var(--red)]/20 hover:bg-[var(--red)]/30 text-[var(--red-text)] border border-[var(--red)]/35 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--red)]"
            >
              <RefreshCw className="w-[11px] h-[11px]" />
              <span>Reconectar {plugin.name}</span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
