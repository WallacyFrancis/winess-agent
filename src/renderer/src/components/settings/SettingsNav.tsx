import React, { useMemo, useState } from 'react'
import {
  Bell,
  Cpu,
  Database,
  Info,
  Keyboard,
  Lock,
  LucideIcon,
  MessageSquare,
  Search,
  Shield,
  SlidersHorizontal,
  Sun
} from 'lucide-react'
import { SettingsSectionId } from '../../types'
import { filterSettingsNav } from './settingsUtils'
import { getUpdateBadge, PendingUpdate } from '../updates/updateNoticeUtils'

interface SettingsNavProps {
  activeSection: SettingsSectionId
  onSelectSection: (section: SettingsSectionId) => void
  appVersion: string
  pendingUpdate?: PendingUpdate | null
}

const SECTION_ICONS: Record<SettingsSectionId, LucideIcon> = {
  general: SlidersHorizontal,
  appearance: Sun,
  models: Cpu,
  permissions: Shield,
  vault: Lock,
  chat: MessageSquare,
  notifications: Bell,
  shortcuts: Keyboard,
  privacy: Database,
  about: Info
}

export const SettingsNav: React.FC<SettingsNavProps> = ({
  activeSection,
  onSelectSection,
  appVersion,
  pendingUpdate
}) => {
  const [query, setQuery] = useState('')
  const updateBadge = pendingUpdate ? getUpdateBadge(pendingUpdate) : null

  const filteredGroups = useMemo(() => filterSettingsNav(query), [query])

  return (
    <aside className="w-[220px] shrink-0 border-r border-[var(--line)] flex flex-col p-[12px] select-none bg-[var(--bg)]">
      {/* Search Input */}
      <div className="relative mb-[12px]">
        <Search
          strokeWidth={1.6}
          className="w-[14px] h-[14px] text-[var(--faint)] absolute left-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar configuração"
          aria-label="Buscar configuração"
          className="h-[30px] w-full rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] pl-[30px] pr-[10px] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)] transition-colors"
        />
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="Seções de configurações"
        className="flex-1 overflow-y-auto flex flex-col gap-[14px] min-h-0"
      >
        {filteredGroups.length === 0 ? (
          <div className="px-[8px] py-2 text-[12px] text-[var(--faint)]">
            Nenhuma configuração encontrada
          </div>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.id} className="flex flex-col">
              <div className="text-[11.5px] font-medium text-[var(--faint)] px-[8px] mb-[4px]">
                {group.label}
              </div>
              <div className="flex flex-col gap-[var(--row-gap)]">
                {group.items.map((item) => {
                  const Icon = SECTION_ICONS[item.id]
                  const isActive = item.id === activeSection
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSection(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`h-[var(--row-h)] w-full rounded-[7px] px-[8px] flex items-center gap-[8px] text-[13px] transition-colors text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                        isActive
                          ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                          : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon strokeWidth={1.6} className="w-[15px] h-[15px] shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {item.id === 'about' && updateBadge && (
                        <span
                          role="img"
                          aria-label={updateBadge.label}
                          title={updateBadge.label}
                          className={`ml-auto w-[6px] h-[6px] rounded-full shrink-0 ${updateBadge.dotClass}`}
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </nav>

      {/* Footer Version */}
      <div className="pt-[10px] mt-[8px] border-t border-[var(--line)] px-[8px] text-[11.5px] font-mono text-[var(--faint)] truncate">
        {appVersion ? `Winess Agent · v${appVersion}` : 'Winess Agent'}
      </div>
    </aside>
  )
}
