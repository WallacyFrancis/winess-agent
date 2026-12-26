import { contextBridge, ipcRenderer } from 'electron'
import {
  AgentId,
  AgentInfo,
  AgentKnowledgeItem,
  AgentProfile,
  AgentRunRecord,
  AgentRunStreamEvent,
  AppearanceSettings,
  AppearanceSettingsUpdatePatch,
  BridgeCliId,
  BridgeRegisterResult,
  ChatSession,
  ChatSettings,
  ChatSettingsUpdatePatch,
  CliModelsCacheMap,
  DetectedCliMcpEntry,
  FileEntry,
  FsChangeEvent,
  GeneralSettings,
  GeneralSettingsUpdatePatch,
  GlobalShortcutStatus,
  ImportDetectedMcpPayload,
  ImportDetectedMcpResult,
  KanbanBoard,
  LibraryDiskUsage,
  LibraryFileItem,
  LibraryPickAndUploadResult,
  LibraryPickedFile,
  LibraryPreviewResult,
  LibraryUpdatePayload,
  LibraryUploadMeta,
  MachineIdentity,
  ModelsSettings,
  ModelsSettingsUpdatePatch,
  NotificationClickTarget,
  NotificationsSettings,
  NotificationsSettingsUpdatePatch,
  NotificationTestResult,
  PermissionsSettings,
  PermissionsSettingsUpdatePatch,
  OpenEditorResult,
  ParseJsonImportResult,
  PluginBridgeStatus,
  PluginConfigureLocalPayload,
  PluginDraftInput,
  PluginExportBundle,
  PluginImportConfigPayload,
  PluginImportConfigResult,
  PluginMutationResult,
  PluginReconnectPayload,
  PluginReconnectResult,
  PluginRecord,
  PluginTestPayload,
  PluginTestResult,
  PluginUpdatePayload,
  PluginVaultStatus,
  Project,
  ProjectWorkspaceState,
  ReadFileResult,
  RoutingMode,
  SendPromptPayload,
  ShortcutsSettings,
  ShortcutsSettingsUpdatePatch,
  SkillImportDetectPayload,
  SkillImportDetectResult,
  SkillImportExecutePayload,
  SkillRecord,
  SkillSavePayload,
  VaultCreatePayload,
  VaultDeletePayload,
  VaultMutationResult,
  VaultReplaceValuePayload,
  VaultSecretMeta,
  VaultStatus,
  VaultUpdateMetaPayload,
  StreamEvent,
  TerminalActionResult,
  TerminalSessionSnapshot,
  TerminalStreamEvent,
  WinessConfig
} from '../renderer/src/types'
import type {
  PrivacyActionResult,
  PrivacyClearRequest,
  PrivacyClearResult,
  PrivacyExportOptions,
  PrivacyExportResult,
  PrivacyStorageUsage
} from '../shared/privacy'
import type {
  AboutActionResult,
  AboutCopyDiagnosticResult,
  AboutInfoSnapshot,
  AboutOpenExternalRequest,
  AboutOpenPathRequest
} from '../shared/about'
import type { UpdaterActionResult, UpdaterState } from '../shared/updater'
import type {
  KanbanCardChangesSummary,
  KanbanCardRef,
  KanbanChangesShowFolderResult,
  KanbanFileActionPayload,
  KanbanFileDiffResult
} from '../shared/kanbanChanges'
import {
  PricingTableSnapshot,
  UsageDashboardData,
  UsageDashboardFilter,
  UsageExportCsvResult,
  UsageStoreChangeEvent
} from '../renderer/src/types/usage'

