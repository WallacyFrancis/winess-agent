import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  net,
  nativeTheme,
  clipboard,
  session
} from 'electron'
import { randomUUID } from 'crypto'
import fs from 'fs'
import { basename, join } from 'path'
import os from 'os'
import { pathToFileURL } from 'url'
import { installDesktop, getDesktopFilePath } from '../../scripts/lib/desktop-install.mjs'
import {
  AgentId,
  AgentKnowledgeItem,
  AgentProfile,
  AgentRunRecord,
  AgentRunStreamEvent,
  ChatSession,
  GeneralSettings,
  KanbanBoard,
  LibraryFileItem,
  LibraryPickAndUploadResult,
  LibraryUpdatePayload,
  LibraryUploadMeta,
  Project,
  ProjectWorkspaceState,
  RoutingMode,
  SendPromptPayload,
  SkillImportDetectPayload,
  SkillImportExecutePayload,
  SkillSavePayload,
  StreamEvent,
  WinessConfig
} from '../renderer/src/types'
import { isActiveAgentId } from '../shared/agents'
import {
  storageManager,
  CONFIG_PATH,
  MEMORY_PATH,
  WINESS_DIR,
  normalizeGeneralSettings,
  resolveDefaultProjectsDir
} from './storage'
import {
  getWindowBackgroundColor,
  getZoomFactorForFontSize,
  resolveTheme,
  validateAppearanceSettingsPatch,
  validateGeneralSettingsPatch,
  validateModelsSettingsPatch
} from '../shared/settings'
import {
  applyWindowAppearance,
  buildRendererLoadTarget,
  getInitialWindowAppearance
} from './system/appearance'
import { applyAutostart } from './system/autostart'
import { detectUserDisplayName } from './system/userName'
import { validateUserDisplayName } from '../shared/userProfile'
import { getTrayIcon, resolveWindowIconPath, trayManager } from './system/tray'
import { notificationService } from './notifications'
import { shortcutManager } from './system/shortcut'
import { getRunningAgentsCount, quitGuard, shutdownRunningAgents } from './system/quitGuard'
import { scanLocalAgents, AGENT_CATALOG } from './scanner'
import { agentRunner } from './runner'
import { agentStorage } from './agents/storage'
import { modelDiscoveryService } from './agents/models'
import { agentExecutionService } from './agents/executor'
import { agentScheduler, computeNextRunAt } from './agents/scheduler'
import { skillStorage } from './skills/storage'
import { detectSkillImport, executeSkillImport } from './skills/importer'
import {
  fsWatcherManager,
  listProjectDirectory,
  openProjectFileInEditor,
  readProjectFile,
  resolveSafePath
} from './fs'
import { libraryStorage, LIBRARY_FILES_DIR } from './library/storage'
import { registerPluginIpcHandlers } from './plugins/ipc'
import { pluginBridgeServer } from './plugins/bridge-server'
import { pluginStorage } from './plugins/storage'
import { pluginRunRegistry } from './plugins/run-registry'
import { usageStore } from './usage/store'
import { registerUsageIpcHandlers } from './usage/ipc'
import { registerVaultIpcHandlers } from './vault/ipc'
import { vaultService } from './vault'
import { PrivacyService } from './privacy'
import { AboutService } from './about'
import { setupAutoUpdater, type UpdaterService } from './updater'
import { kanbanChangesService } from './kanban/changes'
import { createKanbanReminderStore, KanbanReminderScheduler } from './kanban/reminders'
import { BROWSER_PARTITION, isAllowedBrowserUrl } from '../shared/workspaceBrowser'
import { WorkspaceTerminalService } from './terminal/service'

const workspaceTerminalService = new WorkspaceTerminalService()
import {
  buildExportFileName,
  normalizePrivacyExportOptions,
  PrivacyExportResult
} from '../shared/privacy'

let mainWindow: BrowserWindow | null = null
let pendingStartHidden = false
let updaterService: UpdaterService | null = null

export { getTrayIcon }

const PICKED_LIBRARY_TOKEN_TTL_MS = 5 * 60 * 1000
interface PickedLibraryTokenEntry {
  filePath: string
  expiresAt: number
}
// Session-scoped allowlist mapping opaque dialog tokens to native-picked file paths.
// Tokens are single-use, expire after 5 minutes, and are cleared when the window closes.
// Renderer never sends arbitrary filesystem paths to main.
const pickedLibraryTokens = new Map<string, PickedLibraryTokenEntry>()

function pruneExpiredPickedLibraryTokens(now = Date.now()): void {
  for (const [token, entry] of pickedLibraryTokens.entries()) {
    if (entry.expiresAt <= now) {
      pickedLibraryTokens.delete(token)
    }
  }
}

function clearPickedLibraryTokens(): void {
  pickedLibraryTokens.clear()
}

// Set product display name and Linux desktop mapping before ready.
// Verification on Ubuntu GNOME Wayland:
// 1. Native Wayland (`WAYLAND_DEBUG=1 electron --ozone-platform=wayland ...`):
//    `app.setDesktopName('winess-agent.desktop')` (plus `"desktopName": "winess-agent.desktop"` in package.json)
//    causes Chromium/Ozone Wayland to emit `xdg_toplevel.set_app_id("winess-agent")`.
// 2. X11 / XWayland (`xprop -id <window_xid> WM_CLASS`):
//    Electron derives X11 `WM_CLASS` from `app.getName()` at BrowserWindow construction time.
//    Temporarily setting `app.setName('winess-agent')` around `new BrowserWindow(...)` and restoring
//    `app.setName('Winess Agent')` immediately after produces `WM_CLASS(STRING) = "winess-agent", "winess-agent"`,
//    which matches `StartupWMClass=winess-agent` in `winess-agent.desktop`.
app.setName('Winess Agent')
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox')
  const linuxApp = app as Electron.App & { setDesktopName?: (desktopName: string) => void }
  linuxApp.setDesktopName?.('winess-agent.desktop')
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'winess-lib',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

function shouldStartHidden(): boolean {
  if (process.argv.includes('--hidden')) {
    return true
  }
  if (process.platform === 'darwin') {
    try {
      return Boolean(app.getLoginItemSettings().wasOpenedAsHidden)
    } catch {
      return false
    }
  }
  return false
}

function applySystemAutostart(
  settings: Pick<GeneralSettings, 'openAtLogin' | 'startMinimized'>
): void {
  applyAutostart(settings, {
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    setLoginItemSettings: (loginSettings) => app.setLoginItemSettings(loginSettings)
  })
}

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow({ showOnReady: true })
    return
  }

  if (pendingStartHidden) {
    pendingStartHidden = false
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show()
  }
  mainWindow.moveTop?.()
  mainWindow.focus()

  if (process.platform === 'darwin') {
    app.focus({ steal: true })
  }
}

