import { app, Menu, nativeImage, nativeTheme, NativeImage, Tray } from 'electron'
import fs from 'fs'
import { join } from 'path'
import type { GeneralSettings } from '../../renderer/src/types'

export interface TrayCallbacks {
  onOpenWindow: () => void
  onQuit: () => void
}

/**
 * Resolve o caminho do ícone principal da janela (usado também como fallback da bandeja).
 */
export function resolveWindowIconPath(): string {
  const candidates = [
    join(__dirname, '../../build/icon.png'),
    join(__dirname, '../../../build/icon.png'),
    join(process.resourcesPath, 'build/icon.png'),
    join(process.resourcesPath, 'icon.png'),
    join(app.getAppPath(), 'build/icon.png')
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  return candidates[0]
}

/**
 * Resolve o ícone monocromático da bandeja do sistema (16px + @2x 32px),
 * com fallback defensivo para o ícone principal redimensionado para 16x16.
 */
export function getTrayIcon(
  theme: 'light' | 'dark' = nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
  unreadCount = 0
): NativeImage {
  const isMac = process.platform === 'darwin'
  const fileName = isMac || theme === 'light' ? 'tray.png' : 'tray-white.png'
  const candidates = [
    join(__dirname, '../../resources/tray', fileName),
    join(__dirname, '../../../resources/tray', fileName),
    join(process.resourcesPath, 'resources/tray', fileName),
    join(process.resourcesPath, 'tray', fileName),
    join(app.getAppPath(), 'resources/tray', fileName)
  ]

  const resolvedPath = candidates.find((p) => fs.existsSync(p))
  let image = resolvedPath ? nativeImage.createFromPath(resolvedPath) : nativeImage.createEmpty()

  if (image.isEmpty()) {
    const fallbackPath = resolveWindowIconPath()
    if (fs.existsSync(fallbackPath)) {
      const fallbackImage = nativeImage.createFromPath(fallbackPath)
      if (!fallbackImage.isEmpty()) {
        image = fallbackImage.resize({ width: 16, height: 16 })
      }
    }
  }

  if (isMac && !image.isEmpty()) {
    image.setTemplateImage(true)
  } else if (unreadCount > 0 && !image.isEmpty()) {
    image = applyUnreadDotOverlay(image)
  }

  return image
}

function applyUnreadDotOverlay(source: NativeImage): NativeImage {
  try {
    const size = source.getSize()
    if (size.width < 8 || size.height < 8) return source
    const bitmap = Buffer.from(source.toBitmap())
    const dotRadius = Math.max(2, Math.floor(size.width / 6))
    const cx = size.width - dotRadius - 1
    const cy = dotRadius + 1
    for (let y = Math.max(0, cy - dotRadius); y <= Math.min(size.height - 1, cy + dotRadius); y++) {
      for (let x = Math.max(0, cx - dotRadius); x <= Math.min(size.width - 1, cx + dotRadius); x++) {
        const dx = x - cx
        const dy = y - cy
        if (dx * dx + dy * dy <= dotRadius * dotRadius) {
          const offset = (y * size.width + x) * 4
          // BGRA format in Electron NativeImage.toBitmap()
          bitmap[offset] = 0x55
          bitmap[offset + 1] = 0x45
          bitmap[offset + 2] = 0xef
          bitmap[offset + 3] = 0xff
        }
      }
    }
    return nativeImage.createFromBitmap(bitmap, { width: size.width, height: size.height })
  } catch {
    return source
  }
}

export class TrayManager {
  private tray: Tray | null = null
  private callbacks: TrayCallbacks | null = null
  private themeUpdatedHandler: (() => void) | null = null
  private unreadCount = 0

  configure(callbacks: TrayCallbacks): void {
    this.callbacks = callbacks
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.setContextMenu(this.buildContextMenu())
    }
  }

  private buildContextMenu(): Menu {
    return Menu.buildFromTemplate([
      {
        label: 'Abrir Winess',
        click: () => this.callbacks?.onOpenWindow()
      },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => this.callbacks?.onQuit()
      }
    ])
  }

  sync(settings: Pick<GeneralSettings, 'closeToTray' | 'startMinimized'>): void {
    const shouldExist = Boolean(settings.closeToTray || settings.startMinimized)

    if (!shouldExist) {
      this.destroy()
      return
    }

    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.setImage(getTrayIcon(undefined, this.unreadCount))
      this.tray.setContextMenu(this.buildContextMenu())
      return
    }

    const tray = new Tray(getTrayIcon(undefined, this.unreadCount))
    tray.setToolTip(this.formatToolTip())
    tray.setContextMenu(this.buildContextMenu())
    tray.on('click', () => this.callbacks?.onOpenWindow())
    tray.on('double-click', () => this.callbacks?.onOpenWindow())

    this.tray = tray

    if (!this.themeUpdatedHandler) {
      this.themeUpdatedHandler = () => {
        if (this.tray && !this.tray.isDestroyed()) {
          this.tray.setImage(getTrayIcon(undefined, this.unreadCount))
        }
      }
      nativeTheme.on('updated', this.themeUpdatedHandler)
    }
  }

  setUnreadCount(count: number): void {
    const normalized = Math.max(0, Math.floor(count))
    this.unreadCount = normalized
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.setToolTip(this.formatToolTip())
      this.tray.setImage(getTrayIcon(undefined, normalized))
    }
  }

  private formatToolTip(): string {
    if (this.unreadCount <= 0) {
      return 'Winess Agent'
    }
    return this.unreadCount === 1
      ? 'Winess Agent (1 não lida)'
      : `Winess Agent (${this.unreadCount} não lidas)`
  }

  hasTray(): boolean {
    return Boolean(this.tray && !this.tray.isDestroyed())
  }

  destroy(): void {
    if (this.themeUpdatedHandler) {
      nativeTheme.removeListener('updated', this.themeUpdatedHandler)
      this.themeUpdatedHandler = null
    }
    if (this.tray) {
      if (!this.tray.isDestroyed()) {
        this.tray.destroy()
      }
      this.tray = null
    }
  }
}

export const trayManager = new TrayManager()
