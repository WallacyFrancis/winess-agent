import { useCallback, useEffect, useState } from 'react'
import {
  isNoticeDismissed,
  nextPendingUpdate,
  parseDismissal,
  PendingUpdate,
  subscribeUpdaterStatus,
  UpdateDismissal
} from './updateNoticeUtils'

const DISMISSED_KEY = 'winess:update-dismissed'

function readDismissal(): UpdateDismissal | null {
  try {
    return parseDismissal(window.localStorage.getItem(DISMISSED_KEY))
  } catch {
    return null
  }
}

export interface UpdateNotice {
  /** Atualização pendente, independentemente da dispensa (alimenta os badges). */
  pending: PendingUpdate | null
  dismissed: boolean
  dismiss: () => void
}

export function useUpdateNotice(): UpdateNotice {
  const [pending, setPending] = useState<PendingUpdate | null>(null)
  const [dismissal, setDismissal] = useState<UpdateDismissal | null>(readDismissal)

  useEffect(
    () =>
      subscribeUpdaterStatus(window.winessAPI.updater, (state) => {
        setPending((prev) => nextPendingUpdate(prev, state))
      }),
    []
  )

  const dismiss = useCallback((): void => {
    if (!pending) return
    const next: UpdateDismissal = { version: pending.version, stage: pending.stage }
    setDismissal(next)
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    } catch {
      // ignore
    }
  }, [pending])

  return {
    pending,
    dismissed: pending ? isNoticeDismissed(pending, dismissal) : false,
    dismiss
  }
}
