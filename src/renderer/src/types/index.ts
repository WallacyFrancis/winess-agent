export type AgentId =
  | 'claude'
  | 'cursor'
  | 'gemini'
  | 'codex'
  | 'antigravity'
  /** @deprecated Retired provider kept for reading historical usage/session records only. */
  | 'kimika'

export type RoutingMode = 'AUTO' | 'MANUAL'

export type SidebarSectionId =
  | 'sessions'
  | 'projects'
  | 'files'
  | 'kanban'
  | 'agents'
  | 'skills'
  | 'plugins'
  | 'dashboard'

export type AgentQuotaStatus = 'ready' | 'running' | 'exhausted' | 'unavailable'

export interface AgentInfo {
  id: AgentId
  name: string
  command: string
  resolvedPath: string | null
  available: boolean
  version: string | null
  description: string
  enabled: boolean
  quotaStatus: AgentQuotaStatus
  lastError?: string
}

export interface ProviderModelOption {
  id: string
  label: string
  description?: string
  isDefault?: boolean
}

export interface ProjectWorkspaceState {
  panelOpen: boolean
  panelWidth: number
  activeTab: string
  splitRatio: number
  browserUrl?: string
}

export type {
  TerminalSessionStatus,
  TerminalSessionSnapshot,
  TerminalStreamEvent,
  TerminalActionResult
} from '../../../shared/workspaceTerminal'

export type { BrowserUrlNormalizationResult } from '../../../shared/workspaceBrowser'

export interface Project {
  id: string
  name: string
  path: string
  createdAt: string
  lastOpenedAt: string
  missing?: boolean
  workspace?: ProjectWorkspaceState
}

export interface FileEntry {
  name: string
  relativePath: string
  isDirectory: boolean
  size?: number
}

export interface ReadFileResult {
  content?: string
  tooLarge?: boolean
  isBinary?: boolean
  size: number
  relativePath: string
}

export interface FsChangeEvent {
  event: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir'
  path: string
  relativePath: string
}

export interface OpenEditorResult {
  ok: boolean
  error?: string
}

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'models'
  | 'permissions'
  | 'vault'
  | 'chat'
  | 'notifications'
  | 'shortcuts'
  | 'privacy'
  | 'about'

export interface GeneralSettings {
  language: 'pt-BR'
  defaultProjectsDir: string
  openAtLogin: boolean
  startMinimized: boolean
  closeToTray: boolean
  globalShortcut: string
  onOpen: 'resume' | 'new-chat'
  confirmQuitWithRunningAgents: boolean
}

export type GeneralSettingsUpdatePatch = Partial<Omit<GeneralSettings, 'defaultProjectsDir'>>

export type AppearanceTheme = 'dark' | 'light' | 'system'
export type AppearanceAccent = 'indigo' | 'violet' | 'blue' | 'green' | 'amber' | 'pink'
export type AppearanceFontSize = 'small' | 'default' | 'large'
export type AppearanceCodeFont = 'jetbrains-mono' | 'system-mono'
export type AppearanceCodeFontSize = 12 | 13 | 14
export type AppearanceDensity = 'comfortable' | 'compact'

export interface AppearanceSettings {
  theme: AppearanceTheme
  accent: AppearanceAccent
  fontSize: AppearanceFontSize
  codeFont: AppearanceCodeFont
  codeFontSize: AppearanceCodeFontSize
  density: AppearanceDensity
  reduceMotion: boolean
  startSidebarCollapsed: boolean
}

export type AppearanceSettingsUpdatePatch = Partial<AppearanceSettings>

export interface ModelsSettings {
  enabledAgents: AgentId[]
  agentPriority: AgentId[] // fila AUTO completa, sem kimika
  selectedModels: Partial<Record<AgentId, string>> // '' = Padrão da CLI
  hiddenModels: Partial<Record<AgentId, string[]>>
  providerSecretRefs?: Partial<Record<AgentId, string>> // {{cofre:<slug>}}
}

export type ModelsSettingsUpdatePatch = Partial<ModelsSettings>

/** Alias de compatibilidade para consumidores que referenciam ModelsSettingsPatch. */
export type ModelsSettingsPatch = ModelsSettingsUpdatePatch

export type PermissionAction = 'allow' | 'ask' | 'deny'

export type PermissionActionId =
  | 'readFiles'
  | 'writeFiles'
  | 'deleteFiles'
  | 'executeCommands'
  | 'webAccess'
  | 'usePlugins'
  | 'useVault'