function createWindow(options?: { showOnReady?: boolean }): void {
  const showOnReady = options?.showOnReady ?? true
  pendingStartHidden = !showOnReady

  const appearance = storageManager.getAppearanceSettings()
  const initialAppearance = getInitialWindowAppearance(appearance, nativeTheme)

  if (process.platform === 'linux') {
    app.setName('winess-agent')
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Winess Agent — Multi-Agent Development Harness',
    icon: resolveWindowIconPath(),
    backgroundColor: initialAppearance.backgroundColor,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })

  const browserSession = session.fromPartition(BROWSER_PARTITION)
  browserSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  browserSession.setPermissionCheckHandler(() => false)

  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload
    delete (webPreferences as unknown as Record<string, unknown>).preloadURL
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInWorker = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true
    webPreferences.allowRunningInsecureContent = false
    webPreferences.experimentalFeatures = false
    webPreferences.partition = BROWSER_PARTITION

    if (params.src && params.src !== 'about:blank' && !isAllowedBrowserUrl(params.src)) {
      event.preventDefault()
    }
  })

  if (process.platform === 'linux') {
    app.setName('Winess Agent')
  }

  mainWindow.webContents.setZoomFactor(initialAppearance.zoomFactor)
  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const currentAppearance = storageManager.getAppearanceSettings()
    mainWindow.webContents.setZoomFactor(getZoomFactorForFontSize(currentAppearance.fontSize))
  })

  mainWindow.on('ready-to-show', () => {
    if (!pendingStartHidden) {
      mainWindow?.show()
    }
  })

  mainWindow.on('close', (event) => {
    if (quitGuard.isQuitting()) {
      return
    }
    const general = storageManager.getGeneralSettings()
    if (general.closeToTray) {
      event.preventDefault()
      mainWindow?.hide()
      return
    }
    if (process.platform !== 'darwin' && quitGuard.shouldPromptBeforeClose()) {
      event.preventDefault()
      app.quit()
    }
  })

  mainWindow.on('closed', () => {
    pendingStartHidden = false
    clearPickedLibraryTokens()
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isAllowedBrowserUrl(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  const loadTarget = buildRendererLoadTarget(
    app.isPackaged,
    process.env['ELECTRON_RENDERER_URL'],
    join(__dirname, '../renderer/index.html'),
    initialAppearance.resolvedTheme,
    initialAppearance.accent
  )
  if (loadTarget.kind === 'url') {
    mainWindow.loadURL(loadTarget.url)
  } else {
    mainWindow.loadFile(loadTarget.filePath, { query: loadTarget.query })
  }
}

function assertAuthorizedMainFrame(event: Electron.IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error('Origem IPC não autorizada.')
  }

  const frame = event.senderFrame
  if (!frame || frame !== mainWindow.webContents.mainFrame) {
    throw new Error('Frame IPC não autorizado.')
  }

  let frameUrl: URL
  try {
    frameUrl = new URL(frame.url)
  } catch {
    throw new Error('URL de frame IPC inválida.')
  }

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    const devOrigin = new URL(process.env['ELECTRON_RENDERER_URL']).origin
    if (frameUrl.origin === devOrigin) {
      return
    }
  }

  const expectedFileUrl = pathToFileURL(join(__dirname, '../renderer/index.html'))
  if (frameUrl.protocol === 'file:' && frameUrl.pathname === expectedFileUrl.pathname) {
    return
  }

  throw new Error('Origem IPC não autorizada.')
}

function resolveProjectsDialogDefaultPath(): string {
  const configuredDir = storageManager.getGeneralSettings().defaultProjectsDir
  if (configuredDir) {
    try {
      if (fs.existsSync(configuredDir) && fs.statSync(configuredDir).isDirectory()) {
        return configuredDir
      }
    } catch {
      // Fallback when configured directory cannot be inspected
    }
  }
  return resolveDefaultProjectsDir()
}

