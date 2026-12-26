import React, { useRef } from 'react'
import type {
  AppearanceCodeFont,
  AppearanceCodeFontSize,
  AppearanceDensity,
  AppearanceFontSize,
  AppearanceSettings as AppearanceSettingsType,
  AppearanceSettingsUpdatePatch
} from '../../types'
import { InlineSelect } from '../shared/InlineSelect'
import { AccentPicker } from './AccentPicker'
import { AppearancePreview } from './AppearancePreview'
import { Segmented } from './Segmented'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { ThemeCard } from './ThemeCard'
import { Toggle } from './Toggle'
import { APPEARANCE_THEME_OPTIONS, resolveTheme } from './appearanceUtils'

interface AppearanceSettingsProps {
  settings: AppearanceSettingsType
  prefersDark: boolean
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: AppearanceSettingsUpdatePatch) => void | Promise<void>
}

const FONT_SIZE_OPTIONS: ReadonlyArray<{ value: AppearanceFontSize; label: string }> = [
  { value: 'small', label: 'Pequeno' },
  { value: 'default', label: 'Padrão' },
  { value: 'large', label: 'Grande' }
]

const CODE_FONT_OPTIONS = [
  { value: 'jetbrains-mono', label: 'JetBrains Mono' },
  { value: 'system-mono', label: 'Monospace do sistema' }
]

const CODE_FONT_SIZE_OPTIONS = [
  { value: '12', label: '12 px' },
  { value: '13', label: '13 px' },
  { value: '14', label: '14 px' }
]

const DENSITY_OPTIONS: ReadonlyArray<{ value: AppearanceDensity; label: string }> = [
  { value: 'comfortable', label: 'Confortável' },
  { value: 'compact', label: 'Compacta' }
]

export const AppearanceSettings: React.FC<AppearanceSettingsProps> = ({
  settings,
  prefersDark,
  saveState,
  lastSavedAt,
  onUpdate
}) => {
  const themeButtonsRef = useRef<Array<HTMLButtonElement | null>>([])
  const resolvedTheme = resolveTheme(settings.theme, prefersDark)

  const handleThemeKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>): void => {
    const count = APPEARANCE_THEME_OPTIONS.length
    let nextIndex: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % count
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count
    }
    if (nextIndex !== null) {
      e.preventDefault()
      const nextTheme = APPEARANCE_THEME_OPTIONS[nextIndex].value
      if (nextTheme !== settings.theme) {
        void onUpdate({ theme: nextTheme })
      }
      themeButtonsRef.current[nextIndex]?.focus()
    }
  }

  return (
    <>
      <SettingsHeader
        title="Aparência"
        description="Tema, cores e tamanho do texto"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Card 1 — Prévia, Modo e Cor de destaque */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <AppearancePreview settings={settings} resolvedTheme={resolvedTheme} />

        <div className="py-[12px] px-[14px] flex flex-col gap-[10px]">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--text)] leading-snug">Modo</div>
            <div className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">
              Escolha o tema da interface.
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Modo"
            className="flex flex-wrap items-center gap-[14px]"
          >
            {APPEARANCE_THEME_OPTIONS.map((opt, index) => (
              <ThemeCard
                key={opt.value}
                value={opt.value}
                label={opt.label}
                selected={settings.theme === opt.value}
                buttonRef={(el) => {
                  themeButtonsRef.current[index] = el
                }}
                onSelect={(theme) => {
                  if (theme !== settings.theme) {
                    void onUpdate({ theme })
                  }
                }}
                onKeyDown={(e) => handleThemeKeyDown(index, e)}
              />
            ))}
          </div>
        </div>

        <SettingRow title="Cor de destaque" description="Usada em botões, seleção e foco.">
          <AccentPicker
            value={settings.accent}
            resolvedTheme={resolvedTheme}
            onChange={(accent) => void onUpdate({ accent })}
          />
        </SettingRow>
      </section>

      {/* Card 2 — Tipografia e Densidade */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <SettingRow title="Tamanho da fonte" description="Tamanho do texto em toda a interface.">
          <Segmented
            value={settings.fontSize}
            options={FONT_SIZE_OPTIONS}
            ariaLabel="Tamanho da fonte"
            onChange={(fontSize) => void onUpdate({ fontSize })}
          />
        </SettingRow>

        <SettingRow title="Fonte do código" description="Usada em blocos de código e no terminal.">
          <div className="flex items-center gap-2">
            <InlineSelect
              variant="field"
              align="right"
              ariaLabel="Fonte do código"
              value={settings.codeFont}
              options={CODE_FONT_OPTIONS}
              onChange={(val) => {
                if (val === 'jetbrains-mono' || val === 'system-mono') {
                  void onUpdate({ codeFont: val as AppearanceCodeFont })
                }
              }}
            />
            <InlineSelect
              variant="field"
              align="right"
              ariaLabel="Tamanho da fonte do código"
              value={String(settings.codeFontSize)}
              options={CODE_FONT_SIZE_OPTIONS}
              onChange={(val) => {
                const parsed = Number(val)
                if (parsed === 12 || parsed === 13 || parsed === 14) {
                  void onUpdate({ codeFontSize: parsed as AppearanceCodeFontSize })
                }
              }}
            />
          </div>
        </SettingRow>

        <SettingRow
          title="Densidade"
          description="Compacta reduz a altura das linhas na barra lateral e nas listas."
        >
          <Segmented
            value={settings.density}
            options={DENSITY_OPTIONS}
            ariaLabel="Densidade"
            onChange={(density) => void onUpdate({ density })}
          />
        </SettingRow>
      </section>

      {/* Card 3 — Movimento e Abertura */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] divide-y divide-[var(--line)]">
        <SettingRow
          title="Reduzir animações"
          description="Desliga transições e efeitos de movimento."
        >
          <Toggle
            checked={settings.reduceMotion}
            ariaLabel="Reduzir animações"
            onChange={(reduceMotion) => void onUpdate({ reduceMotion })}
          />
        </SettingRow>

        <SettingRow
          title="Abrir com a barra lateral recolhida"
          description="A janela abre só com a área do chat."
        >
          <Toggle
            checked={settings.startSidebarCollapsed}
            ariaLabel="Abrir com a barra lateral recolhida"
            onChange={(startSidebarCollapsed) => void onUpdate({ startSidebarCollapsed })}
          />
        </SettingRow>
      </section>
    </>
  )
}