export type PermissionPresetLevel = 'always-ask' | 'balanced' | 'automatic'
export type PermissionLevel = PermissionPresetLevel | 'custom'

export type PermissionActionsMap = Record<PermissionActionId, PermissionAction>

export interface PermissionsSettings {
  level: PermissionLevel
  actions: PermissionActionsMap
  restrictToProject: boolean
  allowedCommands: string[]
  blockedCommands: string[]
}

export interface PermissionsSettingsUpdatePatch {
  level?: PermissionLevel
  actions?: Partial<PermissionActionsMap>
  restrictToProject?: boolean
  allowedCommands?: string[]
  blockedCommands?: string[]
}

export interface AgentPermissionsOverride {
  level?: PermissionLevel
  actions?: Partial<PermissionActionsMap>
  restrictToProject?: boolean
  allowedCommands?: string[]
  blockedCommands?: string[]
}

export interface EffectivePermissions extends PermissionsSettings {
  source: 'global' | 'agent'
}

export type ChatSendKey = 'enter' | 'ctrl-enter'
export type ChatContextMessagesCount = 5 | 10 | 20 | 50

export interface ChatSettings {
  sendKey: ChatSendKey
  defaultMode: RoutingMode
  manualAgentId: AgentId
  manualModelId: string // '' = Padrão da CLI
  contextMessages: ChatContextMessagesCount
  includeMemory: boolean
  includeProjectSkills: boolean
  showMessageTimestamps: boolean
  wrapCodeBlocks: boolean
  showProviderInResponses: boolean
}

export type ChatSettingsUpdatePatch = Partial<ChatSettings>

export type NotificationChatMinDurationSec = 10 | 15 | 30 | 60 | 120
export type NotificationRoutineFilter = 'always' | 'failures-only'
export type NotificationPauseMode = 'none' | '1h' | 'tomorrow' | 'indefinite'
export type NotificationToastDuration = 'short' | 'normal' | 'persistent'

export interface NotificationsSettings {
  enabled: boolean
  onlyInBackground: boolean
  sound: boolean
  chatCompleted: boolean
  chatMinDurationSec: NotificationChatMinDurationSec
  agentFinished: boolean
  routineRan: boolean
  routineFilter: NotificationRoutineFilter
  cliError: boolean
  kanbanDueReminder: boolean
  pauseMode: NotificationPauseMode
  pausedUntil: string | null
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  showPreview: boolean
  clickOpensTarget: boolean
  unreadBadge: boolean
  toastDuration: NotificationToastDuration
}

export type NotificationsSettingsUpdatePatch = Partial<NotificationsSettings>

export type NotificationClickTarget =
  | { kind: 'session'; sessionId: string; projectId?: string }
  | { kind: 'agent'; agentId: string; runId?: string; tab?: 'chat' | 'runs' | 'schedule' }
  | { kind: 'kanbanCard'; projectId: string; cardId: string }

export interface NotificationTestResult {
  ok: boolean
  reason?: string
}

export type ShortcutGroupId = 'general' | 'chat' | 'workspace' | 'kanban'

export type ShortcutActionId =
  | 'general.newChat'
  | 'general.openSettings'
  | 'general.showAllShortcuts'
  | 'general.closeSettings'
  | 'general.toggleSidebar'
  | 'chat.searchFiles'
  | 'workspace.togglePanel'
  | 'workspace.switchPanelTab'
  | 'kanban.search'
  | 'kanban.newTask'
  | 'kanban.runCard'
  | 'kanban.deleteCard'

export type ShortcutOverrideValue = string | null

export interface ShortcutsSettings {
  overrides: Partial<Record<ShortcutActionId, ShortcutOverrideValue>>
  singleKeyKanban: boolean
}

export interface ShortcutsSettingsUpdatePatch {
  overrides?: Partial<Record<ShortcutActionId, ShortcutOverrideValue>>
  singleKeyKanban?: boolean
}

export interface GlobalShortcutStatus {
  accelerator: string
  registered: boolean
}

