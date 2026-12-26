import { BrowserWindow, Notification } from 'electron'
import type { NotificationClickTarget, NotificationTestResult } from '../../renderer/src/types'
import { storageManager } from '../storage'
import { resolveWindowIconPath } from '../system/tray'
import { vaultService } from '../vault/service'
import { unreadBadgeManager } from './badge'
import {
  formatNotificationContent,
  isPaused,
  NotificationDecision,
  NotificationEventInput,
  shouldNotify
} from './rules'

const MAX_RETAINED_NOTIFICATIONS = 25

class NotificationService {
  private getMainWindow: (() => BrowserWindow | null) | null = null
  private onFocusMainWindow: (() => void) | null = null
  private readonly activeNotifications = new Set<Notification>()

  configure(options: {
    getMainWindow: () => BrowserWindow | null
    onFocusMainWindow: () => void
  }): void {
    this.getMainWindow = options.getMainWindow
    this.onFocusMainWindow = options.onFocusMainWindow
    try {
      const settings = storageManager.getNotificationsSettings()
      unreadBadgeManager.setEnabled(settings.unreadBadge)
    } catch {
      // Config pode ainda não existir no primeiro boot.
    }
  }

  isWindowInBackground(): boolean {
    const win = this.getMainWindow?.()
    if (!win || win.isDestroyed()) {
      return true
    }
    return !win.isVisible() || win.isMinimized() || !win.isFocused()
  }

  markTargetRead(target: { kind: 'session' | 'agent'; id: string }): void {
    unreadBadgeManager.markRead(target)
  }

  syncBadgePreference(enabled: boolean): void {
    unreadBadgeManager.setEnabled(enabled)
  }

  notifyEvent(
    event: NotificationEventInput,
    target?: NotificationClickTarget
  ): NotificationDecision {
    let settings
    try {
      settings = storageManager.getNotificationsSettings()
    } catch {
      return { notify: false, reason: 'unavailable' }
    }

    // Se a pausa temporária expirou, limpa o estado persistido de forma silenciosa.
    if (
      (settings.pauseMode === '1h' || settings.pauseMode === 'tomorrow') &&
      !isPaused(settings)
    ) {
      try {
        settings = storageManager.updateNotificationsSettings({
          pauseMode: 'none',
          pausedUntil: null
        })
      } catch {
        settings = { ...settings, pauseMode: 'none' as const, pausedUntil: null }
      }
    }

    const decision = shouldNotify(settings, event, {
      isInBackground: this.isWindowInBackground()
    })

    if (!decision.notify) {
      return decision
    }

    // Cartões do Kanban não entram no contador de não lidos.
    const badgeTarget =
      target && target.kind !== 'kanbanCard'
        ? {
            kind: target.kind,
            id: target.kind === 'session' ? target.sessionId : target.agentId
          }
        : null

    if (settings.unreadBadge && badgeTarget) {
      unreadBadgeManager.addUnread(badgeTarget, true)
    }

    if (!Notification?.isSupported?.()) {
      return { notify: false, reason: 'unsupported' }
    }

    let knownSecrets: string[] = []
    try {
      knownSecrets = vaultService.getKnownSecretValues()
    } catch {
      knownSecrets = []
    }

    const { title, body } = formatNotificationContent(event, settings.showPreview, knownSecrets)
    this.dispatchNativeNotification({
      title,
      body,
      silent: !settings.sound,
      onClick: () => {
        this.onFocusMainWindow?.()
        if (badgeTarget) {
          unreadBadgeManager.markRead(badgeTarget)
        }
        if (settings.clickOpensTarget && target) {
          const win = this.getMainWindow?.()
          if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
            win.webContents.send('winess:notification-clicked', target)
          }
        }
      }
    })

    return decision
  }

  sendTestNotification(): NotificationTestResult {
    const settings = storageManager.getNotificationsSettings()
    if (!settings.enabled) {
      return {
        ok: false,
        reason: 'Ative as notificações do sistema para enviar um teste.'
      }
    }
    if (!Notification?.isSupported?.()) {
      return {
        ok: false,
        reason: 'Notificações nativas não são suportadas neste sistema.'
      }
    }

    let knownSecrets: string[] = []
    try {
      knownSecrets = vaultService.getKnownSecretValues()
    } catch {
      knownSecrets = []
    }

    const { title, body } = formatNotificationContent(
      {
        kind: 'chat_completed',
        agentName: 'Codex',
        contextLabel: 'proj-a',
        previewText: 'Use este comando no terminal do projeto…'
      },
      settings.showPreview,
      knownSecrets
    )

    this.dispatchNativeNotification({
      title,
      body,
      silent: !settings.sound,
      onClick: () => {
        this.onFocusMainWindow?.()
      }
    })

    return { ok: true }
  }

  private dispatchNativeNotification(options: {
    title: string
    body: string
    silent: boolean
    onClick: () => void
  }): void {
    const notification = new Notification({
      title: options.title,
      body: options.body,
      silent: options.silent,
      icon: resolveWindowIconPath()
    })

    if (this.activeNotifications.size >= MAX_RETAINED_NOTIFICATIONS) {
      const oldest = this.activeNotifications.values().next().value
      if (oldest) {
        this.activeNotifications.delete(oldest)
      }
    }
    this.activeNotifications.add(notification)

    const release = (): void => {
      this.activeNotifications.delete(notification)
    }

    notification.once('close', release)
    notification.once('click', () => {
      release()
      options.onClick()
    })

    notification.show()
  }
}

export const notificationService = new NotificationService()