function registerIpcHandlers(): void {
  ipcMain.handle('winess:check-setup', async () => {
    const hasConfig = storageManager.hasConfig()
    const config = storageManager.getConfig()
    const agents = await agentRunner.refreshAgents()
    return {
      isConfigured: hasConfig && config !== null,
      config,
      agents,
      paths: {
        configPath: CONFIG_PATH,
        memoryPath: MEMORY_PATH
      },
      appVersion: app.getVersion(),
      suggestedUserName: detectUserDisplayName()
    }
  })

  ipcMain.handle('winess:set-user-display-name', async (event, name: string) => {
    assertAuthorizedMainFrame(event)
    return storageManager.updateUserDisplayName(name)
  })

  ipcMain.handle('winess:settings-get', async () => {
    return storageManager.getGeneralSettings()
  })

  ipcMain.handle('winess:settings-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    const validatedPatch = validateGeneralSettingsPatch(patch, { forbidProjectsDir: true })
    const config = storageManager.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeGeneralSettings(config.general)
    const candidate = normalizeGeneralSettings({ ...current, ...validatedPatch })
    const previousShortcut = shortcutManager.getRegisteredAccelerator()

    if ('globalShortcut' in validatedPatch) {
      shortcutManager.apply(candidate.globalShortcut, showAndFocusMainWindow)
    }

    try {
      if ('openAtLogin' in validatedPatch || 'startMinimized' in validatedPatch) {
        applySystemAutostart(candidate)
      }
      const saved = storageManager.updateGeneralSettings(validatedPatch, {
        forbidProjectsDir: true
      })
      if ('closeToTray' in validatedPatch || 'startMinimized' in validatedPatch) {
        try {
          trayManager.sync(saved)
        } catch (trayErr) {
          console.warn('[Winess Tray] Falha ao sincronizar bandeja:', trayErr)
        }
      }
      return saved
    } catch (err) {
      if (
        'globalShortcut' in validatedPatch &&
        previousShortcut &&
        previousShortcut !== candidate.globalShortcut
      ) {
        try {
          shortcutManager.apply(previousShortcut, showAndFocusMainWindow)
        } catch (rollbackErr) {
          console.warn('[Winess Shortcut] Falha ao reverter atalho após erro:', rollbackErr)
        }
      }
      throw err
    }
  })

  ipcMain.handle('winess:settings-pick-projects-dir', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar pasta padrão dos projetos',
      defaultPath: resolveProjectsDialogDefaultPath(),
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    const chosenPath = result.filePaths[0]
    const realPath = fs.realpathSync(chosenPath)
    const stat = fs.statSync(realPath)
    if (!stat.isDirectory()) {
      throw new Error(`The specified path is not a directory: ${chosenPath}`)
    }
    fs.accessSync(realPath, fs.constants.R_OK)
    return storageManager.updateGeneralSettings({ defaultProjectsDir: realPath })
  })

  ipcMain.handle('winess:settings-appearance-get', async () => {
    return storageManager.getAppearanceSettings()
  })

  ipcMain.handle('winess:settings-appearance-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    const validatedPatch = validateAppearanceSettingsPatch(patch)
    const saved = storageManager.updateAppearanceSettings(validatedPatch)
    applyWindowAppearance(mainWindow, saved, nativeTheme)
    try {
      trayManager.sync(storageManager.getGeneralSettings())
    } catch (trayErr) {
      console.warn('[Winess Tray] Falha ao sincronizar bandeja após mudança de aparência:', trayErr)
    }
    return saved
  })

  ipcMain.handle('winess:settings-models-get', async () => {
    return storageManager.getModelsSettings()
  })

  ipcMain.handle('winess:settings-models-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    const validatedPatch = validateModelsSettingsPatch(patch)
    return await storageManager.updateModelsSettings(validatedPatch)
  })

  ipcMain.handle('winess:settings-permissions-get', async () => {
    return storageManager.getPermissionsSettings()
  })

  ipcMain.handle('winess:settings-permissions-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    // A validação do patch é feita dentro do StorageManager.
    return storageManager.updatePermissionsSettings(patch)
  })

  ipcMain.handle('winess:settings-chat-get', async () => {
    return storageManager.getChatSettings()
  })

  ipcMain.handle('winess:settings-chat-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    return storageManager.updateChatSettings(patch)
  })

  ipcMain.handle('winess:settings-notifications-get', async () => {
    return storageManager.getNotificationsSettings()
  })

  ipcMain.handle('winess:settings-notifications-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    const saved = storageManager.updateNotificationsSettings(patch)
    notificationService.syncBadgePreference(saved.unreadBadge)
    return saved
  })

  ipcMain.handle('winess:settings-shortcuts-get', async (event) => {
    assertAuthorizedMainFrame(event)
    return storageManager.getShortcutsSettings()
  })

  ipcMain.handle('winess:settings-shortcuts-update', async (event, patch: unknown) => {
    assertAuthorizedMainFrame(event)
    return storageManager.updateShortcutsSettings(patch)
  })

  ipcMain.handle('winess:shortcuts-global-status', async (event) => {
    assertAuthorizedMainFrame(event)
    const general = storageManager.getGeneralSettings()
    return shortcutManager.getGlobalStatus(general.globalShortcut)
  })

  ipcMain.handle('winess:notifications-test', async (event) => {
    assertAuthorizedMainFrame(event)
    return notificationService.sendTestNotification()
  })

  ipcMain.handle('winess:notifications-mark-read', async (event, target: unknown) => {
    assertAuthorizedMainFrame(event)
    if (
      target &&
      typeof target === 'object' &&
      !Array.isArray(target) &&
      ((target as { kind?: unknown }).kind === 'session' ||
        (target as { kind?: unknown }).kind === 'agent') &&
      typeof (target as { id?: unknown }).id === 'string'
    ) {
      const { kind, id } = target as { kind: 'session' | 'agent'; id: string }
      const trimmed = id.trim()
      if (trimmed.length > 0 && trimmed.length <= 200) {
        notificationService.markTargetRead({ kind, id: trimmed })
      }
    }
  })

  ipcMain.handle('winess:scan-agents', async () => {
    const agents = await agentRunner.refreshAgents()
    const config = storageManager.getConfig()
    if (config) {
      const nextDetected: WinessConfig['detectedAgents'] = { ...(config.detectedAgents || {}) }
      let changed = false
      for (const agent of agents) {
        if (!isActiveAgentId(agent.id)) continue
        const prev = nextDetected[agent.id]
        if (
          !prev ||
          prev.resolvedPath !== agent.resolvedPath ||
          prev.version !== agent.version ||
          prev.available !== agent.available
        ) {
          nextDetected[agent.id] = {
            resolvedPath: agent.resolvedPath,
            version: agent.version,
            available: agent.available
          }
          changed = true
        }
      }
      if (changed) {
        storageManager.saveConfig({
          ...config,
          detectedAgents: nextDetected
        })
      }
    }
    return agents
  })

  ipcMain.handle(
    'winess:complete-setup',
    async (
      _event,
      payload: {
        selectedAgentIds: AgentId[]
        workingDirectory?: string
        userDisplayName?: string
      }
    ) => {
      // Valida antes da varredura para falhar cedo.
      const userDisplayName =
        payload.userDisplayName === undefined
          ? undefined
          : validateUserDisplayName(payload.userDisplayName)
      const scanned = await scanLocalAgents(payload.selectedAgentIds)
      const config = storageManager.initializeSetup(
        payload.selectedAgentIds,
        scanned,
        payload.workingDirectory,
        userDisplayName
      )
      const general = storageManager.getGeneralSettings()
      try {
        applySystemAutostart(general)
      } catch (autostartErr) {
        console.warn('[Winess Autostart] Falha ao aplicar autostart após setup:', autostartErr)
      }
      try {
        trayManager.sync(general)
      } catch (trayErr) {
        console.warn('[Winess Tray] Falha ao sincronizar bandeja após setup:', trayErr)
      }
      applyWindowAppearance(mainWindow, storageManager.getAppearanceSettings(), nativeTheme)
      if (!shortcutManager.getRegisteredAccelerator()) {
        shortcutManager.init(general.globalShortcut, showAndFocusMainWindow)
      }
      const agents = await agentRunner.refreshAgents()
      const memory = storageManager.getMemory()
      return {
        config,
        agents,
        memory
      }
    }
  )

  ipcMain.handle(
    'winess:update-routing',
    async (
      _event,
      payload: { routingMode: RoutingMode; selectedAgentId?: AgentId; selectedModel?: string }
    ) => {
      const updated = storageManager.updateRouting(
        payload.routingMode,
        payload.selectedAgentId,
        payload.selectedModel
      )
      const agents = agentRunner.getAgentsSnapshot()
      return {
        config: updated,
        agents
      }
    }
  )

  ipcMain.handle('winess:select-directory', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Project Working Directory',
      defaultPath: resolveProjectsDialogDefaultPath(),
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    const chosen = result.filePaths[0]
    const updatedConfig = storageManager.updateWorkingDirectory(chosen)
    return {
      workingDirectory: chosen,
      config: updatedConfig
    }
  })

  ipcMain.handle('winess:get-home-dir', async () => {
    return os.homedir()
  })

  ipcMain.handle('winess:get-memory', async () => {
    return {
      content: storageManager.getMemory(),
      path: MEMORY_PATH
    }
  })

  ipcMain.handle('winess:save-memory', async (_event, content: string) => {
    storageManager.saveMemory(content)
    return {
      ok: true,
      content: storageManager.getMemory()
    }
  })

  ipcMain.handle('winess:get-sessions', async () => {
    return storageManager.getSessions()
  })

  ipcMain.handle('winess:save-sessions', async (_event, sessions: ChatSession[]) => {
    storageManager.saveSessions(sessions)
    return { ok: true }
  })

  ipcMain.handle('winess:projects-list', async () => {
    return storageManager.getProjects()
  })

  ipcMain.handle('winess:kanban-get', async (event, projectId: string) => {
    assertAuthorizedMainFrame(event)
    return storageManager.getKanbanBoard(projectId)
  })

  ipcMain.handle('winess:kanban-save', async (event, board: KanbanBoard) => {
    assertAuthorizedMainFrame(event)
    return storageManager.saveKanbanBoard(board)
  })

  ipcMain.handle('winess:kanban-list', async (event) => {
    assertAuthorizedMainFrame(event)
    return storageManager.listKanbanBoards()
  })

  ipcMain.handle('winess:projects-add', async (_event, targetPath?: string) => {
    let chosenPath = targetPath
    if (!chosenPath) {
      if (!mainWindow) return null
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Add Project Directory',
        defaultPath: resolveProjectsDialogDefaultPath(),
        properties: ['openDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) {
        return null
      }
      chosenPath = result.filePaths[0]
    }

    const { project } = storageManager.addProject(chosenPath)
    return project
  })

  ipcMain.handle(
    'winess:projects-rename',
    async (_event, payload: { id: string; name: string } | string, maybeName?: string) => {
      const id = typeof payload === 'object' ? payload.id : payload
      const name = typeof payload === 'object' ? payload.name : maybeName || ''
      return storageManager.renameProject(id, name)
    }
  )

  ipcMain.handle('winess:projects-remove', async (_event, id: string) => {
    const config = storageManager.getConfig()
    if (config?.activeProjectId === id) {
      fsWatcherManager.stop()
    }
    workspaceTerminalService.closeProjectSession(id)
    storageManager.removeProject(id)
    pluginStorage.cleanupProjectReference(id)
    return { ok: true }
  })

  ipcMain.handle(
    'winess:projects-restore',
    async (
      _event,
      payloadOrProject: Project | { project: Project; wasActive?: boolean },
      maybeWasActive?: boolean
    ) => {
      let project: Project
      let wasActive = false
      if ('project' in payloadOrProject && payloadOrProject.project) {
        project = payloadOrProject.project
        wasActive = !!payloadOrProject.wasActive
      } else {
        project = payloadOrProject as Project
        wasActive = !!maybeWasActive
      }
      return storageManager.restoreProject(project, wasActive)
    }
  )

  ipcMain.handle('winess:projects-check', async (_event, id: string) => {
    const projects = storageManager.getProjects()
    const project = projects.find((p) => p.id === id)
    if (!project) {
      return { exists: false, missing: true }
    }
    return {
      exists: !project.missing,
      missing: !!project.missing,
      project
    }
  })

  ipcMain.handle('winess:projects-set-active', async (_event, id: string) => {
    const res = storageManager.setActiveProject(id)
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (res.project.path && !res.project.missing) {
        try {
          fsWatcherManager.start(res.project.path, (changeEvent) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('winess:fs-changed', changeEvent)
            }
          })
        } catch (err) {
          console.warn('[Winess] Failed to start fsWatcher:', err)
        }
      } else {
        fsWatcherManager.stop()
      }
    }
    return res
  })

  ipcMain.handle(
    'winess:projects-update-workspace',
    async (event, payload: { id: string; workspace: Partial<ProjectWorkspaceState> }) => {
      assertAuthorizedMainFrame(event)
      return storageManager.updateProjectWorkspace(payload.id, payload.workspace)
    }
  )

  ipcMain.handle('winess:terminal-open', async (event, payload: { projectId: string }) => {
    assertAuthorizedMainFrame(event)
    const project = storageManager.getProjects().find((p) => p.id === payload?.projectId)
    if (!project || project.missing) {
      throw new Error('Pasta do projeto não encontrada ou inacessível.')
    }
    return workspaceTerminalService.openSession(project.id, project.path)
  })

  ipcMain.handle(
    'winess:terminal-write',
    async (event, payload: { projectId: string; sessionId: string; data: string }) => {
      assertAuthorizedMainFrame(event)
      return workspaceTerminalService.write(payload?.projectId, payload?.sessionId, payload?.data)
    }
  )

  ipcMain.handle(
    'winess:terminal-interrupt',
    async (event, payload: { projectId: string; sessionId: string }) => {
      assertAuthorizedMainFrame(event)
      return workspaceTerminalService.interrupt(payload?.projectId, payload?.sessionId)
    }
  )

  ipcMain.handle(
    'winess:terminal-clear',
    async (event, payload: { projectId: string; sessionId: string }) => {
      assertAuthorizedMainFrame(event)
      return workspaceTerminalService.clear(payload?.projectId, payload?.sessionId)
    }
  )

  ipcMain.handle(
    'winess:terminal-close',
    async (event, payload: { projectId: string; sessionId: string }) => {
      assertAuthorizedMainFrame(event)
      return workspaceTerminalService.closeSession(payload?.projectId, payload?.sessionId)
    }
  )

  ipcMain.handle('winess:terminal-restart', async (event, payload: { projectId: string }) => {
    assertAuthorizedMainFrame(event)
    const project = storageManager.getProjects().find((p) => p.id === payload?.projectId)
    if (!project || project.missing) {
      throw new Error('Pasta do projeto não encontrada ou inacessível.')
    }
    return workspaceTerminalService.restartSession(project.id, project.path)
  })

  ipcMain.handle('winess:browser-open-external', async (event, payload: { url: string }) => {
    assertAuthorizedMainFrame(event)
    if (!payload?.url || !isAllowedBrowserUrl(payload.url)) {
      return { ok: false, error: 'URL inválida ou não permitida.' }
    }
    await shell.openExternal(payload.url)
    return { ok: true }
  })

  ipcMain.handle('winess:fs-list-dir', async (_event, relativeDir = '') => {
    const config = storageManager.getConfig()
    if (!config?.activeProjectId) {
      throw new Error('No active project selected')
    }
    const projects = storageManager.getProjects()
    const active = projects.find((p) => p.id === config.activeProjectId)
    if (!active || active.missing) {
      throw new Error('Active project directory is missing or inaccessible')
    }
    return listProjectDirectory(active.path, relativeDir)
  })

  ipcMain.handle('winess:fs-read-file', async (_event, relativeFilePath: string) => {
    const config = storageManager.getConfig()
    if (!config?.activeProjectId) {
      throw new Error('No active project selected')
    }
    const projects = storageManager.getProjects()
    const active = projects.find((p) => p.id === config.activeProjectId)
    if (!active || active.missing) {
      throw new Error('Active project directory is missing or inaccessible')
    }
    return readProjectFile(active.path, relativeFilePath)
  })

  ipcMain.handle('winess:fs-open-editor', async (_event, relativeFilePath: string) => {
    const config = storageManager.getConfig()
    if (!config?.activeProjectId) {
      throw new Error('No active project selected')
    }
    const projects = storageManager.getProjects()
    const active = projects.find((p) => p.id === config.activeProjectId)
    if (!active || active.missing) {
      throw new Error('Active project directory is missing or inaccessible')
    }
    return openProjectFileInEditor(active.path, relativeFilePath, config.editorCommand)
  })

  ipcMain.handle('winess:fs-watch-start', async (event) => {
    const config = storageManager.getConfig()
    if (!config?.activeProjectId) {
      return { ok: false, error: 'No active project' }
    }
    const projects = storageManager.getProjects()
    const active = projects.find((p) => p.id === config.activeProjectId)
    if (!active || active.missing) {
      return { ok: false, error: 'Active project directory is missing' }
    }

    const sender = event.sender
    fsWatcherManager.start(active.path, (changeEvent) => {
      if (!sender.isDestroyed()) {
        sender.send('winess:fs-changed', changeEvent)
      }
    })
    return { ok: true }
  })

  ipcMain.handle('winess:fs-watch-stop', async () => {
    fsWatcherManager.stop()
    return { ok: true }
  })

  ipcMain.handle('winess:projects-relocate', async (_event, id: string, targetPath?: string) => {
    let chosenPath = targetPath
    if (!chosenPath) {
      if (!mainWindow) return null
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Relocate Project Directory',
        properties: ['openDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) {
        return null
      }
      chosenPath = result.filePaths[0]
    }
    const res = storageManager.relocateProject(id, chosenPath)
    workspaceTerminalService.closeProjectSession(id)
    const config = storageManager.getConfig()
    if (config?.activeProjectId === id && mainWindow && !mainWindow.isDestroyed() && res.path && !res.missing) {
      try {
        fsWatcherManager.start(res.path, (changeEvent) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('winess:fs-changed', changeEvent)
          }
        })
      } catch (err) {
        console.warn('[Winess] Failed to start fsWatcher on relocate:', err)
      }
    }
    return res
  })

  ipcMain.handle('winess:reset-quotas', async () => {
    const agents = agentRunner.resetQuotas()
    return agents
  })

  ipcMain.handle('winess:abort-prompt', async (_event, requestId: string) => {
    return agentRunner.abortRequest(requestId)
  })

  ipcMain.handle('winess:send-prompt', async (event, payload: SendPromptPayload) => {
    const sender = event.sender
    await agentRunner.executePrompt(
      payload,
      (streamEvent: StreamEvent) => {
        if (!sender.isDestroyed()) {
          sender.send('winess:stream-event', streamEvent)
        }
      },
      (agents) => {
        if (!sender.isDestroyed()) {
          sender.send('winess:agents-status', agents)
        }
      }
    )
    return { ok: true }
  })

  // Agents Section & Dynamic Model Discovery IPC Channels
  ipcMain.handle('winess:agents-list', async () => {
    return agentStorage.listAgents()
  })

  ipcMain.handle(
    'winess:agents-save',
    async (_event, payload: Partial<AgentProfile> & { id?: string }) => {
      const saved = agentStorage.saveAgent(payload, computeNextRunAt)
      agentScheduler.notifyAgentsChanged()
      return saved
    }
  )

  ipcMain.handle('winess:agents-delete', async (_event, agentId: string) => {
    agentExecutionService.stopAgentRun(agentId, undefined, 'Agente excluído.')
    agentStorage.deleteAgent(agentId)
    skillStorage.cleanupAgentReference(agentId)
    pluginStorage.cleanupAgentReference(agentId)
    agentScheduler.notifyAgentsChanged()
    return { ok: true }
  })

  ipcMain.handle(
    'winess:agents-toggle-routine',
    async (_event, payload: { agentId: string; enabled: boolean }) => {
      const updated = agentScheduler.toggleRoutine(payload.agentId, payload.enabled)
      if (!updated) {
        throw new Error(`Agente ou rotina não encontrada: ${payload.agentId}`)
      }
      return updated
    }
  )

  ipcMain.handle(
    'winess:agents-quick-model',
    async (
      _event,
      payload: { agentId: string; modelId: string; modelLabel?: string }
    ) => {
      const existing = agentStorage.getAgent(payload.agentId)
      if (!existing) {
        throw new Error(`Agente não encontrado: ${payload.agentId}`)
      }
      const saved = agentStorage.saveAgent(
        {
          ...existing,
          modelId: payload.modelId,
          modelLabel: payload.modelLabel || payload.modelId
        },
        computeNextRunAt
      )
      agentScheduler.notifyAgentsChanged()
      return saved
    }
  )

  ipcMain.handle(
    'winess:agents-run-now',
    async (
      _event,
      payload: { agentId: string; promptOverride?: string; trigger?: 'manual' }
    ) => {
      const agent = agentStorage.getAgent(payload.agentId)
      if (!agent) {
        return { ok: false, error: `Agente não encontrado: ${payload.agentId}` }
      }
      const res = await agentExecutionService.startAgentRun({
        agent,
        trigger: payload.trigger || 'manual',
        promptOverride: payload.promptOverride
      })
      return {
        ok: res.ok,
        run: res.run,
        error: res.error
      }
    }
  )

  ipcMain.handle(
    'winess:agents-stop-run',
    async (_event, payload: { agentId: string; runId?: string }) => {
      return agentExecutionService.stopAgentRun(payload.agentId, payload.runId)
    }
  )

  ipcMain.handle(
    'winess:agents-runs-list',
    async (_event, payload: { agentId: string; limit?: number } | string) => {
      const agentId = typeof payload === 'string' ? payload : payload.agentId
      const limit = typeof payload === 'object' ? payload.limit : undefined
      return agentStorage.listRuns(agentId, limit)
    }
  )

  ipcMain.handle(
    'winess:agents-open-run-as-chat',
    async (_event, payload: { agentId: string; runId: string }) => {
      return agentExecutionService.openRunAsChat(payload.agentId, payload.runId)
    }
  )

  ipcMain.handle(
    'winess:agents-pick-knowledge',
    async (_event, payload: { mode: 'files' | 'directory' }) => {
      if (!mainWindow) return null
      const isDir = payload?.mode === 'directory'
      const result = await dialog.showOpenDialog(mainWindow, {
        title: isDir
          ? 'Adicionar pasta de referência'
          : 'Adicionar arquivo(s) de referência',
        properties: isDir ? ['openDirectory'] : ['openFile', 'multiSelections']
      })
      if (result.canceled || result.filePaths.length === 0) {
        return null
      }
      const now = Date.now()
      const items: AgentKnowledgeItem[] = result.filePaths.map((p, idx) => ({
        id: `know-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        path: p,
        kind: isDir ? 'directory' : 'file',
        label: basename(p) || p
      }))
      return items
    }
  )

  ipcMain.handle('winess:models-list', async () => {
    return modelDiscoveryService.getAllModels()
  })

  ipcMain.handle('winess:models-refresh', async (_event, payload?: { agentId?: AgentId }) => {
    return modelDiscoveryService.refreshModels(payload?.agentId)
  })

  // Skills IPC Channels
  ipcMain.handle('winess:skills-list', async () => {
    return skillStorage.listSkills()
  })

  ipcMain.handle('winess:skills-save', async (_event, payload: SkillSavePayload) => {
    return skillStorage.saveSkill(payload)
  })

  ipcMain.handle('winess:skills-delete', async (_event, skillId: string) => {
    skillStorage.deleteSkill(skillId)
    return { ok: true }
  })

  ipcMain.handle(
    'winess:skills-toggle',
    async (_event, payload: { skillId: string; enabled: boolean }) => {
      return skillStorage.toggleSkill(payload.skillId, payload.enabled)
    }
  )

  ipcMain.handle('winess:skills-pick-folder', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar pasta da Skill',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  ipcMain.handle('winess:skills-pick-aux-files', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar arquivos auxiliares da Skill',
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths.map((p) => {
      let size = 0
      try {
        size = fs.statSync(p).size
      } catch {
        size = 0
      }
      return {
        path: p,
        name: basename(p) || p,
        size
      }
    })
  })

  ipcMain.handle(
    'winess:skills-add-aux-files',
    async (_event, payload: { skillId: string; sourceFilePaths: string[] }) => {
      return skillStorage.addAuxFiles(payload.skillId, payload.sourceFilePaths)
    }
  )

  ipcMain.handle(
    'winess:skills-remove-aux-file',
    async (_event, payload: { skillId: string; relativePath: string }) => {
      return skillStorage.removeAuxFile(payload.skillId, payload.relativePath)
    }
  )

  ipcMain.handle(
    'winess:skills-read-aux-file',
    async (_event, payload: { skillId: string; relativePath: string }) => {
      return skillStorage.readAuxFile(payload.skillId, payload.relativePath)
    }
  )

  ipcMain.handle(
    'winess:skills-detect-import',
    async (_event, payload: SkillImportDetectPayload) => {
      return detectSkillImport(payload)
    }
  )

  ipcMain.handle('winess:skills-import', async (_event, payload: SkillImportExecutePayload) => {
    return executeSkillImport(payload)
  })

  // Library (Files) IPC Channels
  ipcMain.handle('winess:library-list', async () => {
    return libraryStorage.listItems()
  })

  ipcMain.handle('winess:library-usage', async () => {
    return libraryStorage.getDiskUsage()
  })

  ipcMain.handle('winess:library-pick-files', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar arquivos',
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    const now = Date.now()
    pruneExpiredPickedLibraryTokens(now)
    const expiresAt = now + PICKED_LIBRARY_TOKEN_TTL_MS
    return result.filePaths.map((p) => {
      let size = 0
      let canonicalPath = p
      try {
        canonicalPath = fs.realpathSync(p)
        size = fs.statSync(canonicalPath).size
      } catch {
        size = 0
      }
      const token = randomUUID()
      pickedLibraryTokens.set(token, { filePath: canonicalPath, expiresAt })
      return {
        token,
        name: basename(p) || p,
        size
      }
    })
  })

  ipcMain.handle(
    'winess:library-pick-and-upload',
    async (_event, meta?: LibraryUploadMeta): Promise<LibraryPickAndUploadResult | null> => {
      if (!mainWindow) return null
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Selecionar arquivos',
        properties: ['openFile', 'multiSelections']
      })
      if (result.canceled || result.filePaths.length === 0) {
        return null
      }

      const uploaded: LibraryFileItem[] = []
      const oversized: string[] = []
      const errors: string[] = []
      const MAX_BYTES = 50 * 1024 * 1024

      for (const filePath of result.filePaths) {
        const name = basename(filePath) || filePath
        try {
          const stat = fs.statSync(filePath)
          if (stat.size > MAX_BYTES) {
            oversized.push(name)
            continue
          }
          const created = libraryStorage.addUploadedFileFromPath(filePath, meta)
          uploaded.push(created)
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Erro ao enviar "${name}".`
          )
        }
      }

      return { uploaded, oversized, errors }
    }
  )

  ipcMain.handle(
    'winess:library-upload-picked',
    async (_event, payload: { token: string; meta?: LibraryUploadMeta }) => {
      if (!payload || typeof payload.token !== 'string' || !payload.token.trim()) {
        throw new Error('Arquivo não autorizado. Selecione o arquivo pelo seletor nativo.')
      }
      const now = Date.now()
      pruneExpiredPickedLibraryTokens(now)
      const entry = pickedLibraryTokens.get(payload.token)
      // Single-use: consume token immediately even if expired or upload fails.
      pickedLibraryTokens.delete(payload.token)
      if (!entry || entry.expiresAt <= now) {
        throw new Error('Token expirado ou inválido. Selecione o arquivo novamente pelo seletor nativo.')
      }
      return libraryStorage.addUploadedFileFromPath(entry.filePath, payload.meta)
    }
  )

  ipcMain.handle(
    'winess:library-upload-buffer',
    async (
      _event,
      payload: {
        name: string
        data: Uint8Array | ArrayBuffer
        mimeType?: string
        meta?: LibraryUploadMeta
      }
    ) => {
      return libraryStorage.addUploadedFileFromBuffer(
        payload.name,
        payload.data,
        payload.meta,
        payload.mimeType
      )
    }
  )

  ipcMain.handle(
    'winess:library-read-preview',
    async (_event, payload: { id: string; version?: number }) => {
      return libraryStorage.readPreview(payload.id, payload.version)
    }
  )

  ipcMain.handle('winess:library-update', async (_event, payload: LibraryUpdatePayload) => {
    return libraryStorage.updateItem(payload.id, {
      favorite: payload.favorite,
      tags: payload.tags
    })
  })

  ipcMain.handle('winess:library-remove', async (_event, id: string) => {
    return libraryStorage.removeItem(id)
  })

  const resolveLibraryActionPath = (
    payload: string | { id: string; version?: number; useOriginal?: boolean }
  ): string => {
    const id = typeof payload === 'string' ? payload : payload.id
    const version = typeof payload === 'object' ? payload.version : undefined
    const useOriginal = typeof payload === 'object' ? Boolean(payload.useOriginal) : false
    const { item, safePath } = libraryStorage.resolveSafeVersionPath(id, version)

    if (useOriginal && item.originalPath) {
      if (!fs.existsSync(item.originalPath) || !fs.statSync(item.originalPath).isFile()) {
        throw new Error('Arquivo original não encontrado no disco.')
      }
      return fs.realpathSync(item.originalPath)
    }
    return safePath
  }

  ipcMain.handle(
    'winess:library-open-external',
    async (
      _event,
      payload: string | { id: string; version?: number; useOriginal?: boolean }
    ) => {
      try {
        const targetPath = resolveLibraryActionPath(payload)
        const errorMessage = await shell.openPath(targetPath)
        if (errorMessage) {
          return { ok: false, error: errorMessage }
        }
        return { ok: true }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Falha ao abrir arquivo externamente.'
        }
      }
    }
  )

  ipcMain.handle(
    'winess:library-show-in-folder',
    async (
      _event,
      payload: string | { id: string; version?: number; useOriginal?: boolean }
    ) => {
      try {
        const targetPath = resolveLibraryActionPath(payload)
        shell.showItemInFolder(targetPath)
        return { ok: true }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Falha ao mostrar arquivo na pasta.'
        }
      }
    }
  )
  registerPluginIpcHandlers(() => mainWindow)
  registerUsageIpcHandlers(() => mainWindow)
  registerVaultIpcHandlers(() => mainWindow, assertAuthorizedMainFrame)
  registerPrivacyIpcHandlers()
  registerAboutIpcHandlers()
}

