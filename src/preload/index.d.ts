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
  ChatSettings,
  ChatSettingsUpdatePatch,
  ChatSession,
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
  StreamEvent,
  TerminalActionResult,
  TerminalSessionSnapshot,
  TerminalStreamEvent,
  VaultCreatePayload,
  VaultDeletePayload,
  VaultMutationResult,
  VaultReplaceValuePayload,
  VaultSecretMeta,
  VaultStatus,
  VaultUpdateMetaPayload,
  WinessConfig
} from '../renderer/src/types'
import {
  PricingTableSnapshot,
  UsageDashboardData,
  UsageDashboardFilter,
  UsageExportCsvResult,
  UsageStoreChangeEvent
} from '../renderer/src/types/usage'

export * from '../renderer/src/types/usage'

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

  // Projects API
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

  // File System & Workspace API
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

export interface WinessVaultAPI {
  list: () => Promise<VaultSecretMeta[]>
  getStatus: () => Promise<VaultStatus>
  create: (payload: VaultCreatePayload) => Promise<VaultMutationResult>
  updateMeta: (payload: VaultUpdateMetaPayload) => Promise<VaultMutationResult>
  replaceValue: (payload: VaultReplaceValuePayload) => Promise<VaultMutationResult>
  delete: (payload: VaultDeletePayload) => Promise<VaultMutationResult>
  onChanged: (callback: (secrets: VaultSecretMeta[]) => void) => () => void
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

export interface WinessKanbanChangesAPI {
  get: (payload: KanbanCardRef) => Promise<KanbanCardChangesSummary | null>
  getDiff: (payload: KanbanFileActionPayload) => Promise<KanbanFileDiffResult>
  openEditor: (payload: KanbanFileActionPayload) => Promise<OpenEditorResult>
  showInFolder: (payload: KanbanFileActionPayload) => Promise<KanbanChangesShowFolderResult>
  onUpdated: (callback: (summary: KanbanCardChangesSummary) => void) => () => void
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

declare global {
  interface Window {
    winessAPI: WinessBridgeAPI
  }
}
