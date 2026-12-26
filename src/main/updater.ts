import type { IpcMainInvokeEvent } from 'electron'
import type { UpdaterActionResult, UpdaterState } from '../shared/updater'

export const MAC_SIGNED = false
export const RELEASES_URL = 'https://github.com/WallacyFrancis/winess-agent/releases/latest'
export const STARTUP_CHECK_DELAY_MS = 5000

export const UPDATER_CHANNELS = {
  getState: 'winess:updater-get-state',
  check: 'winess:updater-check',
  download: 'winess:updater-download',
  install: 'winess:updater-install',
  openReleases: 'winess:updater-open-releases',
  status: 'winess:updater-status'
} as const

export interface AutoUpdaterUpdateInfoLike {
  version?: string
  releaseName?: string | null
  releaseNotes?: string | Array<{ version?: string; note?: string | null }> | null
}

export interface AutoUpdaterProgressLike {
  percent?: number
  bytesPerSecond?: number
  transferred?: number
  total?: number
}

export interface AutoUpdaterLike {
  logger?: unknown
  autoDownload?: boolean
  autoInstallOnAppQuit?: boolean
  on(event: 'checking-for-update', listener: () => void): unknown
  on(event: 'update-available', listener: (info: AutoUpdaterUpdateInfoLike) => void): unknown
  on(event: 'update-not-available', listener: (info: AutoUpdaterUpdateInfoLike) => void): unknown
  on(event: 'download-progress', listener: (progress: AutoUpdaterProgressLike) => void): unknown
  on(event: 'update-downloaded', listener: (info: AutoUpdaterUpdateInfoLike) => void): unknown
  on(event: 'error', listener: (err: Error) => void): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export interface UpdaterLoggerLike {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
}

export interface UpdaterServiceDeps {
  isPackaged: boolean
  appVersion: string
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  autoUpdater: AutoUpdaterLike
  openExternal: (url: string) => Promise<void>
  markQuitting: () => void
  onStateChange?: (state: UpdaterState) => void
  logger?: UpdaterLoggerLike
  scheduleImmediate?: (fn: () => void) => void
  now?: () => Date
}

export function isManualOnlyUpdate(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return (platform === 'darwin' && !MAC_SIGNED) || (platform === 'linux' && !env.APPIMAGE)
}

export function normalizeReleaseNotes(
  notes: AutoUpdaterUpdateInfoLike['releaseNotes']
): string | undefined {
  if (!notes) return undefined
  if (typeof notes === 'string') {
    const trimmed = notes.trim()
    return trimmed || undefined
  }
  if (Array.isArray(notes)) {
    const joined = notes
      .map((entry) => (typeof entry?.note === 'string' ? entry.note.trim() : ''))
      .filter(Boolean)
      .join('\n\n')
    return joined || undefined
  }
  return undefined
}

export function formatUpdaterError(err: unknown): string {
  if (!err) return 'Falha ao verificar atualizações.'
  const raw = err instanceof Error ? err.message : String(err)
  const firstLine = raw.split(/\r?\n/)[0]?.trim() || ''
  if (!firstLine) return 'Falha ao verificar atualizações.'
  return firstLine.length > 180 ? `${firstLine.slice(0, 177)}...` : firstLine
}

export class UpdaterService {
  private readonly deps: UpdaterServiceDeps
  private state: UpdaterState

  constructor(deps: UpdaterServiceDeps) {
    this.deps = deps
    const manualOnly = isManualOnlyUpdate(deps.platform, deps.env)
    this.state = {
      status: deps.isPackaged ? 'idle' : 'dev',
      currentVersion: deps.appVersion,
      manualOnly
    }

    if (deps.isPackaged) {
      this.attachAutoUpdaterListeners()
    }
  }

  getState(): UpdaterState {
    return { ...this.state }
  }

  private setState(patch: Partial<UpdaterState>): UpdaterState {
    this.state = {
      ...this.state,
      ...patch
    }
    const snapshot = this.getState()
    this.deps.onStateChange?.(snapshot)
    return snapshot
  }