// Dados e privacidade: nenhum canal aceita caminho vindo do renderer.
function registerPrivacyIpcHandlers(): void {
  const privacyService = new PrivacyService({
    winessDir: WINESS_DIR,
    getRunningCount: getRunningAgentsCount,
    getKnownSecrets: () => vaultService.getKnownSecretValues(),
    getAppInfo: () => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron
    }),
    owners: {
      sessions: () => storageManager.saveSessions([]),
      agentRuns: () => agentStorage.clearAllRuns(),
      usage: () => usageStore.clearAll(),
      modelsCache: () => modelDiscoveryService.clearCache(),
      library: () => libraryStorage.clearAll()
    }
  })
  let lastExportPath: string | null = null
  const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

  ipcMain.handle('winess:privacy-usage', async (event) => {
    assertAuthorizedMainFrame(event)
    return privacyService.getStorageUsage()
  })

  ipcMain.handle('winess:privacy-open-dir', async (event) => {
    assertAuthorizedMainFrame(event)
    storageManager.ensureDir()
    const error = await shell.openPath(WINESS_DIR)
    return error ? { ok: false, error } : { ok: true }
  })

  ipcMain.handle(
    'winess:privacy-export',
    async (event, raw: unknown): Promise<PrivacyExportResult> => {
      assertAuthorizedMainFrame(event)
      const options = normalizePrivacyExportOptions(raw)
      if (!mainWindow) return { ok: false, error: 'Janela principal indisponível.' }
      const result = await dialog.showSaveDialog(mainWindow, {
        defaultPath: join(app.getPath('downloads'), buildExportFileName(new Date())),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return { ok: false, canceled: true }
      try {
        const written = privacyService.exportDiagnostic(result.filePath, options)
        lastExportPath = written.filePath
        return { ok: true, ...written }
      } catch (err) {
        return { ok: false, error: errorText(err) }
      }
    }
  )

  ipcMain.handle('winess:privacy-show-export', async (event) => {
    assertAuthorizedMainFrame(event)
    if (!lastExportPath || !fs.existsSync(lastExportPath)) {
      return { ok: false, error: 'O arquivo exportado não foi encontrado.' }
    }
    shell.showItemInFolder(lastExportPath)
    return { ok: true }
  })

  ipcMain.handle('winess:privacy-clear', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return privacyService.clearCategories(raw)
  })
}

