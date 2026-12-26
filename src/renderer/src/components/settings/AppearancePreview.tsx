import React from 'react'
import type { AppearanceSettings } from '../../types'
import { accentVars, getCodeFontFamily } from './appearanceUtils'

interface AppearancePreviewProps {
  settings: AppearanceSettings
  resolvedTheme: 'dark' | 'light'
}

export const AppearancePreview: React.FC<AppearancePreviewProps> = ({
  settings,
  resolvedTheme
}) => {
  const vars = accentVars(settings.accent, resolvedTheme)
  const isCompact = settings.density === 'compact'
  const previewCodeFont = getCodeFontFamily(settings.codeFont)
  const previewCodeSize = `${Math.max(10, settings.codeFontSize - 2)}px`

  const previewStyle = {
    '--accent': vars['--accent'],
    '--accent-text': vars['--accent-text'],
    '--accent-soft': vars['--accent-soft'],
    '--code-font': previewCodeFont,
    '--code-font-size': previewCodeSize,
    '--row-h': isCompact ? '26px' : '30px',
    '--row-gap': isCompact ? '1px' : '2px'
  } as React.CSSProperties

  return (
    <div className="py-[12px] px-[14px]">
      <div className="text-[11px] font-medium text-[var(--faint)] mb-[8px] select-none">Prévia</div>

      <div
        data-theme={resolvedTheme}
        data-density={settings.density}
        style={previewStyle}
        className="h-[112px] rounded-[8px] border border-[var(--line)] overflow-hidden flex select-none"
      >
        {/* Mini Sidebar */}
        <div
          className={`w-[72px] shrink-0 bg-[var(--side)] border-r border-[var(--line)] p-[8px] flex flex-col ${
            isCompact ? 'gap-[3px]' : 'gap-[5px]'
          }`}
        >
          <div
            className={`${
              isCompact ? 'h-[12px]' : 'h-[15px]'
            } w-full rounded-[4px] bg-[var(--sel)] px-[5px] flex items-center gap-[4px]`}
          >
            <span className="w-[4px] h-[4px] rounded-full bg-[var(--accent)] shrink-0" />
            <span className="h-[4px] flex-1 rounded-[2px] bg-[var(--text)] opacity-60" />
          </div>
          <div
            className={`${
              isCompact ? 'h-[12px]' : 'h-[15px]'
            } w-full rounded-[4px] px-[5px] flex items-center`}
          >
            <span className="h-[4px] w-[78%] rounded-[2px] bg-[var(--muted)] opacity-35" />
          </div>
          <div
            className={`${
              isCompact ? 'h-[12px]' : 'h-[15px]'
            } w-full rounded-[4px] px-[5px] flex items-center`}
          >
            <span className="h-[4px] w-[62%] rounded-[2px] bg-[var(--muted)] opacity-25" />
          </div>
        </div>

        {/* Mini Área de Chat */}
        <div className="flex-1 min-w-0 bg-[var(--bg)] px-[12px] py-[10px] flex flex-col justify-between">
          <div className="flex justify-end">
            <div className="bg-[var(--bubble)] text-[var(--text)] text-[11px] leading-snug px-[8px] py-[4px] rounded-[8px_8px_2px_8px]">
              Deixe o título maior.
            </div>
          </div>

          <div className="text-[11px] leading-snug text-[var(--text)] flex items-center gap-1 flex-wrap">
            <span>Ajustei o título para</span>
            <code
              className="px-[4px] py-[1px] rounded-[3px] bg-[var(--raise)] text-[var(--accent-text)]"
              style={{ fontFamily: 'var(--code-font)', fontSize: 'var(--code-font-size)' }}
            >
              1.25rem
            </code>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center h-[20px] px-[8px] rounded-[5px] bg-[var(--accent)] text-white text-[10.5px] font-medium">
              Aplicar
            </span>

            <span
              aria-hidden="true"
              className="w-[26px] h-[15px] rounded-full bg-[var(--accent)] relative shrink-0"
            >
              <span className="w-[11px] h-[11px] rounded-full bg-white absolute top-1/2 -translate-y-1/2 right-[2px]" />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
