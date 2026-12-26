import React from 'react'
import { Check } from 'lucide-react'
import type { CatalogPreset } from '../../../../shared/pluginCatalog'

export interface PluginCatalogCardProps {
  preset: CatalogPreset
  added: boolean
  onSelect: () => void
}

function credentialLabel(preset: CatalogPreset): string {
  if (preset.fields.some((f) => f.kind === 'secret')) return 'Requer token'
  if (preset.fields.some((f) => f.kind === 'folder')) return 'Requer pasta'
  return 'Sem credenciais'
}

export const PluginCatalogCard: React.FC<PluginCatalogCardProps> = ({
  preset,
  added,
  onSelect
}) => (
  <button
    type="button"
    onClick={onSelect}
    aria-label={
      added ? `${preset.name} já adicionado, abrir detalhes` : `Configurar ${preset.name}`
    }
    className="bg-[var(--raise)] border border-[var(--line)] rounded-[12px] p-[14px] flex items-start gap-[12px] text-left hover:bg-[var(--hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
  >
    <span className="w-[38px] h-[38px] rounded-[9px] bg-[var(--sel)] border border-[var(--line)] grid place-items-center text-[18px] shrink-0 emo">
      {preset.icon}
    </span>
    <span className="flex flex-col gap-[3px] min-w-0 flex-1">
      <span className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] font-semibold text-[var(--text)] truncate">{preset.name}</span>
        {added ? (
          <span className="inline-flex items-center gap-[3px] text-[10.5px] text-[var(--accent)] whitespace-nowrap shrink-0">
            <Check className="w-[11px] h-[11px]" />
            Adicionado
          </span>
        ) : (
          <span className="text-[10px] px-[6px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] border border-[var(--line)] whitespace-nowrap shrink-0">
            {preset.type === 'stdio' || preset.localOnly ? 'Local' : 'Remoto'}
          </span>
        )}
      </span>
      <span className="text-[10.5px] uppercase tracking-[0.04em] text-[var(--faint)]">
        {preset.category}
      </span>
      <span className="text-[11.5px] text-[var(--muted)] leading-[1.4]">{preset.description}</span>
      <span className="text-[11px] text-[var(--faint)]">{credentialLabel(preset)}</span>
    </span>
  </button>
)
