import React, { useEffect, useMemo, useState } from 'react'
import {
  GeneralSettings as GeneralSettingsType,
  GeneralSettingsUpdatePatch
} from '../../types'
import { InlineSelect } from '../shared/InlineSelect'
import { Kbd } from './Kbd'
import { Segmented } from './Segmented'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { Toggle } from './Toggle'
import {
  acceleratorToKeys,
  formatHomePath,
  keyEventToAccelerator
} from './settingsUtils'

export type { SettingsSaveState }

interface GeneralSettingsProps {
  settings: GeneralSettingsType
  homeDir: string
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: GeneralSettingsUpdatePatch) => void | Promise<void>
  onPickProjectsDir: () => void | Promise<void>
}

const LANGUAGE_OPTIONS = [{ value: 'pt-BR', label: 'Português (Brasil)' }]

const ON_OPEN_OPTIONS = [
  { value: 'resume', label: 'Retomar última conversa' },
  { value: 'new-chat', label: 'Novo chat' }
] as const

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

const GHOST_BUTTON_CLASS =
  'h-[26px] px-[10px] rounded-[8px] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] border border-[var(--line)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]'

export const GeneralSettings: React.FC<GeneralSettingsProps> = ({
  settings,
  homeDir,
  saveState,
  lastSavedAt,
  onUpdate,
  onPickProjectsDir
}) => {
  const [isCapturingShortcut, setIsCapturingShortcut] = useState(false)
  const [captureHint, setCaptureHint] = useState<string | null>(null)

  const shortcutKeys = useMemo(
    () => acceleratorToKeys(settings.globalShortcut),
    [settings.globalShortcut]
  )

  const displayProjectsDir = useMemo(
    () => formatHomePath(settings.defaultProjectsDir, homeDir),
    [settings.defaultProjectsDir, homeDir]
  )

  useEffect(() => {
    if (!isCapturingShortcut) return

    const handleCaptureKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      const lowerKey = (e.key || '').toLowerCase()
      if (lowerKey === 'escape' || lowerKey === 'esc') {
        setIsCapturingShortcut(false)
        setCaptureHint(null)
        return
      }

      if (MODIFIER_ONLY_KEYS.has(lowerKey)) {
        return
      }

      const accelerator = keyEventToAccelerator(e)
      if (!accelerator) {
        setCaptureHint('Use ao menos 1 modificador')
        return
      }

      setIsCapturingShortcut(false)
      setCaptureHint(null)
      if (accelerator !== settings.globalShortcut) {
        void onUpdate({ globalShortcut: accelerator })
      }
    }

    const handleWindowBlur = (): void => {
      setIsCapturingShortcut(false)
      setCaptureHint(null)
    }

    window.addEventListener('keydown', handleCaptureKeyDown, true)
    window.addEventListener('blur', handleWindowBlur)

    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, true)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [isCapturingShortcut, onUpdate, settings.globalShortcut])

  return (
    <>
      <SettingsHeader
        title="Geral"
        description="Idioma, pastas e comportamento do aplicativo"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Card 1 — Idioma e pastas */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <SettingRow title="Idioma" description="Idioma usado na interface do aplicativo">
          <InlineSelect
            variant="field"
            align="right"
            ariaLabel="Idioma"
            value={settings.language}
            options={LANGUAGE_OPTIONS}
            onChange={(val) => {
              if (val === 'pt-BR') {
                void onUpdate({ language: 'pt-BR' })
              }
            }}
          />
        </SettingRow>

        <SettingRow
          title="Pasta padrão dos projetos"
          description="Pasta sugerida ao adicionar ou criar novos projetos"
        >
          <span
            className="font-mono text-[12px] text-[var(--muted)] truncate max-w-[260px]"
            title={settings.defaultProjectsDir}
          >
            {displayProjectsDir}
          </span>
          <button
            type="button"
            onClick={() => void onPickProjectsDir()}
            className={GHOST_BUTTON_CLASS}
          >
            Alterar
          </button>
        </SettingRow>
      </section>

      {/* Card 2 — Inicialização e janela */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <SettingRow
          title="Abrir o Winess ao iniciar o sistema"
          description="Inicia o aplicativo automaticamente após o login no sistema"
        >
          <Toggle
            checked={settings.openAtLogin}
            ariaLabel="Abrir o Winess ao iniciar o sistema"
            onChange={(checked) => void onUpdate({ openAtLogin: checked })}
          />
        </SettingRow>

        <SettingRow
          title="Iniciar minimizado"
          description="Abre o aplicativo oculto na bandeja ao iniciar com o sistema"
          indent
          disabled={!settings.openAtLogin}
        >
          <Toggle
            checked={settings.startMinimized}
            disabled={!settings.openAtLogin}
            ariaLabel="Iniciar minimizado"
            onChange={(checked) => void onUpdate({ startMinimized: checked })}
          />
        </SettingRow>

        <SettingRow
          title="Ao fechar a janela, manter na bandeja"
          description="Continua em execução em segundo plano ao fechar a janela"
        >
          <Toggle
            checked={settings.closeToTray}
            ariaLabel="Ao fechar a janela, manter na bandeja"
            onChange={(checked) => void onUpdate({ closeToTray: checked })}
          />
        </SettingRow>
      </section>

      {/* Card 3 — Atalho, abertura e encerramento */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <SettingRow
          title="Atalho global para abrir"
          description="Atalho de teclado para trazer o Winess para frente"
        >
          {isCapturingShortcut ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center h-[26px] px-[10px] rounded-[7px] bg-[var(--accent-soft)] border border-[var(--accent)] text-[11.5px] text-[var(--accent-text)] whitespace-nowrap">
                {captureHint || 'Pressione o atalho… (Esc cancela)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsCapturingShortcut(false)
                  setCaptureHint(null)
                }}
                className={GHOST_BUTTON_CLASS}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-[4px]">
                {shortcutKeys.map((keyLabel, idx) => (
                  <Kbd key={`${keyLabel}-${idx}`}>{keyLabel}</Kbd>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setCaptureHint(null)
                  setIsCapturingShortcut(true)
                }}
                className={GHOST_BUTTON_CLASS}
              >
                Alterar
              </button>
            </div>
          )}
        </SettingRow>

        <SettingRow title="Ao abrir" description="Comportamento inicial ao abrir o aplicativo">
          <Segmented
            value={settings.onOpen}
            options={ON_OPEN_OPTIONS}
            ariaLabel="Ao abrir"
            onChange={(nextValue) => void onUpdate({ onOpen: nextValue })}
          />
        </SettingRow>

        <SettingRow
          title="Pedir confirmação ao sair com agentes em execução"
          description="Mostra um aviso antes de encerrar enquanto houver tarefas ativas"
        >
          <Toggle
            checked={settings.confirmQuitWithRunningAgents}
            ariaLabel="Pedir confirmação ao sair com agentes em execução"
            onChange={(checked) => void onUpdate({ confirmQuitWithRunningAgents: checked })}
          />
        </SettingRow>
      </section>
    </>
  )
}
