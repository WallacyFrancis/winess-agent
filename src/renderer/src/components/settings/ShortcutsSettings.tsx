import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, RotateCcw, Search, X } from 'lucide-react'
import {
  DEFAULT_GLOBAL_SHORTCUT,
  SHORTCUT_DEFAULTS,
  canonicalizeShortcutAccelerator
} from '../../../../shared/settings'
import {
  GeneralSettings,
  GeneralSettingsUpdatePatch,
  GlobalShortcutStatus,
  SettingsSectionId,
  ShortcutActionId,
  ShortcutsSettings as ShortcutsSettingsType,
  ShortcutsSettingsUpdatePatch
} from '../../types'
import {
  SHORTCUT_ACTIONS,
  SHORTCUT_GROUPS,
  ShortcutConflict,
  captureShortcutFromEvent,
  findShortcutConflict,
  formatAcceleratorText,
  formatAcceleratorTokens,
  isShortcutCustomized,
  matchesShortcutSearch,
  resolveEffectiveAccelerator
} from '../shortcuts/shortcutsUtils'
import { Kbd } from './Kbd'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { Toggle } from './Toggle'
import { keyEventToAccelerator } from './settingsUtils'

interface ShortcutsSettingsProps {
  settings: ShortcutsSettingsType
  generalSettings: GeneralSettings
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: ShortcutsSettingsUpdatePatch) => void | Promise<void>
  onUpdateGeneral: (patch: GeneralSettingsUpdatePatch) => void | Promise<void>
  onSelectSection: (section: SettingsSectionId) => void
  onRecordingChange?: (recording: boolean) => void
}

type RecordingTarget = 'global' | ShortcutActionId

interface PendingConflictState {
  target: RecordingTarget
  candidateAccelerator: string
  conflict: ShortcutConflict
}

const GHOST_BUTTON_CLASS =
  'h-[26px] px-[10px] rounded-[8px] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]'

const MODIFIER_ONLY_KEYS: ReadonlySet<string> = new Set([
  'control',
  'shift',
  'alt',
  'meta',
  'altgraph',
  'super',
  'os',
  'capslock',
  'numlock',
  'scrolllock'
])