export interface WinessBridgeAPI {
  checkSetup: () => Promise<{
    isConfigured: boolean
    config: WinessConfig | null
    agents: AgentInfo[]
    paths: { configPath: string; memoryPath: string }
    appVersion: string
    suggestedUserName: string
  }>
  setUserDisplayName: (name: string) => Promise<WinessConfig>
  scanAgents: () => Promise<AgentInfo[]>
  completeSetup: (payload: {
    selectedAgentIds: AgentId[]
    workingDirectory?: string
    userDisplayName?: string
  }) => Promise<{
    config: WinessConfig
    agents: AgentInfo[]
    memory: string
  }>
  updateRouting: (payload: {
    routingMode: RoutingMode
    selectedAgentId?: AgentId
    selectedModel?: string
  }) => Promise<{
    config: WinessConfig | null
    agents: AgentInfo[]
  }>
  selectDirectory: () => Promise<{ workingDirectory: string; config: WinessConfig | null } | null>
  getHomeDir: () => Promise<string>
  listProjects: () => Promise<Project[]>
  checkProject: (id: string) => Promise<{ exists: boolean; missing: boolean; project?: Project }>
  addProject: (targetPath?: string) => Promise<Project | null>
  renameProject: (id: string, name: string) => Promise<Project | null>
  removeProject: (id: string) => Promise<{ ok: boolean }>
  restoreProject: (
    project: Project,
    wasActive?: boolean
  ) => Promise<{ project: Project; config?: WinessConfig }>
  setActiveProject: (id: string) => Promise<{ project: Project; config: WinessConfig }>
  relocateProject: (id: string, targetPath?: string) => Promise<Project | null>
  updateProjectWorkspace: (
    id: string,
    workspace: Partial<ProjectWorkspaceState>
  ) => Promise<Project | null>
  fsListDir: (relativeDir?: string) => Promise<FileEntry[]>
  fsReadFile: (relativeFilePath: string) => Promise<ReadFileResult>
  fsOpenEditor: (relativeFilePath: string) => Promise<OpenEditorResult>
  fsWatchStart: () => Promise<{ ok: boolean; error?: string }>
  fsWatchStop: () => Promise<{ ok: boolean }>
  onFsChanged: (callback: (event: FsChangeEvent) => void) => () => void
  getMemory: () => Promise<{ content: string; path: string }>
  saveMemory: (content: string) => Promise<{ ok: boolean; content: string }>
  getSessions: () => Promise<ChatSession[]>
  saveSessions: (sessions: ChatSession[]) => Promise<{ ok: boolean }>
  kanbanGet: (projectId: string) => Promise<KanbanBoard | null>
  kanbanSave: (board: KanbanBoard) => Promise<KanbanBoard>
  kanbanList: () => Promise<KanbanBoard[]>
  resetQuotas: () => Promise<AgentInfo[]>
  sendPrompt: (payload: SendPromptPayload) => Promise<{ ok: boolean }>
  abortPrompt: (requestId: string) => Promise<boolean>
  onStreamEvent: (callback: (event: StreamEvent) => void) => () => void
  onAgentsStatus: (callback: (agents: AgentInfo[]) => void) => () => void

  // Agents Section & Dynamic Models API
  agentsList: () => Promise<AgentProfile[]>
  agentsSave: (payload: Partial<AgentProfile> & { id?: string }) => Promise<AgentProfile>
  agentsDelete: (agentId: string) => Promise<{ ok: boolean }>
  agentsToggleRoutine: (payload: { agentId: string; enabled: boolean }) => Promise<AgentProfile>
  agentsQuickModel: (payload: {
    agentId: string
    modelId: string
    modelLabel?: string
  }) => Promise<AgentProfile>
  agentsRunNow: (payload: {
    agentId: string
    promptOverride?: string
    trigger?: 'manual'
  }) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>
  agentsStopRun: (payload: { agentId: string; runId?: string }) => Promise<boolean>
  agentsRunsList: (payload: { agentId: string; limit?: number } | string) => Promise<AgentRunRecord[]>
  agentsOpenRunAsChat: (payload: { agentId: string; runId: string }) => Promise<ChatSession>
  agentsPickKnowledge: (payload: {
    mode: 'files' | 'directory'
  }) => Promise<AgentKnowledgeItem[] | null>
  modelsList: () => Promise<CliModelsCacheMap>
  modelsRefresh: (payload?: { agentId?: AgentId }) => Promise<CliModelsCacheMap>
  onAgentRunUpdated: (
    callback: (payload: { agent: AgentProfile; run: AgentRunRecord }) => void
  ) => () => void
  onAgentRunStream: (callback: (event: AgentRunStreamEvent) => void) => () => void
  onAgentsChanged: (callback: (agents: AgentProfile[]) => void) => () => void

  // Skills API
  skillsList: () => Promise<SkillRecord[]>
  skillsSave: (payload: SkillSavePayload) => Promise<SkillRecord>
  skillsDelete: (skillId: string) => Promise<{ ok: boolean }>
  skillsToggle: (payload: { skillId: string; enabled: boolean }) => Promise<SkillRecord>
  skillsPickFolder: () => Promise<string | null>
  skillsPickAuxFiles: () => Promise<Array<{ path: string; name: string; size: number }> | null>
  skillsAddAuxFiles: (payload: { skillId: string; sourceFilePaths: string[] }) => Promise<SkillRecord>
  skillsRemoveAuxFile: (payload: { skillId: string; relativePath: string }) => Promise<SkillRecord>
  skillsReadAuxFile: (payload: {
    skillId: string
    relativePath: string
  }) => Promise<{ content: string; relativePath: string; isBinary?: boolean }>
  skillsDetectImport: (payload: SkillImportDetectPayload) => Promise<SkillImportDetectResult>
  skillsImport: (
    payload: SkillImportExecutePayload
  ) => Promise<{ ok: boolean; skills?: SkillRecord[]; error?: string }>