function registerAboutIpcHandlers(): void {
  const aboutService = new AboutService({
    winessDir: WINESS_DIR,
    appPath: app.getAppPath(),
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8
    },
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    getAgents: () => {
      const live = agentRunner.getAgentsSnapshot()
      if (live.length > 0) return live
      const config = storageManager.getConfig()
      const detected = config?.detectedAgents
      if (!detected) return []
      const enabledSet = new Set(config?.enabledAgents || [])
      return AGENT_CATALOG.map((entry) => {
        const entryDetected = detected[entry.id]
        const available = Boolean(entryDetected?.available)
        return {
          id: entry.id,
          name: entry.name,
          command: entry.binaries[0] || entry.id,
          resolvedPath: entryDetected?.resolvedPath ?? null,
          available,
          version: entryDetected?.version ?? null,
          description: entry.description,
          enabled: available && enabledSet.has(entry.id),
          quotaStatus: available ? 'ready' : 'unavailable'
        }
      })
    },
    getKnownSecrets: () => vaultService.getKnownSecretValues(),
    openPath: (targetPath) => shell.openPath(targetPath),
    openExternal: (url) => shell.openExternal(url),
    writeClipboard: (text) => clipboard.writeText(text)
  })

  ipcMain.handle('winess:about-get-info', async (event) => {
    assertAuthorizedMainFrame(event)
    return aboutService.getInfo()
  })

  ipcMain.handle('winess:about-open-path', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return aboutService.openPath(raw)
  })

  ipcMain.handle('winess:about-copy-diagnostic', async (event) => {
    assertAuthorizedMainFrame(event)
    return aboutService.copyDiagnostic()
  })

  ipcMain.handle('winess:about-open-external', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return aboutService.openExternal(raw)
  })

  registerKanbanChangesIpcHandlers()
}