function renderKeyChips(accelerator: string, customized: boolean): React.ReactNode {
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

export const ShortcutsSettings: React.FC<ShortcutsSettingsProps> = ({
  settings,
  generalSettings,
  saveState,
  lastSavedAt,
  onUpdate,
  onUpdateGeneral,
  onSelectSection,
  onRecordingChange
}) => {
  const [searchQuery, setSearchQuery] = useState('')
  const [recordingTarget, setRecordingTarget] = useState<RecordingTarget | null>(null)
  const [captureError, setCaptureError] = useState<string | null>(null)
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null)
  const [globalStatus, setGlobalStatus] = useState<GlobalShortcutStatus>({
    accelerator: generalSettings.globalShortcut,
    registered: true
  })

  const refreshGlobalStatus = useCallback(async (): Promise<void> => {
    try {
      const status = await window.winessAPI.settings.getGlobalShortcutStatus()
      setGlobalStatus(status)
    } catch {
      // ignore status polling failures
    }
  }, [])

  useEffect(() => {
    void refreshGlobalStatus()
  }, [generalSettings.globalShortcut, refreshGlobalStatus])

  useEffect(() => {
    const onFocus = (): void => {
      void refreshGlobalStatus()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshGlobalStatus])

  useEffect(() => {
    onRecordingChange?.(recordingTarget !== null)
    return () => {
      onRecordingChange?.(false)
    }
  }, [recordingTarget, onRecordingChange])

  const stopRecording = useCallback((): void => {
    setRecordingTarget(null)
    setCaptureError(null)
    setPendingConflict(null)
  }, [])

  const startRecording = (target: RecordingTarget): void => {
    setRecordingTarget(target)
    setCaptureError(null)
    setPendingConflict(null)
  }

  useEffect(() => {
    if (!recordingTarget) return

    const handleCaptureKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      if (recordingTarget === 'global') {
        const lowerKey = (e.key || '').toLowerCase()
        if (
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          !e.shiftKey &&
          (lowerKey === 'escape' || lowerKey === 'esc')
        ) {
          stopRecording()
          return
        }
        if (MODIFIER_ONLY_KEYS.has(lowerKey)) {
          return
        }
        const accel = keyEventToAccelerator(e)
        if (!accel) {
          setCaptureError('Use ao menos 1 modificador')
          setPendingConflict(null)
          return
        }
        const canonical = canonicalizeShortcutAccelerator(accel)
        const localConflict = findGlobalVsLocalConflict(canonical, settings)
        if (localConflict) {
          setCaptureError(null)
          setPendingConflict({
            target: 'global',
            candidateAccelerator: canonical,
            conflict: localConflict
          })
          return
        }
        stopRecording()
        if (canonical !== canonicalizeShortcutAccelerator(generalSettings.globalShortcut)) {
          void onUpdateGeneral({ globalShortcut: canonical })
        }
        return
      }

      const captured = captureShortcutFromEvent(recordingTarget, e)
      if (captured.kind === 'ignore') return
      if (captured.kind === 'cancel') {
        stopRecording()
        return
      }
      if (captured.kind === 'disable') {
        stopRecording()
        void onUpdate({ overrides: { [recordingTarget]: null } })
        return
      }
      if (captured.kind === 'invalid') {
        setCaptureError(captured.message)
        setPendingConflict(null)
        return
      }

      const candidate = captured.accelerator
      const currentEffective = resolveEffectiveAccelerator(recordingTarget, settings)
      if (
        currentEffective &&
        canonicalizeShortcutAccelerator(currentEffective) ===
          canonicalizeShortcutAccelerator(candidate)
      ) {
        stopRecording()
        return
      }

      const conflict = findShortcutConflict(
        recordingTarget,
        candidate,
        settings,
        generalSettings.globalShortcut
      )
      if (conflict) {
        setCaptureError(null)
        setPendingConflict({
          target: recordingTarget,
          candidateAccelerator: candidate,
          conflict
        })
        return
      }

      stopRecording()
      void onUpdate({ overrides: { [recordingTarget]: candidate } })
    }

    const handleWindowBlur = (): void => {
      if (!pendingConflict) {
        stopRecording()
      }
    }

    window.addEventListener('keydown', handleCaptureKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [
    recordingTarget,
    pendingConflict,
    settings,
    generalSettings.globalShortcut,
    onUpdate,
    onUpdateGeneral,
    stopRecording
  ])

  const isGlobalCustomized =
    canonicalizeShortcutAccelerator(generalSettings.globalShortcut) !==
    canonicalizeShortcutAccelerator(DEFAULT_GLOBAL_SHORTCUT)

  const hasAnyCustomization = useMemo(() => {
    if (isGlobalCustomized) return true
    if (!settings.singleKeyKanban) return true
    return SHORTCUT_ACTIONS.some((action) => isShortcutCustomized(action.id, settings))
  }, [isGlobalCustomized, settings])

  const handleRestoreAllDefaults = (): void => {
    if (!hasAnyCustomization) return
    stopRecording()
    void onUpdate({
      overrides: { ...SHORTCUT_DEFAULTS },
      singleKeyKanban: true
    })
    if (isGlobalCustomized) {
      void onUpdateGeneral({ globalShortcut: DEFAULT_GLOBAL_SHORTCUT })
    }
  }

  const handleConfirmReplaceConflict = (): void => {
    if (!pendingConflict) return
    const { target, candidateAccelerator, conflict } = pendingConflict
    if (conflict.kind !== 'action') return

    stopRecording()
    if (target === 'global') {
      void onUpdate({ overrides: { [conflict.actionId]: null } })
      void onUpdateGeneral({ globalShortcut: candidateAccelerator })
      return
    }

    void onUpdate({
      overrides: {
        [target]: candidateAccelerator,
        [conflict.actionId]: null
      }
    })
  }

  const showGlobalCard = matchesShortcutSearch(searchQuery, [
    'Atalho global',
    'Mostrar/ocultar Winess',
    'Funciona mesmo com o app em segundo plano',
    formatAcceleratorText(generalSettings.globalShortcut)
  ])

  const filteredGroups = useMemo(() => {
    return SHORTCUT_GROUPS.map((group) => {
      const actions = SHORTCUT_ACTIONS.filter((action) => {
        if (action.group !== group.id) return false
        const effective = resolveEffectiveAccelerator(action.id, settings)
        const keyText = effective ? formatAcceleratorText(effective) : 'Desativado'
        return matchesShortcutSearch(searchQuery, [
          group.label,
          action.label,
          action.hint,
          keyText
        ])
      })
      const showSingleKeyToggle =
        group.id === 'kanban' &&
        (actions.length > 0 ||
          matchesShortcutSearch(searchQuery, [
            'Kanban',
            'Atalhos de uma tecla',
            'Desligue se você esbarra em /, N e E sem querer'
          ]))
      return {
        group,
        actions,
        showSingleKeyToggle
      }
    }).filter((entry) => entry.actions.length > 0 || entry.showSingleKeyToggle)
  }, [searchQuery, settings])

  const renderConflictBanner = (target: RecordingTarget): React.ReactNode => {
    if (!pendingConflict || pendingConflict.target !== target) return null
    const comboText = formatAcceleratorText(pendingConflict.candidateAccelerator)
    const { conflict } = pendingConflict

    return (
      <div className="flex items-center gap-[9px] px-[14px] py-[8px] border-t border-[var(--line)] bg-[var(--amber-soft)] text-[12px] text-[var(--amber)] leading-snug">
        <AlertTriangle strokeWidth={1.6} className="w-[14px] h-[14px] shrink-0" />
        <span className="min-w-0 flex-1">
          {conflict.kind === 'global'
            ? `${comboText} já é usado no atalho global ("${conflict.label}"). Escolha outra combinação.`
            : `${comboText} já é usado em "${conflict.label}". Substituir?`}
        </span>
        <div className="ml-auto flex items-center gap-[6px] shrink-0">
          {conflict.kind === 'action' && (
            <button
              type="button"
              onClick={handleConfirmReplaceConflict}
              className="h-[24px] px-[10px] rounded-[7px] text-[11.5px] font-medium bg-[var(--accent)] text-white hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              Substituir
            </button>
          )}
          <button
            type="button"
            onClick={stopRecording}
            className="h-[24px] px-[8px] rounded-[7px] text-[11.5px] font-medium text-[var(--amber)] opacity-85 hover:opacity-100 hover:bg-[var(--hover)] transition-colors"
          >
            Cancelar
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <SettingsHeader
        title="Atalhos"
        description="Teclas do app e o atalho global do sistema"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Toolbar: busca + restaurar padrões */}
      <div className="flex items-center gap-[10px]">
        <div className="relative w-[280px] shrink-0">
          <Search
            strokeWidth={1.6}
            className="w-[13px] h-[13px] text-[var(--faint)] absolute left-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por ação ou tecla"
            aria-label="Buscar por ação ou tecla"
            className="h-[30px] w-full rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] pl-[30px] pr-[28px] text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca de atalhos"
              className="absolute right-[7px] top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--text)] p-[2px]"
            >
              <X strokeWidth={1.6} className="w-[12px] h-[12px]" />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={!hasAnyCustomization}
          onClick={handleRestoreAllDefaults}
          className={`ml-auto h-[30px] px-[11px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-[6px] border border-[var(--line)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
            hasAnyCustomization
              ? 'bg-[var(--hover)] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer'
              : 'bg-[var(--hover)] text-[var(--faint)] opacity-50 cursor-not-allowed'
          }`}
        >
          <RotateCcw strokeWidth={1.6} className="w-[13px] h-[13px] text-[var(--muted)]" />
          <span>Restaurar padrões</span>
        </button>
      </div>

      {/* Card Atalho global */}
      {showGlobalCard && (
        <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
          <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">Atalho global</h2>
          </div>

          <SettingRow
            title="Mostrar/ocultar Winess"
            description={
              isGlobalCustomized
                ? `Funciona mesmo com o app em segundo plano · Padrão: ${formatAcceleratorText(DEFAULT_GLOBAL_SHORTCUT)}`
                : 'Funciona mesmo com o app em segundo plano'
            }
            className={`py-[10px] ${
              recordingTarget === 'global'
                ? 'shadow-[inset_0_0_0_1px_var(--accent)] bg-[var(--accent-tint)]'
                : ''
            }`}
          >
            {recordingTarget === 'global' ? (
              <div className="flex items-center gap-[10px]">
                <span className="inline-flex items-center gap-[9px] h-[30px] px-[11px] rounded-[7px] border border-dashed border-[var(--accent-focus)] bg-[var(--accent-tint)] text-[12px] text-[var(--accent-text)] whitespace-nowrap">
                  <span className="w-[7px] h-[7px] rounded-full bg-[var(--accent)] shadow-[0_0_0_3px_var(--accent-ring)] shrink-0" />
                  <span>{captureError || 'Pressione a combinação…'}</span>
                  {pendingConflict?.target === 'global' &&
                    renderKeyChips(pendingConflict.candidateAccelerator, false)}
                </span>
                <span className="text-[11.5px] text-[var(--faint)] whitespace-nowrap">
                  Esc cancela
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-[10px]">
                {renderKeyChips(generalSettings.globalShortcut, isGlobalCustomized)}
                <span
                  className={`inline-flex items-center gap-[6px] text-[11.5px] whitespace-nowrap mx-[2px] ${
                    globalStatus.registered ? 'text-[var(--muted)]' : 'text-[var(--amber)]'
                  }`}
                >
                  <span
                    className={`w-[6px] h-[6px] rounded-full shrink-0 ${
                      globalStatus.registered ? 'bg-[var(--green)]' : 'bg-[var(--amber)]'
                    }`}
                  />
                  <span>
                    {globalStatus.registered ? 'Registrado' : 'Em uso por outro app'}
                  </span>
                </span>
                {isGlobalCustomized && (
                  <button
                    type="button"
                    title="Restaurar padrão"
                    aria-label="Restaurar padrão do atalho global"
                    onClick={() => void onUpdateGeneral({ globalShortcut: DEFAULT_GLOBAL_SHORTCUT })}
                    className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors -mr-[4px]"
                  >
                    <RotateCcw strokeWidth={1.6} className="w-[14px] h-[14px]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startRecording('global')}
                  className={GHOST_BUTTON_CLASS}
                >
                  Alterar
                </button>
              </div>
            )}
          </SettingRow>

          {renderConflictBanner('global')}
        </section>
      )}

      {/* Grupos de ações */}
      {!showGlobalCard && filteredGroups.length === 0 ? (
        <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] p-6 text-center">
          <p className="text-[12.5px] text-[var(--muted)]">
            Nenhum atalho encontrado para &ldquo;{searchQuery}&rdquo;.
          </p>
        </section>
      ) : (
        filteredGroups.map(({ group, actions, showSingleKeyToggle }) => (
          <section
            key={group.id}
            className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden"
          >
            <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
              <h2 className="text-[13px] font-semibold text-[var(--text)]">{group.label}</h2>
            </div>

            {group.id === 'chat' && (
              <div className="px-[14px] py-[8px] text-[11.5px] text-[var(--faint)] border-b border-[var(--line)]">
                A tecla de envio é configurada em{' '}
                <button
                  type="button"
                  onClick={() => onSelectSection('chat')}
                  className="text-[var(--accent-text)] font-medium hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded-[3px]"
                >
                  Chat
                </button>
              </div>
            )}

            <div className="divide-y divide-[var(--line)]">
              {actions.map((action) => {
                const effective = resolveEffectiveAccelerator(action.id, settings)
                const customized = isShortcutCustomized(action.id, settings)
                const isRec = recordingTarget === action.id
                const defaultLabel = formatAcceleratorText(action.defaultAccelerator)

                const descriptionNode = (() => {
                  if (action.hint && customized) {
                    return `${action.hint} · Padrão: ${defaultLabel}`
                  }
                  if (customized) {
                    return `Padrão: ${defaultLabel}`
                  }
                  return action.hint
                })()

                return (
                  <React.Fragment key={action.id}>
                    <SettingRow
                      title={
                        <span className="inline-flex items-center">
                          <span>{action.label}</span>
                          {action.isNew && (
                            <span className="inline-flex items-center h-[16px] px-[5px] ml-[6px] rounded-[4px] bg-[var(--hover)] border border-[var(--line)] text-[10px] text-[var(--faint)] font-medium">
                              novo
                            </span>
                          )}
                        </span>
                      }
                      description={descriptionNode}
                      className={`py-[10px] ${
                        isRec
                          ? 'shadow-[inset_0_0_0_1px_var(--accent)] bg-[var(--accent-tint)] relative z-[1]'
                          : ''
                      }`}
                    >
                      {isRec ? (
                        <div className="flex items-center gap-[10px]">
                          <span className="inline-flex items-center gap-[9px] h-[30px] px-[11px] rounded-[7px] border border-dashed border-[var(--accent-focus)] bg-[var(--accent-tint)] text-[12px] text-[var(--accent-text)] whitespace-nowrap">
                            <span className="w-[7px] h-[7px] rounded-full bg-[var(--accent)] shadow-[0_0_0_3px_var(--accent-ring)] shrink-0" />
                            <span>{captureError || 'Pressione a combinação…'}</span>
                            {pendingConflict?.target === action.id &&
                              renderKeyChips(pendingConflict.candidateAccelerator, false)}
                          </span>
                          <span className="text-[11.5px] text-[var(--faint)] whitespace-nowrap">
                            Esc cancela · Backspace desativa
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-[10px]">
                          {effective ? (
                            renderKeyChips(effective, customized)
                          ) : (
                            <span className="text-[12px] text-[var(--faint)] italic">
                              Desativado
                            </span>
                          )}
                          {customized && (
                            <button
                              type="button"
                              title="Restaurar padrão"
                              aria-label={`Restaurar padrão de ${action.label}`}
                              onClick={() =>
                                void onUpdate({
                                  overrides: { [action.id]: action.defaultAccelerator }
                                })
                              }
                              className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors -mr-[4px]"
                            >
                              <RotateCcw strokeWidth={1.6} className="w-[14px] h-[14px]" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startRecording(action.id)}
                            className={GHOST_BUTTON_CLASS}
                          >
                            Alterar
                          </button>
                        </div>
                      )}
                    </SettingRow>

                    {renderConflictBanner(action.id)}
                  </React.Fragment>
                )
              })}

              {showSingleKeyToggle && (
                <SettingRow
                  title="Atalhos de uma tecla"
                  description="Desligue se você esbarra em /, N e E sem querer"
                >
                  <Toggle
                    checked={settings.singleKeyKanban}
                    ariaLabel="Atalhos de uma tecla"
                    onChange={(checked) => void onUpdate({ singleKeyKanban: checked })}
                  />
                </SettingRow>
              )}
            </div>
          </section>
        ))
      )}
    </>
  )
}

function findGlobalVsLocalConflict(
  candidateAccelerator: string,
  settings: ShortcutsSettingsType
): ShortcutConflict | null {
  for (const action of SHORTCUT_ACTIONS) {
    const effective = resolveEffectiveAccelerator(action.id, settings)
    if (!effective) continue
    const conflict = findShortcutConflict(action.id, candidateAccelerator, settings)
    if (conflict) return conflict
    // If candidate matches this specific action directly:
    if (
      canonicalizeShortcutAccelerator(effective) ===
      canonicalizeShortcutAccelerator(candidateAccelerator)
    ) {
      return {
        kind: 'action',
        actionId: action.id,
        label: action.label,
        accelerator: effective
      }
    }
  }
  return null
}