export interface WinessConfig {
  version: string
  createdAt: string
  updatedAt: string
  routingMode: RoutingMode
  selectedAgentId: AgentId
  selectedModels?: Partial<Record<AgentId, string>>
  hiddenModels?: Partial<Record<AgentId, string[]>>
  providerSecretRefs?: Partial<Record<AgentId, string>>
  enabledAgents: AgentId[]
  agentPriority: AgentId[]
  workingDirectory: string
  activeProjectId?: string
  editorCommand?: string
  /** Ausente: nunca perguntado. String vazia: perguntado e deixado em branco. */
  userDisplayName?: string
  general?: GeneralSettings
  appearance?: AppearanceSettings
  permissions?: PermissionsSettings
  chat?: ChatSettings
  notifications?: NotificationsSettings
  shortcuts?: ShortcutsSettings
  detectedAgents: Record<
    string,
    {
      resolvedPath: string | null
      version: string | null
      available: boolean
    }
  >
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'router'
  content: string
  timestamp: string
  agentId?: AgentId
  agentName?: string
  isStreaming?: boolean
  isError?: boolean
  failoverFrom?: AgentId
  failoverTo?: AgentId
  attachments?: ChatAttachment[]
}

export interface ChatSession {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  projectId?: string
  kanbanCardId?: string
  agentProfileId?: string
  agentRunId?: string
  titleEditedByUser?: boolean
  workingDirectory?: string
  messages: ChatMessage[]
}

export type KanbanColumnRole = 'running' | 'review'
export type KanbanColumnColor =
  | 'default'
  | 'gray'
  | 'brown'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red'
export type KanbanPriority = 'none' | 'low' | 'medium' | 'high' | 'urgent'
export type KanbanAgentStatus = 'idle' | 'running' | 'done' | 'error'

export interface KanbanColumn {
  id: string
  title: string
  emoji?: string
  color: KanbanColumnColor
  role?: KanbanColumnRole
  cardIds: string[]
}

export interface KanbanChecklistItem {
  id: string
  text: string
  done: boolean
}

export interface KanbanDueReminder {
  minutesBefore: 30
  armedAt: string
}

export interface KanbanCard {
  id: string
  number: number
  title: string
  description: string
  emoji?: string
  priority: KanbanPriority
  labels: string[]
  dueAt?: string
  dueHasTime?: boolean
  dueReminder?: KanbanDueReminder
  agentId?: AgentId
  customAgentId?: string
  checklist: KanbanChecklistItem[]
  linkedSessionId?: string
  agentStatus: KanbanAgentStatus
  agentModel?: string
  agentStartedAt?: string
  agentFinishedAt?: string
  lastRequestId?: string
  lastError?: string
  createdAt: string
  updatedAt: string
}

export interface KanbanBoard {
  version: 1
  projectId: string
  columns: KanbanColumn[]
  cards: Record<string, KanbanCard>
  nextNumber: number
  updatedAt: string
}

export type AgentExecutionMode = 'auto' | 'manual'
export type AgentEffort = 'low' | 'medium' | 'high'
export type AgentToolId = 'read_files' | 'write_files' | 'terminal' | 'browser' | 'git'

export interface AgentKnowledgeItem {
  id: string
  path: string
  kind: 'file' | 'directory'
  label: string
}

export type AgentRoutineFrequency = 'interval' | 'daily' | 'weekly'
export type AgentIntervalUnit = 'minutes' | 'hours'
export type AgentMissedPolicy = 'run-on-open' | 'skip'

export interface AgentRoutine {
  enabled: boolean
  frequency: AgentRoutineFrequency
  intervalValue?: number
  intervalUnit?: AgentIntervalUnit
  timeOfDay?: string
  weekday?: number
  missedPolicy: AgentMissedPolicy
  prompt: string
  lastRunAt?: string
  nextRunAt?: string
}

export interface AgentProfile {
  id: string
  name: string
  emoji: string
  description?: string
  cliId: AgentId
  modelId: string
  modelLabel?: string
  mode: AgentExecutionMode
  effort: AgentEffort
  scopeProjectId: string | null
  tools: AgentToolId[]
  pluginIds?: string[]
  vaultEnv?: AgentVaultEnvMapping[]
  permissions?: AgentPermissionsOverride | null
  instructions: string
  knowledge: AgentKnowledgeItem[]
  routine: AgentRoutine | null
  createdAt: string
  updatedAt: string
}

export type AgentRunStatus =
  | 'running'
  | 'completed'
  | 'error'
  | 'interrupted'
  | 'skipped_running'

export type AgentRunTrigger = 'schedule' | 'recovered' | 'manual' | 'kanban'

