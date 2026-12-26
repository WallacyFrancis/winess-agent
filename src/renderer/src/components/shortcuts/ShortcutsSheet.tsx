import React, { useEffect } from 'react'
import { Keyboard, X } from 'lucide-react'
import { ShortcutsSettings } from '../../types'
import { Kbd } from '../settings/Kbd'
import {
  SHORTCUT_ACTIONS,
  SHORTCUT_GROUPS,
  formatAcceleratorTokens,
  isActionDisabledBySingleKeyToggle,
  isShortcutCustomized,
  resolveEffectiveAccelerator
} from './shortcutsUtils'

interface ShortcutsSheetProps {
  open: boolean
  onClose: () => void
  shortcutsSettings: ShortcutsSettings
  globalShortcut: string
}

function renderSheetKeyChips(accelerator: string, customized: boolean): React.ReactNode {
  const tokens = formatAcceleratorTokens(accelerator)
  const kbdClass = customized
    ? 'bg-[var(--accent-soft)] border-[var(--accent-line)] text-[var(--accent-text)]'
    : ''

  return (
    <span className="inline-flex items-center gap-[5px] shrink-0">
      {tokens.map((tok, idx) => {
        if (tok.kind === 'plus') {
          return (
            <span key={`plus-${idx}`} className="text-[11px] text-[var(--faint)] leading-none">
              +
            </span>
          )
        }
        if (tok.kind === 'dash') {
          return (
            <span
              key={`dash-${idx}`}
              className="text-[12px] text-[var(--faint)] leading-none px-[1px]"
            >
              –
            </span>
          )
        }
        return (
          <Kbd key={`key-${idx}`} className={kbdClass}>
            {tok.label}
          </Kbd>
        )
      })}
    </span>
  )
}

export const ShortcutsSheet: React.FC<ShortcutsSheetProps> = ({
  open,
  onClose,
  shortcutsSettings,
  globalShortcut
}) => {
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 grid place-items-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Todos os atalhos"
        className="w-full max-w-[580px] max-h-[82vh] rounded-[12px] bg-[var(--panel)] border border-[var(--line)] shadow-winess-modal flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-[18px] py-[14px] border-b border-[var(--line)] flex items-center gap-[10px] shrink-0">
          <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
            <Keyboard strokeWidth={1.6} className="w-[14px] h-[14px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-semibold text-[var(--text)] leading-snug">
              Atalhos de teclado
            </h2>
            <p className="text-[11.5px] text-[var(--muted)]">
              Combinações ativas no aplicativo e atalho global
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar folha de atalhos"
            className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
          >
            <X strokeWidth={1.6} className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-[18px] py-[16px] flex flex-col gap-[12px] min-h-0">
          {/* Atalho global */}
          <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden shrink-0">
            <div className="px-[14px] py-[8px] border-b border-[var(--line)]">
              <h3 className="text-[12px] font-semibold text-[var(--text)]">Atalho global</h3>
            </div>
            <div className="px-[14px] py-[10px] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                  Mostrar/ocultar Winess
                </div>
                <div className="text-[11.5px] text-[var(--muted)] mt-[1px]">
                  Funciona mesmo com o app em segundo plano
                </div>
              </div>
              {renderSheetKeyChips(globalShortcut, false)}
            </div>
          </section>

          {/* Grupos */}
          {SHORTCUT_GROUPS.map((group) => {
            const actions = SHORTCUT_ACTIONS.filter((a) => a.group === group.id)
            return (
              <section
                key={group.id}
                className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden shrink-0"
              >
                <div className="px-[14px] py-[8px] border-b border-[var(--line)] flex items-center justify-between">
                  <h3 className="text-[12px] font-semibold text-[var(--text)]">{group.label}</h3>
                  {group.id === 'kanban' && !shortcutsSettings.singleKeyKanban && (
                    <span className="text-[11px] text-[var(--faint)]">
                      Atalhos de uma tecla desligados
                    </span>
                  )}
                </div>

                <div className="divide-y divide-[var(--line)]">
                  {actions.map((action) => {
                    const effective = resolveEffectiveAccelerator(action.id, shortcutsSettings)
                    const customized = isShortcutCustomized(action.id, shortcutsSettings)
                    const pausedBySingleKey = isActionDisabledBySingleKeyToggle(
                      action.id,
                      shortcutsSettings
                    )

                    return (
                      <div
                        key={action.id}
                        className={`px-[14px] py-[9px] flex items-center justify-between gap-4 ${
                          pausedBySingleKey ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                            {action.label}
                          </div>
                          {action.hint && (
                            <div className="text-[11.5px] text-[var(--muted)] mt-[1px]">
                              {action.hint}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0">
                          {effective ? (
                            renderSheetKeyChips(effective, customized)
                          ) : (
                            <span className="text-[12px] text-[var(--faint)] italic">
                              Desativado
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>

        {/* Footer */}
        <div className="px-[18px] py-[10px] border-t border-[var(--line)] flex items-center justify-between text-[11.5px] text-[var(--faint)] shrink-0">
          <span>Personalize em Configurações › Atalhos</span>
          <span className="inline-flex items-center gap-[6px]">
            <Kbd>Esc</Kbd>
            <span>para fechar</span>
          </span>
        </div>
      </div>
    </div>
  )
}
