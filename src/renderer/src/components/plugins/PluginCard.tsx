import React from 'react'
import { Globe, Laptop, RefreshCw, Settings2, Terminal, Wrench } from 'lucide-react'
import { AgentProfile, MachineIdentity, PluginRecord, PluginStatus, Project } from '../../types'
import {
  getEffectivePluginStatus,
  getPluginEndpointPreview,
  getPluginUsageInfo,
  isPluginUnavailableOnMachine
} from './pluginUtils'

export interface PluginCardProps {
  plugin: PluginRecord
  currentMachine: MachineIdentity | null
  customAgents: AgentProfile[]
  projects: Project[]
  onOpenDetail: (plugin: PluginRecord) => void
  onReconnect: (plugin: PluginRecord) => void
  onConfigureLocal: (plugin: PluginRecord) => void
}

function renderStatusPill(status: PluginStatus): React.ReactNode {
  switch (status) {
    case 'connected':
      return (
        <span className="inline-flex items-center gap-[5px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--green-soft)] text-[var(--green-text)] border border-[var(--green-line)] whitespace-nowrap shrink-0">
          <span className="w-[5.5px] h-[5.5px] rounded-full bg-[var(--green)]" />
          <span>Conectado</span>
        </span>
      )
    case 'expired':
      return (
        <span className="inline-flex items-center gap-[5px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--red-soft)] text-[var(--red-text)] border border-[var(--red)]/30 whitespace-nowrap shrink-0">
          <span className="w-[5.5px] h-[5.5px] rounded-full bg-[var(--red)]" />
          <span>Expirado</span>
        </span>
      )
    case 'error':
      return (
        <span className="inline-flex items-center gap-[5px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--red-soft)] text-[var(--red-text)] border border-[var(--red)]/30 whitespace-nowrap shrink-0">
          <span className="w-[5.5px] h-[5.5px] rounded-full bg-[var(--red)]" />
          <span>Erro</span>
        </span>
      )
    case 'unavailable':
    default:
      return (
        <span className="inline-flex items-center gap-[5px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)] whitespace-nowrap shrink-0">
          <span className="w-[5.5px] h-[5.5px] rounded-full bg-[var(--faint)]" />
          <span>Indisponível nesta máquina</span>
        </span>
      )
  }
}

export const PluginCard: React.FC<PluginCardProps> = ({
  plugin,
  currentMachine,
  customAgents,
  projects,
  onOpenDetail,
  onReconnect,
  onConfigureLocal
}) => {
  const unavailableOnMachine = isPluginUnavailableOnMachine(plugin, currentMachine)
  const effectiveStatus = getEffectivePluginStatus(plugin, currentMachine)
  const usage = getPluginUsageInfo(plugin, customAgents, projects)
  const endpointPreview = getPluginEndpointPreview(plugin)
  const enabledToolsCount = plugin.tools.filter((t) => t.enabled).length
  const totalToolsCount = plugin.tools.length
  const ownerMachineLabel = plugin.machineName?.trim() || 'outra máquina'

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Plugin ${plugin.name}`}
      onClick={() => onOpenDetail(plugin)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpenDetail(plugin)
        }
      }}
      className={`bg-[var(--raise)] border border-[var(--line)] hover:border-[var(--line-strong)] rounded-[12px] pt-[15px] px-[16px] pb-[13px] flex flex-col gap-[10px] min-h-[188px] min-w-0 transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        unavailableOnMachine || !plugin.enabled ? 'opacity-65 hover:opacity-90' : ''
      }`}
    >
      {/* Top Row: Icon + Status Pill */}
      <div className="flex items-start justify-between gap-[10px]">
        <div className="w-[40px] h-[40px] rounded-[10px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[20px] shrink-0 emo">
          {plugin.icon || '🔌'}
        </div>
        <div className="flex flex-col items-end gap-[4px] min-w-0">
          {renderStatusPill(effectiveStatus)}
          {!plugin.enabled && !unavailableOnMachine && (
            <span className="text-[10.5px] text-[var(--faint)]">Desativado</span>
          )}
        </div>
      </div>

      {/* Name + Endpoint */}
      <div className="flex flex-col gap-[2px] min-w-0">
        <div className="text-[14px] font-semibold tracking-[-0.015em] leading-[1.3] text-[var(--text)] truncate">
          {plugin.name}
        </div>
        <div
          title={endpointPreview}
          className="text-[11.5px] font-mono text-[var(--faint)] truncate"
        >
          {endpointPreview}
        </div>
      </div>

      {/* Badges Row: Type + Machine Scope + Tools count */}
      <div className="flex items-center gap-[6px] flex-wrap min-w-0">
        <span className="inline-flex items-center gap-[4px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)] whitespace-nowrap shrink-0">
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

        {unavailableOnMachine && (
          <span
            title={`Configurado apenas para a máquina ${ownerMachineLabel}`}
            className="inline-flex items-center gap-[4px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber-line)] whitespace-nowrap truncate max-w-[160px]"
          >
            <Laptop className="w-[10.5px] h-[10.5px] shrink-0" />
            <span className="truncate">Só {ownerMachineLabel}</span>
          </span>
        )}

        {totalToolsCount > 0 && !unavailableOnMachine && (
          <span className="text-[11px] text-[var(--faint)] whitespace-nowrap">
            {enabledToolsCount}/{totalToolsCount}{' '}
            {totalToolsCount === 1 ? 'ferramenta' : 'ferramentas'}
          </span>
        )}
      </div>

      {/* Error hint when error/expired */}
      {(effectiveStatus === 'error' || effectiveStatus === 'expired') && plugin.lastError && (
        <div
          title={plugin.lastError}
          className="text-[11.5px] text-[var(--red-text)]/90 truncate"
        >
          {plugin.lastError}
        </div>
      )}

      {/* Footer Row: Usage + Actions */}
      <div className="mt-auto pt-[9px] border-t border-[var(--line)] flex items-center gap-[8px] min-h-[28px] min-w-0">
        <span className="text-[11.5px] text-[var(--muted)] truncate flex-1">{usage.label}</span>

        <div className="flex items-center gap-[6px] shrink-0">
          {unavailableOnMachine && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onConfigureLocal(plugin)
              }}
              className="inline-flex items-center gap-[5px] h-[25px] px-[9px] rounded-[6px] text-[11.5px] font-medium bg-[var(--accent-soft)] hover:bg-[var(--accent)]/25 text-[var(--accent-text)] border border-[var(--accent)]/30 transition-colors cursor-pointer"
            >
              <Wrench className="w-[11px] h-[11px]" />
              <span>Configurar aqui</span>
            </button>
          )}

          {!unavailableOnMachine && effectiveStatus === 'expired' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onReconnect(plugin)
              }}
              className="inline-flex items-center gap-[5px] h-[25px] px-[9px] rounded-[6px] text-[11.5px] font-medium bg-[var(--red-soft)] hover:bg-[var(--red)]/25 text-[var(--red-text)] border border-[var(--red)]/30 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-[11px] h-[11px]" />
              <span>Reconectar</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenDetail(plugin)
            }}
            className="inline-flex items-center gap-[4px] h-[25px] px-[9px] rounded-[6px] text-[11.5px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer"
          >
            <Settings2 className="w-[11px] h-[11px] text-[var(--muted)]" />
            <span>Configurar</span>
          </button>
        </div>
      </div>
    </div>
  )
}