export interface AgentRunRecord {
  id: string
  agentId: string
  cliId: AgentId
  modelId: string
  modelLabel: string
  effort: AgentEffort
  mode: AgentExecutionMode
  trigger: AgentRunTrigger
  status: AgentRunStatus
  startedAt: string
  finishedAt?: string
  durationMs?: number
  prompt: string
  cwd: string
  summary: string
  output: string
  outputTruncated?: boolean
  error?: string
  linkedChatSessionId?: string
  kanbanCardId?: string
  kanbanProjectId?: string
}

export interface CliModelOption {
  id: string
  label: string
  description?: string
  isDefault?: boolean
}

export interface CliModelsCacheEntry {
  agentId: AgentId
  fetchedAt: string
  source: 'cli' | 'codex-cache' | 'claude-cache' | 'none' | 'error'
  models: CliModelOption[]
  error?: string
}

export type CliModelsCacheMap = Partial<Record<AgentId, CliModelsCacheEntry>>

export interface AgentRunStreamEvent {
  runId: string
  agentId: string
  chunk: string
  stream: 'stdout' | 'stderr'
}

export interface StreamEvent {
  requestId: string
  sessionId: string
  type: 'start' | 'stdout' | 'stderr' | 'failover' | 'done' | 'error'
  agentId: AgentId
  agentName: string
  chunk?: string
  errorCode?: 'CWD_NOT_FOUND' | 'MODEL_UNAVAILABLE'
  failoverFrom?: AgentId
  failoverTo?: AgentId
  notice?: string
  exitCode?: number | null
}

export interface SendPromptPayload {
  requestId: string
  sessionId: string
  prompt: string
  history: Array<{ role: 'user' | 'assistant' | 'router'; content: string; agentName?: string }>
  projectId?: string
  workingDirectory?: string
  overrideWorkingDirectory?: string
  agentId?: AgentId
  agentProfileId?: string
  kanbanCardId?: string
  kanbanProjectId?: string
  model?: string
  disableFailover?: boolean
  simulateQuotaErrorOnFirstAgent?: boolean
  attachments?: ChatAttachment[]
}

export type SkillTriggerMode = 'auto' | 'always' | 'manual'
export type SkillApplicabilityMode = 'all' | 'linked'
export type SkillSourceKind = 'manual' | 'git' | 'url' | 'folder'

export interface SkillSource {
  kind: SkillSourceKind
  repoUrl?: string
  subpath?: string
  branch?: string
  url?: string
  originalPath?: string
  importedAt?: string
}

export interface SkillAuxFile {
  relativePath: string
  size?: number
}

export interface SkillRecord {
  id: string
  name: string
  emoji: string
  whenToUse: string
  scopeProjectId: string | null
  trigger: SkillTriggerMode
  appliesTo: SkillApplicabilityMode
  enabled: boolean
  agentIds: string[]
  instructions: string
  files: SkillAuxFile[]
  source: SkillSource
  createdAt: string
  updatedAt: string
}

export interface DetectedSkillPreview {
  name: string
  emoji: string
  whenToUse: string
  instructions: string
  files: SkillAuxFile[]
  subpath?: string
  source: SkillSource
}

export interface SkillImportDetectResult {
  ok: boolean
  skills?: DetectedSkillPreview[]
  error?: string
}

export interface SkillSavePayload {
  id?: string
  name: string
  emoji: string
  whenToUse: string
  scopeProjectId: string | null
  trigger: SkillTriggerMode
  appliesTo?: SkillApplicabilityMode
  enabled?: boolean
  agentIds: string[]
  instructions: string
  files?: SkillAuxFile[]
  source?: SkillSource
  stagedAuxFilePaths?: string[]
  removedAuxRelativePaths?: string[]
}

export interface SkillImportDetectPayload {
  kind: 'git' | 'url' | 'folder'
  repoUrl?: string
  subpath?: string
  url?: string
  folderPath?: string
}

export interface SkillImportExecutePayload extends SkillImportDetectPayload {
  scopeProjectId?: string | null
  selectedSubpaths?: string[]
}

export type LibraryOrigin = 'uploaded' | 'ai'

export type LibraryFileCategory =
  | 'image'
  | 'code'
  | 'document'
  | 'spreadsheet'
  | 'audio'
  | 'other'

export type LibrarySourceStatus = 'synced' | 'modified' | 'missing'

export type LibraryPreviewKind = 'code' | 'csv' | 'image' | 'pdf' | 'audio' | 'binary' | 'other'