  // Library (Files) API
  libraryList: () => Promise<LibraryFileItem[]>
  libraryUsage: () => Promise<LibraryDiskUsage>
  libraryPickFiles: () => Promise<LibraryPickedFile[] | null>
  libraryPickAndUpload: (meta?: LibraryUploadMeta) => Promise<LibraryPickAndUploadResult | null>
  libraryUploadPicked: (payload: {
    token: string
    meta?: LibraryUploadMeta
  }) => Promise<LibraryFileItem>
  libraryUploadBuffer: (payload: {
    name: string
    data: Uint8Array | ArrayBuffer
    mimeType?: string
    meta?: LibraryUploadMeta
  }) => Promise<LibraryFileItem>
  libraryReadPreview: (payload: {
    id: string
    version?: number
  }) => Promise<LibraryPreviewResult>
  libraryUpdate: (payload: LibraryUpdatePayload) => Promise<LibraryFileItem>
  libraryRemove: (id: string) => Promise<{ ok: boolean }>
  libraryOpenExternal: (
    payload: string | { id: string; version?: number; useOriginal?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>
  libraryShowInFolder: (
    payload: string | { id: string; version?: number; useOriginal?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>
  onLibraryChanged: (callback: () => void) => () => void

  // Plugins (MCP) API
  plugins: WinessPluginsAPI

  // Usage Dashboard (read-only) API
  usage: WinessUsageAPI

  // Settings API
  settings: WinessSettingsAPI

  // Vault (Cofre) API
  vault: WinessVaultAPI

  // Notifications API
  notifications: WinessNotificationsAPI

  // Dados e privacidade
  privacy: WinessPrivacyAPI

  // Sobre
  about: WinessAboutAPI

  // Atualizações
  updater: WinessUpdaterAPI

  // Mudanças do cartão Kanban
  kanbanChanges: WinessKanbanChangesAPI

  // Terminal do workspace
  terminal: WinessTerminalAPI

  // Navegador externo do workspace
  browserOpenExternal: (url: string) => Promise<{ ok: boolean; error?: string }>
}

export interface WinessTerminalAPI {
  open: (projectId: string) => Promise<TerminalSessionSnapshot>
  write: (projectId: string, sessionId: string, data: string) => Promise<TerminalActionResult>
  interrupt: (projectId: string, sessionId: string) => Promise<TerminalActionResult>
  clear: (projectId: string, sessionId: string) => Promise<TerminalActionResult>
  close: (projectId: string, sessionId: string) => Promise<TerminalActionResult>
  restart: (projectId: string) => Promise<TerminalSessionSnapshot>
  onEvent: (callback: (event: TerminalStreamEvent) => void) => () => void
}

export interface WinessKanbanChangesAPI {
  get: (payload: KanbanCardRef) => Promise<KanbanCardChangesSummary | null>
  getDiff: (payload: KanbanFileActionPayload) => Promise<KanbanFileDiffResult>
  openEditor: (payload: KanbanFileActionPayload) => Promise<OpenEditorResult>
  showInFolder: (payload: KanbanFileActionPayload) => Promise<KanbanChangesShowFolderResult>
  onUpdated: (callback: (summary: KanbanCardChangesSummary) => void) => () => void
}

export interface WinessAboutAPI {
  getInfo: () => Promise<AboutInfoSnapshot>
  openPath: (request: AboutOpenPathRequest) => Promise<AboutActionResult>
  copyDiagnostic: () => Promise<AboutCopyDiagnosticResult>
  openExternal: (request: AboutOpenExternalRequest) => Promise<AboutActionResult>
}

export interface WinessUpdaterAPI {
  getState: () => Promise<UpdaterState>
  check: () => Promise<UpdaterActionResult>
  download: () => Promise<UpdaterActionResult>
  install: () => Promise<UpdaterActionResult>
  openReleases: () => Promise<UpdaterActionResult>
  onStatus: (callback: (state: UpdaterState) => void) => () => void
}

export interface WinessPrivacyAPI {
  getUsage: () => Promise<PrivacyStorageUsage>
  openDir: () => Promise<PrivacyActionResult>
  exportDiagnostic: (options: PrivacyExportOptions) => Promise<PrivacyExportResult>
  showLastExport: () => Promise<PrivacyActionResult>
  clear: (request: PrivacyClearRequest) => Promise<PrivacyClearResult>
}

export interface WinessNotificationsAPI {
  test: () => Promise<NotificationTestResult>
  markRead: (target: { kind: 'session' | 'agent'; id: string }) => Promise<void>
  onClicked: (callback: (target: NotificationClickTarget) => void) => () => void
}

export interface WinessSettingsAPI {
  get: () => Promise<GeneralSettings>
  update: (patch: GeneralSettingsUpdatePatch) => Promise<GeneralSettings>
  pickProjectsDir: () => Promise<GeneralSettings | null>
  getAppearance: () => Promise<AppearanceSettings>
  updateAppearance: (patch: AppearanceSettingsUpdatePatch) => Promise<AppearanceSettings>
  getModels: () => Promise<ModelsSettings>
  updateModels: (patch: ModelsSettingsUpdatePatch) => Promise<ModelsSettings>
  getPermissions: () => Promise<PermissionsSettings>
  updatePermissions: (patch: PermissionsSettingsUpdatePatch) => Promise<PermissionsSettings>
  getChat: () => Promise<ChatSettings>
  updateChat: (patch: ChatSettingsUpdatePatch) => Promise<ChatSettings>
  getNotifications: () => Promise<NotificationsSettings>
  updateNotifications: (patch: NotificationsSettingsUpdatePatch) => Promise<NotificationsSettings>
  getShortcuts: () => Promise<ShortcutsSettings>
  updateShortcuts: (patch: ShortcutsSettingsUpdatePatch) => Promise<ShortcutsSettings>
  getGlobalShortcutStatus: () => Promise<GlobalShortcutStatus>
}

export interface WinessUsageAPI {
  getDashboard: (filter: UsageDashboardFilter) => Promise<UsageDashboardData>
  getPricing: () => Promise<PricingTableSnapshot>
  exportCsv: (filter: UsageDashboardFilter) => Promise<UsageExportCsvResult>
  onUpdated: (cb: (event: UsageStoreChangeEvent) => void) => () => void
}

export interface WinessVaultAPI {
  list: () => Promise<VaultSecretMeta[]>
  getStatus: () => Promise<VaultStatus>
  create: (payload: VaultCreatePayload) => Promise<VaultMutationResult>
  updateMeta: (payload: VaultUpdateMetaPayload) => Promise<VaultMutationResult>
  replaceValue: (payload: VaultReplaceValuePayload) => Promise<VaultMutationResult>
  delete: (payload: VaultDeletePayload) => Promise<VaultMutationResult>
  onChanged: (callback: (secrets: VaultSecretMeta[]) => void) => () => void
}

export interface WinessPluginsAPI {
  list: () => Promise<PluginRecord[]>
  get: (pluginId: string) => Promise<PluginRecord | null>
  create: (payload: PluginDraftInput) => Promise<PluginMutationResult>
  update: (payload: PluginUpdatePayload) => Promise<PluginMutationResult>
  delete: (pluginId: string) => Promise<{ ok: boolean; error?: string }>
  toggleEnabled: (payload: { pluginId: string; enabled: boolean }) => Promise<PluginMutationResult>
  toggleTool: (payload: {
    pluginId: string
    toolName: string
    enabled: boolean
  }) => Promise<PluginMutationResult>
  testConnection: (payload: PluginTestPayload) => Promise<PluginTestResult>
  healthCheckAll: () => Promise<Record<string, PluginTestResult>>
  reconnect: (payload: PluginReconnectPayload) => Promise<PluginReconnectResult>
  configureLocalMachine: (payload: PluginConfigureLocalPayload) => Promise<PluginReconnectResult>
  getMachine: () => Promise<MachineIdentity>
  updateMachineName: (name: string) => Promise<MachineIdentity>
  getVaultStatus: () => Promise<PluginVaultStatus>
  pickFolder: () => Promise<string | null>
  exportConfig: () => Promise<PluginExportBundle>
  importConfig: (payload: PluginImportConfigPayload) => Promise<PluginImportConfigResult>
  detectCliMcps: () => Promise<DetectedCliMcpEntry[]>
  importDetectedMcp: (payload: ImportDetectedMcpPayload) => Promise<ImportDetectedMcpResult>
  parseJsonImport: (json: string) => Promise<ParseJsonImportResult>
  getBridgeStatus: () => Promise<PluginBridgeStatus>
  registerCliBridge: (cli: BridgeCliId) => Promise<BridgeRegisterResult>
  unregisterCliBridge: (cli: BridgeCliId) => Promise<BridgeRegisterResult>
  onChanged: (callback: (plugins: PluginRecord[]) => void) => () => void
}

const winessAPI: WinessBridgeAPI = {
  checkSetup: () => ipcRenderer.invoke('winess:check-setup'),
  setUserDisplayName: (name) => ipcRenderer.invoke('winess:set-user-display-name', name),
  scanAgents: () => ipcRenderer.invoke('winess:scan-agents'),
  completeSetup: (payload) => ipcRenderer.invoke('winess:complete-setup', payload),
  updateRouting: (payload) => ipcRenderer.invoke('winess:update-routing', payload),
  selectDirectory: () => ipcRenderer.invoke('winess:select-directory'),
  getHomeDir: () => ipcRenderer.invoke('winess:get-home-dir'),
  listProjects: () => ipcRenderer.invoke('winess:projects-list'),
  checkProject: (id) => ipcRenderer.invoke('winess:projects-check', id),
  addProject: (targetPath) => ipcRenderer.invoke('winess:projects-add', targetPath),
  renameProject: (id, name) => ipcRenderer.invoke('winess:projects-rename', { id, name }),
  removeProject: (id) => ipcRenderer.invoke('winess:projects-remove', id),
  restoreProject: (project, wasActive) =>
    ipcRenderer.invoke('winess:projects-restore', project, wasActive),
  setActiveProject: (id) => ipcRenderer.invoke('winess:projects-set-active', id),
  relocateProject: (id, targetPath) => ipcRenderer.invoke('winess:projects-relocate', id, targetPath),
  updateProjectWorkspace: (id, workspace) =>
    ipcRenderer.invoke('winess:projects-update-workspace', { id, workspace }),
  fsListDir: (relativeDir) => ipcRenderer.invoke('winess:fs-list-dir', relativeDir),
  fsReadFile: (relativeFilePath) => ipcRenderer.invoke('winess:fs-read-file', relativeFilePath),
  fsOpenEditor: (relativeFilePath) => ipcRenderer.invoke('winess:fs-open-editor', relativeFilePath),
  fsWatchStart: () => ipcRenderer.invoke('winess:fs-watch-start'),
  fsWatchStop: () => ipcRenderer.invoke('winess:fs-watch-stop'),
  onFsChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: FsChangeEvent): void => callback(data)
    ipcRenderer.on('winess:fs-changed', listener)
    return () => {
      ipcRenderer.removeListener('winess:fs-changed', listener)
    }
  },
  getMemory: () => ipcRenderer.invoke('winess:get-memory'),
  saveMemory: (content) => ipcRenderer.invoke('winess:save-memory', content),
  getSessions: () => ipcRenderer.invoke('winess:get-sessions'),
  saveSessions: (sessions) => ipcRenderer.invoke('winess:save-sessions', sessions),
  kanbanGet: (projectId) => ipcRenderer.invoke('winess:kanban-get', projectId),
  kanbanSave: (board) => ipcRenderer.invoke('winess:kanban-save', board),
  kanbanList: () => ipcRenderer.invoke('winess:kanban-list'),
  resetQuotas: () => ipcRenderer.invoke('winess:reset-quotas'),
  sendPrompt: (payload) => ipcRenderer.invoke('winess:send-prompt', payload),
  abortPrompt: (requestId) => ipcRenderer.invoke('winess:abort-prompt', requestId),
  onStreamEvent: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: StreamEvent): void => callback(data)
    ipcRenderer.on('winess:stream-event', listener)
    return () => {
      ipcRenderer.removeListener('winess:stream-event', listener)
    }
  },
  onAgentsStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: AgentInfo[]): void => callback(data)
    ipcRenderer.on('winess:agents-status', listener)
    return () => {
      ipcRenderer.removeListener('winess:agents-status', listener)
    }
  },
  agentsList: () => ipcRenderer.invoke('winess:agents-list'),
  agentsSave: (payload) => ipcRenderer.invoke('winess:agents-save', payload),
  agentsDelete: (agentId) => ipcRenderer.invoke('winess:agents-delete', agentId),
  agentsToggleRoutine: (payload) => ipcRenderer.invoke('winess:agents-toggle-routine', payload),
  agentsQuickModel: (payload) => ipcRenderer.invoke('winess:agents-quick-model', payload),
  agentsRunNow: (payload) => ipcRenderer.invoke('winess:agents-run-now', payload),
  agentsStopRun: (payload) => ipcRenderer.invoke('winess:agents-stop-run', payload),
  agentsRunsList: (payload) => ipcRenderer.invoke('winess:agents-runs-list', payload),
  agentsOpenRunAsChat: (payload) => ipcRenderer.invoke('winess:agents-open-run-as-chat', payload),
  agentsPickKnowledge: (payload) => ipcRenderer.invoke('winess:agents-pick-knowledge', payload),
  modelsList: () => ipcRenderer.invoke('winess:models-list'),
  modelsRefresh: (payload) => ipcRenderer.invoke('winess:models-refresh', payload),
  onAgentRunUpdated: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { agent: AgentProfile; run: AgentRunRecord }
    ): void => callback(data)
    ipcRenderer.on('winess:agent-run-updated', listener)
    return () => {
      ipcRenderer.removeListener('winess:agent-run-updated', listener)
    }
  },
  onAgentRunStream: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: AgentRunStreamEvent): void =>
      callback(data)
    ipcRenderer.on('winess:agent-run-stream', listener)
    return () => {
      ipcRenderer.removeListener('winess:agent-run-stream', listener)
    }
  },
  onAgentsChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: AgentProfile[]): void =>
      callback(data)
    ipcRenderer.on('winess:agents-changed', listener)
    return () => {
      ipcRenderer.removeListener('winess:agents-changed', listener)
    }
  },
  skillsList: () => ipcRenderer.invoke('winess:skills-list'),
  skillsSave: (payload) => ipcRenderer.invoke('winess:skills-save', payload),
  skillsDelete: (skillId) => ipcRenderer.invoke('winess:skills-delete', skillId),
  skillsToggle: (payload) => ipcRenderer.invoke('winess:skills-toggle', payload),
  skillsPickFolder: () => ipcRenderer.invoke('winess:skills-pick-folder'),
  skillsPickAuxFiles: () => ipcRenderer.invoke('winess:skills-pick-aux-files'),
  skillsAddAuxFiles: (payload) => ipcRenderer.invoke('winess:skills-add-aux-files', payload),
  skillsRemoveAuxFile: (payload) => ipcRenderer.invoke('winess:skills-remove-aux-file', payload),
  skillsReadAuxFile: (payload) => ipcRenderer.invoke('winess:skills-read-aux-file', payload),
  skillsDetectImport: (payload) => ipcRenderer.invoke('winess:skills-detect-import', payload),
  skillsImport: (payload) => ipcRenderer.invoke('winess:skills-import', payload),
  libraryList: () => ipcRenderer.invoke('winess:library-list'),
  libraryUsage: () => ipcRenderer.invoke('winess:library-usage'),
  libraryPickFiles: () => ipcRenderer.invoke('winess:library-pick-files'),
  libraryPickAndUpload: (meta) => ipcRenderer.invoke('winess:library-pick-and-upload', meta),
  libraryUploadPicked: (payload) => ipcRenderer.invoke('winess:library-upload-picked', payload),
  libraryUploadBuffer: (payload) => ipcRenderer.invoke('winess:library-upload-buffer', payload),
  libraryReadPreview: (payload) => ipcRenderer.invoke('winess:library-read-preview', payload),
  libraryUpdate: (payload) => ipcRenderer.invoke('winess:library-update', payload),
  libraryRemove: (id) => ipcRenderer.invoke('winess:library-remove', id),
  libraryOpenExternal: (payload) => ipcRenderer.invoke('winess:library-open-external', payload),
  libraryShowInFolder: (payload) => ipcRenderer.invoke('winess:library-show-in-folder', payload),
  onLibraryChanged: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on('winess:library-changed', listener)
    return () => {
      ipcRenderer.removeListener('winess:library-changed', listener)
    }
  },
  plugins: {
    list: () => ipcRenderer.invoke('winess:plugins-list'),
    get: (pluginId) => ipcRenderer.invoke('winess:plugins-get', pluginId),
    create: (payload) => ipcRenderer.invoke('winess:plugins-create', payload),
    update: (payload) => ipcRenderer.invoke('winess:plugins-update', payload),
    delete: (pluginId) => ipcRenderer.invoke('winess:plugins-delete', pluginId),
    toggleEnabled: (payload) => ipcRenderer.invoke('winess:plugins-toggle-enabled', payload),
    toggleTool: (payload) => ipcRenderer.invoke('winess:plugins-toggle-tool', payload),
    testConnection: (payload) => ipcRenderer.invoke('winess:plugins-test-connection', payload),
    healthCheckAll: () => ipcRenderer.invoke('winess:plugins-health-check-all'),
    reconnect: (payload) => ipcRenderer.invoke('winess:plugins-reconnect', payload),
    configureLocalMachine: (payload) =>
      ipcRenderer.invoke('winess:plugins-configure-local-machine', payload),
    getMachine: () => ipcRenderer.invoke('winess:plugins-get-machine'),
    updateMachineName: (name) => ipcRenderer.invoke('winess:plugins-update-machine-name', name),
    getVaultStatus: () => ipcRenderer.invoke('winess:plugins-get-vault-status'),
    pickFolder: () => ipcRenderer.invoke('winess:plugins-pick-folder'),
    exportConfig: () => ipcRenderer.invoke('winess:plugins-export-config'),
    importConfig: (payload) => ipcRenderer.invoke('winess:plugins-import-config', payload),
    detectCliMcps: () => ipcRenderer.invoke('winess:plugins-detect-cli-mcps'),
    importDetectedMcp: (payload) => ipcRenderer.invoke('winess:plugins-import-detected-mcp', payload),
    parseJsonImport: (json) => ipcRenderer.invoke('winess:plugins-parse-json-import', json),
    getBridgeStatus: () => ipcRenderer.invoke('winess:plugins-bridge-status'),
    registerCliBridge: (cli) => ipcRenderer.invoke('winess:plugins-bridge-register-cli', cli),
    unregisterCliBridge: (cli) => ipcRenderer.invoke('winess:plugins-bridge-unregister-cli', cli),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, data: PluginRecord[]): void =>
        callback(data)
      ipcRenderer.on('winess:plugins-changed', listener)
      return () => {
        ipcRenderer.removeListener('winess:plugins-changed', listener)
      }
    }
  },
  usage: {
    getDashboard: (filter) => ipcRenderer.invoke('winess:usage-get-dashboard', filter),
    getPricing: () => ipcRenderer.invoke('winess:usage-get-pricing'),
    exportCsv: (filter) => ipcRenderer.invoke('winess:usage-export-csv', filter),
    onUpdated: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, data: UsageStoreChangeEvent): void =>
        cb(data)
      ipcRenderer.on('winess:usage-updated', listener)
      return () => {
        ipcRenderer.removeListener('winess:usage-updated', listener)
      }
    }
  },
  settings: {
    get: () => ipcRenderer.invoke('winess:settings-get'),
    update: (patch) => ipcRenderer.invoke('winess:settings-update', patch),
    pickProjectsDir: () => ipcRenderer.invoke('winess:settings-pick-projects-dir'),
    getAppearance: () => ipcRenderer.invoke('winess:settings-appearance-get'),
    updateAppearance: (patch) => ipcRenderer.invoke('winess:settings-appearance-update', patch),
    getModels: () => ipcRenderer.invoke('winess:settings-models-get'),
    updateModels: (patch) => ipcRenderer.invoke('winess:settings-models-update', patch),
    getPermissions: () => ipcRenderer.invoke('winess:settings-permissions-get'),
    updatePermissions: (patch) => ipcRenderer.invoke('winess:settings-permissions-update', patch),
    getChat: () => ipcRenderer.invoke('winess:settings-chat-get'),
    updateChat: (patch) => ipcRenderer.invoke('winess:settings-chat-update', patch),
    getNotifications: () => ipcRenderer.invoke('winess:settings-notifications-get'),
    updateNotifications: (patch) =>
      ipcRenderer.invoke('winess:settings-notifications-update', patch),
    getShortcuts: () => ipcRenderer.invoke('winess:settings-shortcuts-get'),
    updateShortcuts: (patch) => ipcRenderer.invoke('winess:settings-shortcuts-update', patch),
    getGlobalShortcutStatus: () => ipcRenderer.invoke('winess:shortcuts-global-status')
  },
  notifications: {
    test: () => ipcRenderer.invoke('winess:notifications-test'),
    markRead: (target) => ipcRenderer.invoke('winess:notifications-mark-read', target),
    onClicked: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        target: NotificationClickTarget
      ): void => callback(target)
      ipcRenderer.on('winess:notification-clicked', listener)
      return () => {
        ipcRenderer.removeListener('winess:notification-clicked', listener)
      }
    }
  },
  vault: {
    list: () => ipcRenderer.invoke('winess:vault-list'),
    getStatus: () => ipcRenderer.invoke('winess:vault-status'),
    create: (payload) => ipcRenderer.invoke('winess:vault-create', payload),
    updateMeta: (payload) => ipcRenderer.invoke('winess:vault-update-meta', payload),
    replaceValue: (payload) => ipcRenderer.invoke('winess:vault-replace-value', payload),
    delete: (payload) => ipcRenderer.invoke('winess:vault-delete', payload),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, secrets: VaultSecretMeta[]): void =>
        callback(secrets)
      ipcRenderer.on('winess:vault-changed', listener)
      return () => {
        ipcRenderer.removeListener('winess:vault-changed', listener)
      }
    }
  },
  privacy: {
    getUsage: () => ipcRenderer.invoke('winess:privacy-usage'),
    openDir: () => ipcRenderer.invoke('winess:privacy-open-dir'),
    exportDiagnostic: (options) => ipcRenderer.invoke('winess:privacy-export', options),
    showLastExport: () => ipcRenderer.invoke('winess:privacy-show-export'),
    clear: (request) => ipcRenderer.invoke('winess:privacy-clear', request)
  },
  about: {
    getInfo: () => ipcRenderer.invoke('winess:about-get-info'),
    openPath: (request) => ipcRenderer.invoke('winess:about-open-path', request),
    copyDiagnostic: () => ipcRenderer.invoke('winess:about-copy-diagnostic'),
    openExternal: (request) => ipcRenderer.invoke('winess:about-open-external', request)
  },
  updater: {
    getState: () => ipcRenderer.invoke('winess:updater-get-state'),
    check: () => ipcRenderer.invoke('winess:updater-check'),
    download: () => ipcRenderer.invoke('winess:updater-download'),
    install: () => ipcRenderer.invoke('winess:updater-install'),
    openReleases: () => ipcRenderer.invoke('winess:updater-open-releases'),
    onStatus: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: UpdaterState): void =>
        callback(state)
      ipcRenderer.on('winess:updater-status', listener)
      return () => {
        ipcRenderer.removeListener('winess:updater-status', listener)
      }
    }
  },
  kanbanChanges: {
    get: (payload) => ipcRenderer.invoke('winess:kanban-changes-get', payload),
    getDiff: (payload) => ipcRenderer.invoke('winess:kanban-changes-diff', payload),
    openEditor: (payload) => ipcRenderer.invoke('winess:kanban-changes-open-editor', payload),
    showInFolder: (payload) => ipcRenderer.invoke('winess:kanban-changes-show-in-folder', payload),
    onUpdated: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        summary: KanbanCardChangesSummary
      ): void => callback(summary)
      ipcRenderer.on('winess:kanban-changes-updated', listener)
      return () => {
        ipcRenderer.removeListener('winess:kanban-changes-updated', listener)
      }
    }
  },
  terminal: {
    open: (projectId: string): Promise<TerminalSessionSnapshot> =>
      ipcRenderer.invoke('winess:terminal-open', { projectId }),
    write: (
      projectId: string,
      sessionId: string,
      data: string
    ): Promise<TerminalActionResult> =>
      ipcRenderer.invoke('winess:terminal-write', { projectId, sessionId, data }),
    interrupt: (projectId: string, sessionId: string): Promise<TerminalActionResult> =>
      ipcRenderer.invoke('winess:terminal-interrupt', { projectId, sessionId }),
    clear: (projectId: string, sessionId: string): Promise<TerminalActionResult> =>
      ipcRenderer.invoke('winess:terminal-clear', { projectId, sessionId }),
    close: (projectId: string, sessionId: string): Promise<TerminalActionResult> =>
      ipcRenderer.invoke('winess:terminal-close', { projectId, sessionId }),
    restart: (projectId: string): Promise<TerminalSessionSnapshot> =>
      ipcRenderer.invoke('winess:terminal-restart', { projectId }),
    onEvent: (callback: (event: TerminalStreamEvent) => void): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        streamEvent: TerminalStreamEvent
      ): void => callback(streamEvent)
      ipcRenderer.on('winess:terminal-event', listener)
      return () => {
        ipcRenderer.removeListener('winess:terminal-event', listener)
      }
    }
  },
  browserOpenExternal: (url: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('winess:browser-open-external', { url })
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('winessAPI', winessAPI)
  } catch (error) {
    console.error('[Winess Preload] Failed to expose contextBridge:', error)
  }
} else {
  // @ts-ignore fallback if contextIsolation disabled
  window.winessAPI = winessAPI
}
