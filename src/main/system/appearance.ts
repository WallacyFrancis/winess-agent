import type { BrowserWindow, NativeTheme } from 'electron'
import type {
  AppearanceAccent,
  AppearanceSettings,
  AppearanceTheme
} from '../../renderer/src/types'
import {
  getWindowBackgroundColor,
  getZoomFactorForFontSize,
  resolveTheme
} from '../../shared/settings'

export type NativeThemeLike = Pick<NativeTheme, 'themeSource' | 'shouldUseDarkColors'>

export interface InitialWindowAppearance {
  resolvedTheme: 'dark' | 'light'
  backgroundColor: string
  zoomFactor: number
  accent: AppearanceAccent
}

export type RendererLoadTarget =
  | { kind: 'url'; url: string }
  | { kind: 'file'; filePath: string; query: { theme: 'dark' | 'light'; accent: AppearanceAccent } }

/**
 * Define o `nativeTheme.themeSource` no processo main e retorna o tema resolvido ('dark' | 'light').
 */
export function applyNativeThemeSource(
  theme: AppearanceTheme,
  themeRef: NativeThemeLike
): 'dark' | 'light' {
  themeRef.themeSource = theme
  return resolveTheme(theme, themeRef.shouldUseDarkColors)
}

/**
 * Calcula o estado visual inicial da janela (tema resolvido, cor de fundo anti-flash e fator de zoom).
 */
export function getInitialWindowAppearance(
  settings: AppearanceSettings,
  themeRef: NativeThemeLike
): InitialWindowAppearance {
  const resolvedTheme = applyNativeThemeSource(settings.theme, themeRef)
  return {
    resolvedTheme,
    backgroundColor: getWindowBackgroundColor(resolvedTheme),
    zoomFactor: getZoomFactorForFontSize(settings.fontSize),
    accent: settings.accent
  }
}

/**
 * Aplica tema nativo, cor de fundo da janela e fator de zoom ao vivo em uma BrowserWindow existente.
 */
export function applyWindowAppearance(
  win: BrowserWindow | null,
  settings: AppearanceSettings,
  themeRef: NativeThemeLike
): 'dark' | 'light' {
  const resolvedTheme = applyNativeThemeSource(settings.theme, themeRef)
  if (win && !win.isDestroyed()) {
    win.setBackgroundColor(getWindowBackgroundColor(resolvedTheme))
    win.webContents.setZoomFactor(getZoomFactorForFontSize(settings.fontSize))
  }
  return resolvedTheme
}

/**
 * Monta o alvo de carregamento do renderer com `?theme=<resolvido>&accent=<id>` para bootstrap anti-flash.
 */
export function buildRendererLoadTarget(
  isPackaged: boolean,
  devUrl: string | undefined,
  prodHtmlPath: string,
  resolvedTheme: 'dark' | 'light',
  accent: AppearanceAccent
): RendererLoadTarget {
  if (!isPackaged && devUrl) {
    const url = new URL(devUrl)
    url.searchParams.set('theme', resolvedTheme)
    url.searchParams.set('accent', accent)
    return { kind: 'url', url: url.toString() }
  }
  return {
    kind: 'file',
    filePath: prodHtmlPath,
    query: { theme: resolvedTheme, accent }
  }
}
