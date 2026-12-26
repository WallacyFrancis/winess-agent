import React, { useRef } from 'react'
import type {
  PermissionsSettings as PermissionsSettingsType,
  PermissionsSettingsUpdatePatch
} from '../../types'
import { CommandChips } from './CommandChips'
import { PermissionLevelCard } from './PermissionLevelCard'
import { PermissionSelect } from './PermissionSelect'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { Toggle } from './Toggle'
import {
  applyActionSelectChange,
  applyAddAllowedCommand,
  applyAddBlockedCommand,
  applyPresetSelection,
  applyRemoveCommand,
  PERMISSION_ACTION_ROWS,
  PERMISSION_LEVEL_CARDS
} from './permissionsUtils'

interface PermissionsSettingsProps {
  settings: PermissionsSettingsType
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: PermissionsSettingsUpdatePatch) => void | Promise<void>
}

export const PermissionsSettings: React.FC<PermissionsSettingsProps> = ({
  settings,
  saveState,
  lastSavedAt,
  onUpdate
}) => {
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([])
  const isCustom = settings.level === 'custom'

  const handleCardKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>): void => {
    const count = PERMISSION_LEVEL_CARDS.length
    let nextIndex: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIndex = (index + 1) % count
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIndex = (index - 1 + count) % count
    if (nextIndex === null) return
    e.preventDefault()
    const next = PERMISSION_LEVEL_CARDS[nextIndex].value
    if (next !== settings.level) void onUpdate(applyPresetSelection(next))
    cardRefs.current[nextIndex]?.focus()
  }

  return (
    <>
      <SettingsHeader
        title="Permissões"
        description="O que os agentes podem fazer sozinhos ou com sua confirmação"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Card 1 — Nível padrão */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)] flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Nível padrão</h2>
          {isCustom && (
            <span className="inline-flex items-center h-[20px] px-[8px] rounded-full bg-[var(--field)] border border-[var(--fieldline)] text-[11px] font-medium text-[var(--muted)]">
              Personalizado
            </span>
          )}
        </div>
        <div className="py-[12px] px-[14px]">
          <div
            role="radiogroup"
            aria-label="Nível padrão de permissões"
            className="grid grid-cols-3 gap-[10px]"
          >
            {PERMISSION_LEVEL_CARDS.map((card, index) => {
              const selected = settings.level === card.value
              // Em "Personalizado" nenhum card fica marcado; "Equilibrado" recebe o foco do Tab.
              const tabbable = selected || (isCustom && card.value === 'balanced')
              return (
                <PermissionLevelCard
                  key={card.value}
                  title={card.title}
                  description={card.description}
                  selected={selected}
                  showIcon={card.value === 'always-ask'}
                  tabIndex={tabbable ? 0 : -1}
                  buttonRef={(el) => {
                    cardRefs.current[index] = el
                  }}
                  onSelect={() => {
                    if (!selected) void onUpdate(applyPresetSelection(card.value))
                  }}
                  onKeyDown={(e) => handleCardKeyDown(index, e)}
                />
              )
            })}
          </div>
          <p className="text-[11.5px] text-[var(--faint)] mt-[10px] leading-snug">
            Escolher um nível ajusta as regras abaixo. Você pode personalizar qualquer linha.
          </p>
        </div>
      </section>

      {/* Card 2 — Ações dos agentes */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden divide-y divide-[var(--line)]">
        <h2 className="px-[14px] py-[10px] text-[13px] font-semibold text-[var(--text)]">
          Ações dos agentes
        </h2>
        {PERMISSION_ACTION_ROWS.map((row) => (
          <SettingRow key={row.id} title={row.label} description={row.hint}>
            <PermissionSelect
              value={settings.actions[row.id]}
              ariaLabel={row.label}
              onChange={(value) => {
                if (value !== settings.actions[row.id]) {
                  void onUpdate(applyActionSelectChange(settings, row.id, value))
                }
              }}
            />
          </SettingRow>
        ))}
      </section>

      {/* Card 3 — Limites e comandos */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden divide-y divide-[var(--line)]">
        <h2 className="px-[14px] py-[10px] text-[13px] font-semibold text-[var(--text)]">
          Limites e comandos
        </h2>
        <SettingRow
          title="Restringir à pasta do projeto"
          description="Impede leitura ou edição de arquivos fora do projeto aberto."
        >
          <Toggle
            checked={settings.restrictToProject}
            onChange={(value) => void onUpdate({ restrictToProject: value })}
            ariaLabel="Restringir à pasta do projeto"
          />
        </SettingRow>
        <CommandChips
          tone="neutral"
          title="Comandos sempre permitidos"
          hint="Prefixos executados sem pedir confirmação."
          commands={settings.allowedCommands}
          onAdd={(command) => {
            const result = applyAddAllowedCommand(settings, command)
            if (!result.patch) return { error: result.error }
            void onUpdate(result.patch)
            return { notice: result.notice }
          }}
          onRemove={(command) => void onUpdate(applyRemoveCommand(settings, 'neutral', command))}
        />
        <CommandChips
          tone="danger"
          title="Comandos sempre bloqueados"
          hint="Nunca executados pelos agentes, mesmo no modo Automático."
          commands={settings.blockedCommands}
          onAdd={(command) => {
            const result = applyAddBlockedCommand(settings, command)
            if (!result.patch) return { error: result.error }
            void onUpdate(result.patch)
            return { notice: result.notice }
          }}
          onRemove={(command) => void onUpdate(applyRemoveCommand(settings, 'danger', command))}
        />
      </section>
    </>
  )
}