  private attachAutoUpdaterListeners(): void {
    const { autoUpdater, logger } = this.deps
    const now = this.deps.now ?? (() => new Date())

    autoUpdater.on('checking-for-update', () => {
      this.setState({
        status: 'checking',
        error: undefined
      })
    })

    autoUpdater.on('update-available', (info) => {
      this.setState({
        status: 'available',
        latestVersion: info?.version || undefined,
        releaseName: info?.releaseName ?? undefined,
        releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
        percent: undefined,
        bytesPerSecond: undefined,
        transferred: undefined,
        total: undefined,
        error: undefined,
        checkedAt: now().toISOString()
      })
    })

    autoUpdater.on('update-not-available', (info) => {
      this.setState({
        status: 'none',
        latestVersion: info?.version || this.state.currentVersion,
        releaseName: undefined,
        releaseNotes: undefined,
        percent: undefined,
        bytesPerSecond: undefined,
        transferred: undefined,
        total: undefined,
        error: undefined,
        checkedAt: now().toISOString()
      })
    })

    autoUpdater.on('download-progress', (progress) => {
      const rawPercent = typeof progress?.percent === 'number' ? progress.percent : 0
      const clampedPercent = Math.max(0, Math.min(100, rawPercent))
      this.setState({
        status: 'downloading',
        percent: clampedPercent,
        bytesPerSecond: progress?.bytesPerSecond,
        transferred: progress?.transferred,
        total: progress?.total,
        error: undefined
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      this.setState({
        status: 'ready',
        latestVersion: info?.version || this.state.latestVersion,
        releaseName: info?.releaseName ?? this.state.releaseName,
        releaseNotes: normalizeReleaseNotes(info?.releaseNotes) ?? this.state.releaseNotes,
        percent: 100,
        error: undefined
      })
    })

    autoUpdater.on('error', (err) => {
      logger?.error('[Winess Updater] Auto-updater error:', err)
      this.setState({
        status: 'error',
        error: formatUpdaterError(err)
      })
    })
  }

  async check(): Promise<UpdaterActionResult> {
    if (!this.deps.isPackaged) {
      return { ok: false, error: 'Indisponível em desenvolvimento.' }
    }
    if (this.state.status === 'checking' || this.state.status === 'downloading') {
      return { ok: true }
    }

    this.setState({ status: 'checking', error: undefined })
    try {
      await this.deps.autoUpdater.checkForUpdates()
      return { ok: true }
    } catch (err) {
      this.deps.logger?.error('[Winess Updater] checkForUpdates failed:', err)
      const message = formatUpdaterError(err)
      this.setState({ status: 'error', error: message })
      return { ok: false, error: message }
    }
  }

  async download(): Promise<UpdaterActionResult> {
    if (!this.deps.isPackaged) {
      return { ok: false, error: 'Indisponível em desenvolvimento.' }
    }
    if (this.state.manualOnly) {
      return this.openReleases()
    }
    if (this.state.status === 'downloading' || this.state.status === 'ready') {
      return { ok: true }
    }

    this.setState({ status: 'downloading', percent: 0, error: undefined })
    try {
      await this.deps.autoUpdater.downloadUpdate()
      return { ok: true }
    } catch (err) {
      this.deps.logger?.error('[Winess Updater] downloadUpdate failed:', err)
      const message = formatUpdaterError(err)
      this.setState({ status: 'error', error: message })
      return { ok: false, error: message }
    }
  }

  async install(): Promise<UpdaterActionResult> {
    if (!this.deps.isPackaged) {
      return { ok: false, error: 'Indisponível em desenvolvimento.' }
    }
    if (this.state.status !== 'ready') {
      return { ok: false, error: 'Nenhuma atualização pronta para instalar.' }
    }

    const scheduleImmediate = this.deps.scheduleImmediate ?? ((fn: () => void) => setImmediate(fn))
    this.deps.markQuitting()
    scheduleImmediate(() => {
      this.deps.autoUpdater.quitAndInstall(false, true)
    })
    return { ok: true }
  }

  async openReleases(): Promise<UpdaterActionResult> {
    try {
      await this.deps.openExternal(RELEASES_URL)
      return { ok: true }
    } catch (err) {
      this.deps.logger?.error('[Winess Updater] openReleases failed:', err)
      return { ok: false, error: formatUpdaterError(err) }
    }
  }
}

export interface SetupAutoUpdaterOptions {
  assertAuthorizedMainFrame?: (event: IpcMainInvokeEvent) => void
  markQuitting: () => void
}

export function setupAutoUpdater(options: SetupAutoUpdaterOptions): UpdaterService {
  // Carregamento sob demanda para manter o módulo testável em Node puro sem runtime do Electron.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app, BrowserWindow, ipcMain, shell } = require('electron') as typeof import('electron')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { autoUpdater } = require('electron-updater') as typeof import('electron-updater')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const logModule = require('electron-log/main') as typeof import('electron-log/main')
  const log = (logModule as unknown as { default?: typeof import('electron-log/main') }).default ?? logModule

  log.initialize()
  log.transports.file.level = 'info'

  autoUpdater.logger = log
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  const broadcastState = (state: UpdaterState): void => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(UPDATER_CHANNELS.status, state)
      }
    }
  }

  const service = new UpdaterService({
    isPackaged: app.isPackaged,
    appVersion: app.getVersion(),
    platform: process.platform,
    env: process.env,
    autoUpdater,
    openExternal: (url) => shell.openExternal(url),
    markQuitting: options.markQuitting,
    onStateChange: broadcastState,
    logger: log
  })

  const guard = (event: IpcMainInvokeEvent): void => {
    options.assertAuthorizedMainFrame?.(event)
  }

  ipcMain.handle(UPDATER_CHANNELS.getState, async (event) => {
    guard(event)
    return service.getState()
  })

  ipcMain.handle(UPDATER_CHANNELS.check, async (event) => {
    guard(event)
    return service.check()
  })

  ipcMain.handle(UPDATER_CHANNELS.download, async (event) => {
    guard(event)
    return service.download()
  })

  ipcMain.handle(UPDATER_CHANNELS.install, async (event) => {
    guard(event)
    return service.install()
  })

  ipcMain.handle(UPDATER_CHANNELS.openReleases, async (event) => {
    guard(event)
    return service.openReleases()
  })

  if (app.isPackaged) {
    const timer = setTimeout(() => {
      void service.check().catch((err) => {
        log.error('[Winess Updater] Silent startup check failed:', err)
      })
    }, STARTUP_CHECK_DELAY_MS)
    timer.unref?.()
  }

  return service
}
