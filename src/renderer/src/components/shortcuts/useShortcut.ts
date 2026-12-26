import React, { createContext, useContext, useEffect, useRef } from 'react'
import { DEFAULT_SHORTCUTS_SETTINGS } from '../../../../shared/settings'
import { ShortcutActionId, ShortcutsSettings } from '../../types'
import {
  canTriggerInEditableTarget,
  isActionDisabledBySingleKeyToggle,
  isEditableTarget,
  matchShortcutEvent,
  resolveEffectiveAccelerator
} from './shortcutsUtils'

export interface ShortcutsContextValue {
  settings: ShortcutsSettings
  isRecording: boolean
}

const ShortcutsContext = createContext<ShortcutsContextValue>({
  settings: DEFAULT_SHORTCUTS_SETTINGS,
  isRecording: false
})

interface ShortcutsProviderProps {
  settings: ShortcutsSettings
  isRecording?: boolean
  children: React.ReactNode
}

export const ShortcutsProvider: React.FC<ShortcutsProviderProps> = ({
  settings,
  isRecording = false,
  children
}) => {
  return React.createElement(
    ShortcutsContext.Provider,
    { value: { settings, isRecording } },
    children
  )
}

export function useShortcutsConfig(): ShortcutsContextValue {
  return useContext(ShortcutsContext)
}

export interface UseShortcutOptions {
  enabled?: boolean
  settingsOverride?: ShortcutsSettings
  isRecordingOverride?: boolean
}

export type ShortcutHandler = (
  event: KeyboardEvent,
  meta: { rangeDigit?: number }
) => void

export function useShortcut(
  actionId: ShortcutActionId,
  handler: ShortcutHandler,
  options?: UseShortcutOptions
): void {
  const ctx = useContext(ShortcutsContext)
  const settings = options?.settingsOverride ?? ctx.settings
  const isRecording = options?.isRecordingOverride ?? ctx.isRecording
  const enabled = options?.enabled ?? true

  const handlerRef = useRef<ShortcutHandler>(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!enabled || isRecording) return

    const effective = resolveEffectiveAccelerator(actionId, settings)
    if (!effective) return

    if (isActionDisabledBySingleKeyToggle(actionId, settings)) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return

      if (isEditableTarget(e.target) && !canTriggerInEditableTarget(e)) {
        return
      }

      const result = matchShortcutEvent(effective, e)
      if (!result.matched) return

      handlerRef.current(e, { rangeDigit: result.rangeDigit })
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [actionId, enabled, isRecording, settings])
}
