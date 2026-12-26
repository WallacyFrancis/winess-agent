import { app } from 'electron'
import { trayManager } from '../system/tray'

export type UnreadTarget = { kind: 'session' | 'agent'; id: string }

function toKey(target: UnreadTarget): string {
  return `${target.kind}:${target.id}`
}

class UnreadBadgeManager {
  private readonly items = new Set<string>()
  private badgeEnabled = true

  setEnabled(enabled: boolean): void {
    this.badgeEnabled = enabled
    if (!enabled) {
      this.items.clear()
    }
    this.applyCount()
  }

  addUnread(target: UnreadTarget, enabled: boolean): number {
    this.badgeEnabled = enabled
    if (!enabled) {
      this.items.clear()
      this.applyCount()
      return 0
    }
    if (target.id) {
      this.items.add(toKey(target))
    }
    this.applyCount()
    return this.items.size
  }

  markRead(target: UnreadTarget): number {
    if (!target.id) return this.items.size
    const removed = this.items.delete(toKey(target))
    if (removed) {
      this.applyCount()
    }
    return this.items.size
  }

  clearAll(): number {
    if (this.items.size === 0) return 0
    this.items.clear()
    this.applyCount()
    return 0
  }

  getCount(): number {
    return this.badgeEnabled ? this.items.size : 0
  }

  private applyCount(): void {
    const count = this.getCount()
    try {
      app.setBadgeCount(count)
    } catch {
      // Ambientes Linux sem suporte a badge no launcher ignoram silenciosamente.
    }
    try {
      trayManager.setUnreadCount(count)
    } catch {
      // Tray pode não estar ativa dependendo das configurações gerais.
    }
  }
}

export const unreadBadgeManager = new UnreadBadgeManager()