export interface LibraryFileVersion {
  version: number
  storedPath: string
  size: number
  sha256: string
  createdAt: string
  sessionId?: string
  model?: string
  cli?: AgentId
}

export interface LibraryFileItem {
  id: string
  name: string
  extension: string
  mimeType: string
  category: LibraryFileCategory
  size: number
  origin: LibraryOrigin
  sessionId?: string
  sessionIds?: string[]
  projectId?: string
  model?: string
  cli?: AgentId
  originalPath?: string
  versions: LibraryFileVersion[]
  favorite: boolean
  tags: string[]
  createdAt: string
  updatedAt: string
  sourceStatus?: LibrarySourceStatus
}

export interface LibraryDiskUsage {
  totalBytes: number
  fileCount: number
  libraryPath: string
}

export interface LibraryPreviewResult {
  kind: LibraryPreviewKind
  content?: string
  csvRows?: string[][]
  mediaUrl?: string
  mimeType: string
  size: number
  truncated?: boolean
  isBinary?: boolean
}

export interface ChatAttachment {
  libraryItemId: string
  name: string
  size: number
  category: LibraryFileCategory
  mimeType: string
  storedPath: string
}

export interface LibraryUploadMeta {
  sessionId?: string
  projectId?: string
  model?: string
  cli?: AgentId
  tags?: string[]
}

export interface LibraryUpdatePayload {
  id: string
  favorite?: boolean
  tags?: string[]
}

export interface LibraryPickedFile {
  token: string
  name: string
  size: number
}

export interface LibraryPickAndUploadResult {
  uploaded: LibraryFileItem[]
  oversized: string[]
  errors: string[]
}

// ---------------------------------------------------------------------------
// Plugins (MCP) Types
// ---------------------------------------------------------------------------

export type PluginTransportType = 'stdio' | 'http'
export type PluginAuthType = 'none' | 'token'
export type PluginAvailabilityScope = 'all' | 'agents' | 'project'
export type PluginToolAccess = 'read' | 'write'
export type PluginStatus = 'connected' | 'expired' | 'error' | 'unavailable'

export interface PluginAvailability {
  scope: PluginAvailabilityScope
  agentIds?: string[]
  projectId?: string
}

export interface PluginTool {
  name: string
  description?: string
  enabled: boolean
  access: PluginToolAccess
}

export interface PluginRecord {
  id: string
  name: string
  icon: string
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  envNames: string[]
  envValues?: Record<string, string>
  headerNames: string[]
  headerValues?: Record<string, string>
  secretRefs: Record<string, string>
  authType: PluginAuthType
  availability: PluginAvailability
  machineScope: 'all' | string
  machineName?: string
  enabled: boolean
  tools: PluginTool[]
  status: PluginStatus
  lastError?: string
  lastTestedAt?: string
  createdAt: string
  updatedAt: string
}

export interface MachineIdentity {
  id: string
  name: string
  hostname: string
  createdAt: string
  updatedAt: string
}

export interface PluginVaultStatus {
  backend: string
  isBasicText: boolean
  encryptionAvailable: boolean
}

export interface PluginDraftInput {
  name: string
  icon?: string
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
  secretKeys?: string[]
  authType?: PluginAuthType
  authToken?: string
  availability?: PluginAvailability
  machineScope?: 'all' | string
  enabled?: boolean
  tools?: PluginTool[]
  allowBasicText?: boolean
}

export interface PluginUpdatePayload extends Partial<PluginDraftInput> {
  id: string
  removedEnvNames?: string[]
  removedHeaderNames?: string[]
  clearAuthToken?: boolean
}

export interface PluginMutationResult {
  ok: boolean
  plugin?: PluginRecord
  error?: string
  requiresBasicTextConfirm?: boolean
}

export interface PluginTestResult {
  ok: boolean
  status: PluginStatus
  tools?: PluginTool[]
  error?: string
  testedAt: string
  durationMs?: number
}

export type PluginTestPayload =
  | { pluginId: string; timeoutMs?: number }
  | { draft: PluginDraftInput; existingPluginId?: string; timeoutMs?: number }

export interface PluginReconnectPayload {
  pluginId: string
  authToken?: string
  secrets?: Record<string, string>
  allowBasicText?: boolean
}

export interface PluginReconnectResult extends PluginMutationResult {
  testResult?: PluginTestResult
}