function registerKanbanChangesIpcHandlers(): void {
  kanbanChangesService.setShellHandlers({
    showItemInFolder: (fullPath) => shell.showItemInFolder(fullPath),
    openPath: (fullPath) => shell.openPath(fullPath)
  })
  kanbanChangesService.setOnUpdated((summary) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('winess:kanban-changes-updated', summary)
    }
  })

  ipcMain.handle('winess:kanban-changes-get', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return kanbanChangesService.getCardChanges(raw)
  })

  ipcMain.handle('winess:kanban-changes-diff', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return kanbanChangesService.getFileDiff(raw)
  })

  ipcMain.handle('winess:kanban-changes-open-editor', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return kanbanChangesService.openInEditor(raw)
  })

  ipcMain.handle('winess:kanban-changes-show-in-folder', async (event, raw: unknown) => {
    assertAuthorizedMainFrame(event)
    return kanbanChangesService.showInFolder(raw)
  })
}

function registerLibraryProtocol(): void {
  libraryStorage.ensureDirs()
  protocol.handle('winess-lib', (request) => {
    try {
      const parsed = new URL(request.url)
      if (parsed.hostname !== 'file') {
        return new Response('Not Found', { status: 404 })
      }
      const decodedSegments = parsed.pathname
        .split('/')
        .filter((seg) => seg.length > 0)
        .map((seg) => decodeURIComponent(seg))

      if (decodedSegments.length === 0) {
        return new Response('Not Found', { status: 404 })
      }

      const relPath = join(...decodedSegments)
      const safePath = resolveSafePath(LIBRARY_FILES_DIR, relPath)
      if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
        return new Response('Not Found', { status: 404 })
      }

      return net.fetch(pathToFileURL(safePath).toString(), {
        method: request.method,
        headers: request.headers
      })
    } catch (err) {
      console.warn('[Winess] Blocked or invalid winess-lib request:', request.url, err)
      return new Response('Forbidden', { status: 403 })
    }
  })
}

