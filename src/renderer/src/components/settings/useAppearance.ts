import { useEffect, useLayoutEffect, useState } from 'react'
import type { AppearanceSettings } from '../../types'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  normalizeAppearanceSettings
} from '../../../../shared/settings'
import { applyAppearance } from './appearanceUtils'

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/**
 * Sincroniza as preferências de aparência no DOM ao longo de todo o ciclo de vida do app:
 * - No boot inicial (antes de `config` carregar), busca `settings.getAppearance()` via IPC.
 * - Após o carregamento, acompanha `configuredAppearance` (incluindo atualizações otimistas e rollbacks).
 * - Escuta mudanças ao vivo do tema do SO via `matchMedia('(prefers-color-scheme: dark)')`.
 */
export function useAppearance(configuredAppearance?: AppearanceSettings): {
  appearance: AppearanceSettings
  prefersDark: boolean
} {
  const [bootAppearance, setBootAppearance] = useState<AppearanceSettings | null>(null)
  const [prefersDark, setPrefersDark] = useState<boolean>(() => getSystemPrefersDark())

  useEffect(() => {
    if (configuredAppearance !== undefined) return
    let cancelled = false

    const loadInitial = async (): Promise<void> => {
      try {
        const loaded = await window.winessAPI?.settings?.getAppearance?.()
        if (!cancelled && loaded) {
          setBootAppearance(normalizeAppearanceSettings(loaded))
        }
      } catch {
        // Fallback silencioso para o bootstrap de query string / defaults
      }
    }

    void loadInitial()
    return () => {
      cancelled = true
    }
  }, [configuredAppearance])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent): void => {
      setPrefersDark(event.matches)
    }

    setPrefersDark(mediaQuery.matches)
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange)
      return () => mediaQuery.removeEventListener('change', handleChange)
    }
    mediaQuery.addListener(handleChange)
    return () => mediaQuery.removeListener(handleChange)
  }, [])

  const effectiveAppearance = configuredAppearance ?? bootAppearance ?? DEFAULT_APPEARANCE_SETTINGS

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    // Evita sobrescrever o tema do bootstrap com defaults antes de getAppearance() ou config resolverem
    if (configuredAppearance === undefined && bootAppearance === null) return
    applyAppearance(document.documentElement, effectiveAppearance, prefersDark)
  }, [configuredAppearance, bootAppearance, effectiveAppearance, prefersDark])

  return {
    appearance: effectiveAppearance,
    prefersDark
  }
}
