import { useEffect, useState } from 'react'

/**
 * Live clock hook that ticks at `intervalMs` (default 30s), aligns to minute boundaries,
 * and immediately refreshes on window focus and document visibilitychange.
 */
export function useNow(intervalMs = 30000): number {
  const [now, setNow] = useState<number>(() => Date.now())

  useEffect(() => {
    let intervalId: number | null = null
    let alignTimeoutId: number | null = null

    const update = (): void => {
      setNow(Date.now())
    }

    const startAlignedInterval = (): void => {
      const current = Date.now()
      const msIntoInterval = current % intervalMs
      const delayToNextTick = intervalMs - msIntoInterval

      alignTimeoutId = window.setTimeout(() => {
        update()
        intervalId = window.setInterval(update, intervalMs)
      }, delayToNextTick)
    }

    startAlignedInterval()

    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        update()
      }
    }

    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      if (alignTimeoutId !== null) window.clearTimeout(alignTimeoutId)
      if (intervalId !== null) window.clearInterval(intervalId)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [intervalMs])

  return now
}