function wireAgentEventsToRenderer(): void {
  agentExecutionService.setEventListeners({
    onRunUpdated: (payload: { agent: AgentProfile; run: AgentRunRecord }) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('winess:agent-run-updated', payload)
      }
    },
    onRunStream: (event: AgentRunStreamEvent) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('winess:agent-run-stream', event)
      }
    }
  })

  agentScheduler.setOnAgentsChanged((agents: AgentProfile[]) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('winess:agents-changed', agents)
    }
  })

  libraryStorage.setOnChanged(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('winess:library-changed')
    }
  })

  usageStore.addListener((usageEvent) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('winess:usage-updated', usageEvent)
    }
  })
}

function ensureLinuxDesktopEntry(): void {
  if (process.platform !== 'linux' || app.isPackaged) return
  try {
    if (fs.existsSync(getDesktopFilePath())) return
    installDesktop({
      rootDir: app.getAppPath(),
      log: (m) => console.log(`[desktop] ${m}`),
      warn: (m) => console.warn(`[desktop] ${m}`)
    })
  } catch (err) {
    console.warn('[desktop] auto-install failed:', err)
  }
}

const kanbanReminderScheduler = new KanbanReminderScheduler({
  listBoards: () => storageManager.listKanbanBoards(),
  getProjectName: (projectId) =>
    storageManager.getProjects().find((p) => p.id === projectId)?.name ?? null,
  store: createKanbanReminderStore(),
  notify: (event, target) => notificationService.notifyEvent(event, target)
})

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  quitGuard.configure({
    getMainWindow: () => mainWindow,
    getConfirmQuitEnabled: () =>
      storageManager.getGeneralSettings().confirmQuitWithRunningAgents,
    getRunningCount: getRunningAgentsCount,
    shutdownAgents: shutdownRunningAgents,
    requestQuit: () => app.quit()
  })

  trayManager.configure({
    onOpenWindow: () => showAndFocusMainWindow(),
    onQuit: () => app.quit()
  })

  notificationService.configure({
    getMainWindow: () => mainWindow,
    onFocusMainWindow: () => showAndFocusMainWindow()
  })

  app.on('second-instance', (_event, commandLine) => {
    if (commandLine.includes('--hidden')) {
      return
    }
    showAndFocusMainWindow()
  })

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return

    contents.on('will-navigate', (navEvent, url) => {
      if (url !== 'about:blank' && !isAllowedBrowserUrl(url)) {
        navEvent.preventDefault()
      }
    })

    contents.on('will-redirect', (navEvent, url) => {
      if (url !== 'about:blank' && !isAllowedBrowserUrl(url)) {
        navEvent.preventDefault()
      }
    })

    contents.setWindowOpenHandler((details) => {
      if (isAllowedBrowserUrl(details.url)) {
        void shell.openExternal(details.url)
      }
      return { action: 'deny' }
    })
  })

  app.on('before-quit', (event) => {
    quitGuard.handleBeforeQuit(event)
  })

  app.whenReady().then(() => {
    try {
      vaultService.migrateLegacySecrets()
    } catch (vaultErr) {
      console.warn('[Winess Vault] Falha ao migrar segredos legados no boot:', vaultErr)
    }
    registerLibraryProtocol()
    wireAgentEventsToRenderer()
    workspaceTerminalService.setEmitEvent((evt) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('winess:terminal-event', evt)
      }
    })
    registerIpcHandlers()
    void pluginBridgeServer.start()

    const startHidden = shouldStartHidden()
    const hasConfig = storageManager.hasConfig()
    const general = storageManager.getGeneralSettings()

    if (hasConfig) {
      try {
        applySystemAutostart(general)
      } catch (autostartErr) {
        console.warn('[Winess Autostart] Falha ao sincronizar autostart no boot:', autostartErr)
      }
    }

    try {
      trayManager.sync(general)
    } catch (trayErr) {
      console.warn('[Winess Tray] Falha ao inicializar bandeja no boot:', trayErr)
    }

    createWindow({ showOnReady: !startHidden })
    updaterService = setupAutoUpdater({
      assertAuthorizedMainFrame,
      markQuitting: () => quitGuard.markQuitting()
    })
    shortcutManager.init(general.globalShortcut, showAndFocusMainWindow)
    agentScheduler.init()
    storageManager.setOnKanbanSaved(() => kanbanReminderScheduler.notifyBoardsChanged())
    kanbanReminderScheduler.init()
    void modelDiscoveryService.getAllModels()

    nativeTheme.on('updated', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return
      const currentAppearance = storageManager.getAppearanceSettings()
      if (currentAppearance.theme === 'system') {
        const resolved = resolveTheme('system', nativeTheme.shouldUseDarkColors)
        mainWindow.setBackgroundColor(getWindowBackgroundColor(resolved))
      }
    })

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow({ showOnReady: true })
      } else {
        showAndFocusMainWindow()
      }
    })
  })

  let bridgeStoppedForQuit = false

    app.on('will-quit', (event) => {
    shortcutManager.unregisterAll()
    trayManager.destroy()
    clearPickedLibraryTokens()
    fsWatcherManager.stop()
    workspaceTerminalService.shutdownAll()
    agentScheduler.shutdown()
    kanbanReminderScheduler.shutdown()
    updaterService?.dispose()
    agentRunner.shutdownAll()
    pluginRunRegistry.clear()

    if (!bridgeStoppedForQuit) {
      bridgeStoppedForQuit = true
      event.preventDefault()
      let quitTriggered = false
      const finishQuit = (): void => {
        if (quitTriggered) return
        quitTriggered = true
        app.quit()
      }
      const timeout = setTimeout(finishQuit, 1500)
      timeout.unref?.()
      void pluginBridgeServer
        .stop()
        .catch((err) => {
          console.warn('[Winess Bridge] Falha ao encerrar bridge no will-quit:', err)
        })
        .finally(() => {
          clearTimeout(timeout)
          finishQuit()
        })
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