export interface PluginConfigureLocalPayload {
  pluginId: string
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
  secretKeys?: string[]
  authToken?: string
  machineScope?: 'all' | string
  allowBasicText?: boolean
}

export interface PluginExportBundle {
  version: 1
  exportedAt: string
  sourceMachineId: string
  sourceMachineName: string
  plugins: PluginRecord[]
}

export interface PluginImportConfigPayload {
  json: string
  mode?: 'merge' | 'replace'
}

export interface PluginImportConfigResult {
  ok: boolean
  importedCount: number
  skippedCount: number
  pluginsNeedingSecrets: string[]
  plugins?: PluginRecord[]
  error?: string
}

export type DetectedCliSourceKind = 'agy' | 'codex' | 'cursor-global' | 'cursor-project'

export interface DetectedCliMcpEntry {
  id: string
  name: string
  source: DetectedCliSourceKind
  sourceLabel: string
  configPath: string
  projectId?: string
  projectName?: string
  projectPath?: string
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  envNames: string[]
  headerNames: string[]
  hasPlaintextSecrets: boolean
  secretKeys: string[]
  alreadyImported: boolean
  existingPluginId?: string
}

export interface ImportDetectedMcpPayload {
  source: DetectedCliSourceKind
  name: string
  configPath: string
  projectId?: string
  removeFromCli?: boolean
  availability?: PluginAvailability
  machineScope?: 'all' | string
  allowBasicText?: boolean
}

export interface ImportDetectedMcpResult extends PluginMutationResult {
  backupPath?: string
  removedFromCli?: boolean
  testResult?: PluginTestResult
}

export interface ParsedJsonMcpEntry {
  name: string
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  env: Record<string, string>
  headers: Record<string, string>
  secretKeys: string[]
  hasPlaintextSecrets: boolean
}

export interface ParseJsonImportResult {
  ok: boolean
  entries?: ParsedJsonMcpEntry[]
  error?: string
}

export type BridgeCliId = 'agy' | 'codex' | 'cursor'

export interface BridgeCliRegistration {
  cli: BridgeCliId
  label: string
  configPath: string
  configExists: boolean
  registered: boolean
  error?: string
}

export interface PluginBridgeStatus {
  running: boolean
  url?: string
  port?: number
  tokenConfigured: boolean
  activePluginCount: number
  activeToolCount: number
  clis: BridgeCliRegistration[]
  lastError?: string
}

export interface BridgeRegisterResult {
  ok: boolean
  cli: BridgeCliId
  configPath?: string
  backupPath?: string
  error?: string
}

// ---------------------------------------------------------------------------
// Vault (Cofre)
// ---------------------------------------------------------------------------

export type VaultSecretType = 'api-key' | 'token' | 'password' | 'login'

export type VaultConsumerKind = 'model' | 'agent' | 'plugin'

export interface VaultConsumerRef {
  kind: VaultConsumerKind
  id: string
  label: string
  detail?: string
}

export interface VaultSecretMeta {
  id: string
  name: string
  slug: string
  type: VaultSecretType
  username?: string
  url?: string
  description?: string
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
  usedBy: VaultConsumerRef[]
}

export interface VaultStatus {
  backend: string
  isBasicText: boolean
  encryptionAvailable: boolean
}

export interface VaultCreatePayload {
  type: VaultSecretType
  name: string
  slug?: string
  value: string
  username?: string
  url?: string
  description?: string
  allowBasicText?: boolean
}

export interface VaultUpdateMetaPayload {
  id: string
  type?: VaultSecretType
  name?: string
  username?: string
  url?: string
  description?: string
}

export interface VaultReplaceValuePayload {
  id: string
  value: string
  allowBasicText?: boolean
}

export interface VaultDeletePayload {
  id: string
}

export interface VaultMutationResult {
  ok: boolean
  secret?: VaultSecretMeta
  secrets?: VaultSecretMeta[]
  error?: string
  code?: string
}

export interface AgentVaultEnvMapping {
  name: string
  secret: string // {{cofre:<slug>}}
}

export type {
  KanbanFileChangeStatus,
  KanbanChangesTrackMode,
  KanbanChangedFileEntry,
  KanbanCardChangesSummary,
  KanbanFileDiffKind,
  KanbanFileDiffResult,
  KanbanCardRef,
  KanbanFileActionPayload,
  KanbanChangesShowFolderResult
} from '../../../shared/kanbanChanges'
