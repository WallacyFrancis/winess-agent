import React from 'react'
import { FileJson, Plug, Plus } from 'lucide-react'

export interface PluginEmptyStateProps {
  onAddPlugin: () => void
  onImportJson: () => void
  compact?: boolean
}

export const PluginEmptyState: React.FC<PluginEmptyStateProps> = ({
  onAddPlugin,
  onImportJson,
  compact = false
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--raise)]/50 ${
        compact ? 'py-[32px] px-[24px]' : 'py-[52px] px-[28px]'
      }`}
    >
      <div className="w-[48px] h-[48px] rounded-[12px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[var(--accent-text)] mb-[14px]">
        <Plug className="w-[22px] h-[22px] stroke-[1.6]" />
      </div>

      <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">
        Nenhum plugin conectado ainda
      </h2>

      <p className="text-[12.5px] text-[var(--muted)] max-w-[440px] leading-[1.55] mt-[6px] mb-[18px]">
        Conecte servidores MCP locais ou remotos para dar ferramentas reais aos seus chats,
        agentes, rotinas e cartões do Kanban — com segredos protegidos no cofre do sistema.
      </p>

      <div className="flex items-center justify-center gap-[10px] flex-wrap">
        <button
          type="button"
          onClick={onAddPlugin}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <Plus className="w-[13px] h-[13px]" />
          <span>Adicionar plugin</span>
        </button>

        <button
          type="button"
          onClick={onImportJson}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--hover)] text-[var(--text)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <FileJson className="w-[13px] h-[13px] text-[var(--muted)]" />
          <span>Importar JSON</span>
        </button>
      </div>
    </div>
  )
}
