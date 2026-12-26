import fs from 'fs'
import path from 'path'
import os from 'os'
import { maskSecrets } from '../vault/mask'
import { isAllowedBrowserUrl } from '../../shared/workspaceBrowser'
import {
  AgentId,
  AgentInfo,
  AppearanceSettings,
  ChatSettings,
  PermissionsSettings,
  ChatSession,
  GeneralSettings,
  KanbanBoard,
  ModelsSettings,
  NotificationsSettings,
  Project,
  ProjectWorkspaceState,
  RoutingMode,
  ShortcutsSettings,
  WinessConfig
} from '../../renderer/src/types'
import {
  DEFAULT_AGENT_PRIORITY,
  isActiveAgentId,
  migrateWinessConfig,
  resolveFallbackAgentId
} from '../../shared/agents'
import {
  areAppearanceSettingsEqual,
  areChatSettingsEqual,
  areGeneralSettingsEqual,
  areNotificationsSettingsEqual,
  arePermissionsSettingsEqual,
  areShortcutsSettingsEqual,
  findCoveringBlockedPrefix,
  normalizeAppearanceSettings,
  normalizeChatSettings,
  normalizeNotificationsSettings,
  normalizePermissionsSettings,
  normalizeShortcutsSettings,
  PERMISSION_LEVEL_PRESETS,
  validateChatSettingsPatch,
  validateNotificationsSettingsPatch,
  validatePermissionsSettingsPatch,
  validateShortcutsSettingsPatch,
  normalizeGeneralSettingsWithFallback,
  normalizeModelsSettings,
  validateAppearanceSettingsPatch,
  validateGeneralSettingsPatch,
  ValidateGeneralSettingsPatchOptions,
  validateModelsSettingsPatch
} from '../../shared/settings'
import { normalizeUserDisplayName, validateUserDisplayName } from '../../shared/userProfile'

export {
  normalizeAppearanceSettings,
  normalizeChatSettings,
  normalizeModelsSettings,
  normalizePermissionsSettings,
  normalizeShortcutsSettings
}

export const WINESS_DIR = path.join(os.homedir(), '.winess')
export const CONFIG_PATH = path.join(WINESS_DIR, 'config.json')
export const MEMORY_PATH = path.join(WINESS_DIR, 'MEMORY.md')
export const SESSIONS_PATH = path.join(WINESS_DIR, 'sessions.json')
export const PROJECTS_PATH = path.join(WINESS_DIR, 'projects.json')
export const KANBAN_PATH = path.join(WINESS_DIR, 'kanban.json')
export const KANBAN_CHANGES_PATH = path.join(WINESS_DIR, 'kanban-changes.json')
export const KANBAN_REMINDERS_PATH = path.join(WINESS_DIR, 'kanban-reminders.json')

export interface KanbanStoreFile {
  version: 1
  boards: Record<string, KanbanBoard>
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
  fs.renameSync(tmpPath, filePath)
}

export function resolveDefaultProjectsDir(homeDir = os.homedir()): string {
  const docsDir = path.join(homeDir, 'Documentos')
  try {
    if (fs.existsSync(docsDir) && fs.statSync(docsDir).isDirectory()) {
      return docsDir
    }
  } catch {
    // Fallback to homeDir when Documentos cannot be inspected
  }
  return homeDir
}

export function normalizeGeneralSettings(
  raw: unknown,
  fallbackProjectsDir = resolveDefaultProjectsDir()
): GeneralSettings {
  return normalizeGeneralSettingsWithFallback(raw, fallbackProjectsDir)
}

export const DEFAULT_MEMORY_TEMPLATE = `# Winess Agent — Long-Term Memory (MEMORY.md)

> This file is automatically injected as base context into every prompt dispatched by Winess Agent to local AI CLIs.

## 1. Technical Guidelines & Coding Standards
- Prioritize clean, modular, strongly-typed code (TypeScript strict mode where applicable) with no hidden side effects.
- Write all code identifiers, variables, function names, file names, comments, and technical instructions in English.
- Follow existing repository conventions and tooling (ESLint, Prettier, Tailwind CSS, etc.).
- Avoid unnecessary dependencies; prefer native platform APIs or libraries already installed in the project.
- Handle errors explicitly with clear, actionable messages.

## 2. Communication Style & Workflow
- Respond concisely, directly, and technically.
- When proposing code changes, present concise diffs or code blocks highlighting what changed and why.
- Avoid verbose introductions; focus on practical solutions, root causes, and verification steps.

## 3. Developer Preferences & Habits
- Primary environment: Linux Desktop with multiple local AI CLI agents (Cursor Agent, Codex, Antigravity, Gemini CLI, Claude Code).
- Preference for decoupled architectures, safe subprocess execution, and context preservation across development sessions.
- Always preserve relevant existing comments and maintain architectural consistency across the codebase.
`

export class StorageManager {
  ensureDir(): void {
    if (!fs.existsSync(WINESS_DIR)) {
      fs.mkdirSync(WINESS_DIR, { recursive: true })
    }
  }

  hasConfig(): boolean {
    return fs.existsSync(CONFIG_PATH)
  }

  getConfig(): WinessConfig | null {
    if (!fs.existsSync(CONFIG_PATH)) {
      return null
    }
    try {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf-8')
      const parsed = JSON.parse(raw)
      const migrated = migrateWinessConfig(parsed, os.homedir())
      if (!migrated) {
        return null
      }
      const normalizedGeneral = normalizeGeneralSettings(migrated.config.general)
      const generalChanged = !areGeneralSettingsEqual(migrated.config.general, normalizedGeneral)
      const normalizedAppearance = normalizeAppearanceSettings(migrated.config.appearance)
      const appearanceChanged = !areAppearanceSettingsEqual(
        migrated.config.appearance,
        normalizedAppearance
      )
      const hasPermissionsField = migrated.config.permissions !== undefined
      const normalizedPermissions = hasPermissionsField
        ? normalizePermissionsSettings(migrated.config.permissions)
        : undefined
      const permissionsChanged =
        hasPermissionsField &&
        normalizedPermissions !== undefined &&
        !arePermissionsSettingsEqual(migrated.config.permissions, normalizedPermissions)
      const hasChatField = migrated.config.chat !== undefined
      const normalizedChat = hasChatField ? normalizeChatSettings(migrated.config.chat) : undefined
      const chatChanged =
        hasChatField &&
        normalizedChat !== undefined &&
        !areChatSettingsEqual(migrated.config.chat, normalizedChat)
      const hasNotificationsField = migrated.config.notifications !== undefined
      const normalizedNotifications = hasNotificationsField
        ? normalizeNotificationsSettings(migrated.config.notifications)
        : undefined
      const notificationsChanged =
        hasNotificationsField &&
        normalizedNotifications !== undefined &&
        !areNotificationsSettingsEqual(migrated.config.notifications, normalizedNotifications)
      const hasShortcutsField = migrated.config.shortcuts !== undefined
      const normalizedShortcuts = hasShortcutsField
        ? normalizeShortcutsSettings(migrated.config.shortcuts)
        : undefined
      const shortcutsChanged =
        hasShortcutsField &&
        normalizedShortcuts !== undefined &&
        !areShortcutsSettingsEqual(migrated.config.shortcuts, normalizedShortcuts)
      // Sem o campo, nada muda; um valor que não é texto é removido para perguntar de novo.
      const rawUserName: unknown = migrated.config.userDisplayName
      let userNameChanged = false
      if (rawUserName !== undefined) {
        if (typeof rawUserName !== 'string') {
          delete migrated.config.userDisplayName
          userNameChanged = true
        } else {
          const normalizedUserName = normalizeUserDisplayName(rawUserName)
          userNameChanged = normalizedUserName !== rawUserName
          migrated.config.userDisplayName = normalizedUserName
        }
      }
      if (
        migrated.changed ||
        userNameChanged ||
        generalChanged ||
        appearanceChanged ||
        permissionsChanged ||
        chatChanged ||
        notificationsChanged ||
        shortcutsChanged
      ) {
        migrated.config.general = normalizedGeneral
        migrated.config.appearance = normalizedAppearance
        if (hasPermissionsField && normalizedPermissions !== undefined) {
          migrated.config.permissions = normalizedPermissions
        }
        if (hasChatField && normalizedChat !== undefined) {
          migrated.config.chat = normalizedChat
        }
        if (hasNotificationsField && normalizedNotifications !== undefined) {
          migrated.config.notifications = normalizedNotifications
        }
        if (hasShortcutsField && normalizedShortcuts !== undefined) {
          migrated.config.shortcuts = normalizedShortcuts
        }
        if (!migrated.changed) {
          migrated.config.updatedAt = new Date().toISOString()
        }
        try {
          this.ensureDir()
          writeJsonAtomic(CONFIG_PATH, migrated.config)
        } catch (writeErr) {
          console.error('[Winess Storage] Failed to persist migrated config.json:', writeErr)
        }
      }
      return migrated.config
    } catch (err) {
      console.error('[Winess Storage] Failed to read config.json:', err)
      return null
    }
  }

  getGeneralSettings(): GeneralSettings {
    const config = this.getConfig()
    return normalizeGeneralSettings(config?.general)
  }

  updateGeneralSettings(
    patch: unknown,
    options?: ValidateGeneralSettingsPatchOptions
  ): GeneralSettings {
    const validatedPatch = validateGeneralSettingsPatch(patch, options)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeGeneralSettings(config.general)
    const merged = normalizeGeneralSettings({
      ...current,
      ...validatedPatch
    })

    config.general = merged
    this.saveConfig(config)
    return merged
  }

  getAppearanceSettings(): AppearanceSettings {
    const config = this.getConfig()
    return normalizeAppearanceSettings(config?.appearance)
  }

  updateAppearanceSettings(patch: unknown): AppearanceSettings {
    const validatedPatch = validateAppearanceSettingsPatch(patch)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeAppearanceSettings(config.appearance)
    const merged = normalizeAppearanceSettings({
      ...current,
      ...validatedPatch
    })

    config.appearance = merged
    this.saveConfig(config)
    return merged
  }

  getPermissionsSettings(): PermissionsSettings {
    const config = this.getConfig()
    return normalizePermissionsSettings(config?.permissions)
  }

  updatePermissionsSettings(patch: unknown): PermissionsSettings {
    const validatedPatch = validatePermissionsSettingsPatch(patch)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizePermissionsSettings(config.permissions)
    let actions = { ...current.actions }
    if (validatedPatch.level && validatedPatch.level !== 'custom' && !validatedPatch.actions) {
      actions = { ...PERMISSION_LEVEL_PRESETS[validatedPatch.level] }
    }
    if (validatedPatch.actions) {
      actions = { ...actions, ...validatedPatch.actions }
    }

    let allowedCommands = validatedPatch.allowedCommands ?? current.allowedCommands
    const blockedCommands = validatedPatch.blockedCommands ?? current.blockedCommands
    if (validatedPatch.allowedCommands && !validatedPatch.blockedCommands) {
      for (const cmd of validatedPatch.allowedCommands) {
        const covering = findCoveringBlockedPrefix(cmd, current.blockedCommands)
        if (covering) {
          throw new Error(
            `Conflito: "${cmd}" está bloqueado pela regra "${covering}" em "Comandos sempre bloqueados".`
          )
        }
      }
    }
    if (validatedPatch.blockedCommands) {
      // Bloquear sempre prevalece: remove de permitidos o que passou a ser coberto por bloqueado.
      allowedCommands = allowedCommands.filter(
        (cmd) => !findCoveringBlockedPrefix(cmd, blockedCommands)
      )
    }

    const merged = normalizePermissionsSettings({
      level: validatedPatch.level ?? current.level,
      actions,
      restrictToProject: validatedPatch.restrictToProject ?? current.restrictToProject,
      allowedCommands,
      blockedCommands
    })

    config.permissions = merged
    this.saveConfig(config)
    return merged
  }

  getChatSettings(): ChatSettings {
    const config = this.getConfig()
    return normalizeChatSettings(config?.chat)
  }

  updateChatSettings(patch: unknown): ChatSettings {
    const validatedPatch = validateChatSettingsPatch(patch)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeChatSettings(config.chat)
    const merged = normalizeChatSettings({
      ...current,
      ...validatedPatch
    })

    config.chat = merged
    this.saveConfig(config)
    return merged
  }

  getNotificationsSettings(): NotificationsSettings {
    const config = this.getConfig()
    return normalizeNotificationsSettings(config?.notifications)
  }

  updateNotificationsSettings(patch: unknown): NotificationsSettings {
    const validatedPatch = validateNotificationsSettingsPatch(patch)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeNotificationsSettings(config.notifications)
    const merged = normalizeNotificationsSettings({
      ...current,
      ...validatedPatch
    })

    config.notifications = merged
    this.saveConfig(config)
    return merged
  }

  getShortcutsSettings(): ShortcutsSettings {
    const config = this.getConfig()
    return normalizeShortcutsSettings(config?.shortcuts)
  }

  updateShortcutsSettings(patch: unknown): ShortcutsSettings {
    const validatedPatch = validateShortcutsSettingsPatch(patch)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeShortcutsSettings(config.shortcuts)
    const merged = normalizeShortcutsSettings({
      singleKeyKanban: validatedPatch.singleKeyKanban ?? current.singleKeyKanban,
      overrides: {
        ...current.overrides,
        ...(validatedPatch.overrides || {})
      }
    })

    config.shortcuts = merged
    this.saveConfig(config)
    return merged
  }

  getModelsSettings(): ModelsSettings {
    const config = this.getConfig()
    return normalizeModelsSettings(config)
  }

  async updateModelsSettings(patch: unknown): Promise<ModelsSettings> {
    const validatedPatch = validateModelsSettingsPatch(patch)
    const initialConfig = this.getConfig()
    if (!initialConfig) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    if (validatedPatch.selectedModels) {
      const entriesToValidate = Object.entries(validatedPatch.selectedModels).filter(
        ([, modelId]) => Boolean(modelId && modelId !== 'default')
      ) as Array<[AgentId, string]>

      if (entriesToValidate.length > 0) {
        // Import dinâmico para evitar ciclo de inicialização top-level com WINESS_DIR
        const { modelDiscoveryService } = await import('../agents/models')
        for (const [agentId, modelId] of entriesToValidate) {
          const validation = await modelDiscoveryService.validateModelForAgent(agentId, modelId, {
            refreshIfMissing: false
          })
          if (!validation.valid) {
            throw new Error(validation.error || `Modelo indisponível: ${modelId}`)
          }
        }
      }
    }

    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }

    const current = normalizeModelsSettings(config)
    const merged = normalizeModelsSettings({
      enabledAgents: validatedPatch.enabledAgents ?? current.enabledAgents,
      agentPriority: validatedPatch.agentPriority ?? current.agentPriority,
      selectedModels: validatedPatch.selectedModels
        ? { ...current.selectedModels, ...validatedPatch.selectedModels }
        : current.selectedModels,
      hiddenModels: validatedPatch.hiddenModels
        ? { ...current.hiddenModels, ...validatedPatch.hiddenModels }
        : current.hiddenModels,
      providerSecretRefs: validatedPatch.providerSecretRefs
        ? { ...current.providerSecretRefs, ...validatedPatch.providerSecretRefs }
        : current.providerSecretRefs
    })

    config.enabledAgents = merged.enabledAgents
    config.agentPriority = merged.agentPriority

    if (Object.keys(merged.selectedModels).length > 0) {
      config.selectedModels = merged.selectedModels
    } else {
      delete config.selectedModels
    }

    if (Object.keys(merged.hiddenModels).length > 0) {
      config.hiddenModels = merged.hiddenModels
    } else {
      delete config.hiddenModels
    }

    if (merged.providerSecretRefs && Object.keys(merged.providerSecretRefs).length > 0) {
      config.providerSecretRefs = merged.providerSecretRefs
    } else {
      delete config.providerSecretRefs
    }

    const shouldReconcileSelectedAgent =
      merged.enabledAgents.length > 0 &&
      ((validatedPatch.enabledAgents !== undefined &&
        !merged.enabledAgents.includes(config.selectedAgentId)) ||
        (config.routingMode === 'AUTO' &&
          (validatedPatch.agentPriority !== undefined ||
            validatedPatch.enabledAgents !== undefined)))

    if (shouldReconcileSelectedAgent) {
      config.selectedAgentId = resolveFallbackAgentId({
        ...config,
        selectedAgentId: undefined
      })
    }

    this.saveConfig(config)
    return merged
  }

  saveConfig(config: WinessConfig): WinessConfig {
    this.ensureDir()
    const updated: WinessConfig = {
      ...config,
      updatedAt: new Date().toISOString()
    }
    writeJsonAtomic(CONFIG_PATH, updated)
    return updated
  }

  updateUserDisplayName(raw: unknown): WinessConfig {
    const userDisplayName = validateUserDisplayName(raw)
    const config = this.getConfig()
    if (!config) {
      throw new Error(
        'Configuração do Winess não encontrada. Conclua a configuração inicial primeiro.'
      )
    }
    return this.saveConfig({ ...config, userDisplayName })
  }

  initializeSetup(
    selectedAgentIds: AgentId[],
    scannedAgents: AgentInfo[],
    workingDirectory?: string,
    userDisplayName?: string
  ): WinessConfig {
    this.ensureDir()

    const existing = this.getConfig()

    if (!fs.existsSync(MEMORY_PATH)) {
      fs.writeFileSync(MEMORY_PATH, DEFAULT_MEMORY_TEMPLATE, 'utf-8')
    }

    const detectedAgents: WinessConfig['detectedAgents'] = {}
    for (const agent of scannedAgents) {
      if (!isActiveAgentId(agent.id)) continue
      detectedAgents[agent.id] = {
        resolvedPath: agent.resolvedPath,
        version: agent.version,
        available: agent.available
      }
    }

    const activeSelectedIds = Array.from(new Set(selectedAgentIds.filter(isActiveAgentId)))
    const orderedEnabled = DEFAULT_AGENT_PRIORITY.filter((id) => activeSelectedIds.includes(id))
    const agentPriority = [
      ...orderedEnabled,
      ...DEFAULT_AGENT_PRIORITY.filter((id) => !orderedEnabled.includes(id))
    ]
    const firstSelected: AgentId = resolveFallbackAgentId(
      {
        selectedAgentId: undefined,
        agentPriority,
        enabledAgents: activeSelectedIds,
        detectedAgents
      },
      scannedAgents
    )
    const existingModels = normalizeModelsSettings(existing)
    const now = new Date().toISOString()

    const config: WinessConfig = {
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
      routingMode: 'AUTO',
      selectedAgentId: firstSelected,
      enabledAgents: activeSelectedIds,
      agentPriority,
      workingDirectory: workingDirectory || os.homedir(),
      general: normalizeGeneralSettings(existing?.general),
      appearance: normalizeAppearanceSettings(existing?.appearance),
      permissions: normalizePermissionsSettings(existing?.permissions),
      chat: normalizeChatSettings(existing?.chat),
      notifications: normalizeNotificationsSettings(existing?.notifications),
      ...(existing?.shortcuts !== undefined
        ? { shortcuts: normalizeShortcutsSettings(existing.shortcuts) }
        : {}),
      detectedAgents
    }

    if (Object.keys(existingModels.selectedModels).length > 0) {
      config.selectedModels = existingModels.selectedModels
    }

    if (Object.keys(existingModels.hiddenModels).length > 0) {
      config.hiddenModels = existingModels.hiddenModels
    }

    const nextUserName =
      userDisplayName !== undefined
        ? validateUserDisplayName(userDisplayName)
        : existing?.userDisplayName
    if (nextUserName !== undefined) {
      config.userDisplayName = nextUserName
    }

    this.saveConfig(config)
    return config
  }

  updateRouting(
    routingMode: RoutingMode,
    selectedAgentId?: AgentId,
    selectedModel?: string
  ): WinessConfig | null {
    const config = this.getConfig()
    if (!config) return null
    config.routingMode = routingMode
    if (selectedAgentId) {
      if (isActiveAgentId(selectedAgentId)) {
        config.selectedAgentId = selectedAgentId
        if (selectedModel) {
          config.selectedModels = {
            ...(config.selectedModels || {}),
            [selectedAgentId]: selectedModel
          }
        }
      } else {
        config.selectedAgentId = resolveFallbackAgentId({
          ...config,
          selectedAgentId: undefined
        })
      }
    }
    return this.saveConfig(config)
  }

  updateWorkingDirectory(workingDirectory: string): WinessConfig | null {
    const config = this.getConfig()
    if (!config) return null
    config.workingDirectory = workingDirectory
    return this.saveConfig(config)
  }

  getMemory(): string {
    this.ensureDir()
    if (!fs.existsSync(MEMORY_PATH)) {
      fs.writeFileSync(MEMORY_PATH, DEFAULT_MEMORY_TEMPLATE, 'utf-8')
      return DEFAULT_MEMORY_TEMPLATE
    }
    try {
      return fs.readFileSync(MEMORY_PATH, 'utf-8')
    } catch {
      return DEFAULT_MEMORY_TEMPLATE
    }
  }

  saveMemory(content: string): void {
    this.ensureDir()
    fs.writeFileSync(MEMORY_PATH, content, 'utf-8')
  }

  getSessions(): ChatSession[] {
    this.ensureDir()
    if (!fs.existsSync(SESSIONS_PATH)) {
      return []
    }
    try {
      const raw = fs.readFileSync(SESSIONS_PATH, 'utf-8')
      return JSON.parse(raw) as ChatSession[]
    } catch {
      return []
    }
  }

  saveSessions(sessions: ChatSession[]): void {
    this.ensureDir()
    let knownSecrets: string[] = []
    try {
      // Lazy require para evitar ciclo top-level entre storage e vault/service
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { vaultService } = require('../vault/service') as {
        vaultService: { getKnownSecretValues: () => string[] }
      }
      knownSecrets = vaultService.getKnownSecretValues()
    } catch {
      knownSecrets = []
    }
    const sanitized = sessions.map((session) => ({
      ...session,
      messages: Array.isArray(session.messages)
        ? session.messages.map((msg) => ({
            ...msg,
            content:
              typeof msg.content === 'string'
                ? maskSecrets(msg.content, knownSecrets)
                : msg.content
          }))
        : session.messages
    }))
    fs.writeFileSync(SESSIONS_PATH, JSON.stringify(sanitized, null, 2), 'utf-8')
  }

  getProjects(): Project[] {
    this.ensureDir()
    if (!fs.existsSync(PROJECTS_PATH)) {
      return []
    }
    try {
      const raw = fs.readFileSync(PROJECTS_PATH, 'utf-8')
      const list = JSON.parse(raw) as Project[]
      return list.map((p) => {
        let isMissing = false
        try {
          isMissing = !(fs.existsSync(p.path) && fs.statSync(p.path).isDirectory())
        } catch {
          isMissing = true
        }
        return {
          ...p,
          missing: isMissing
        }
      })
    } catch (err) {
      console.error('[Winess Storage] Failed to read projects.json:', err)
      return []
    }
  }

  saveProjects(projects: Project[]): void {
    this.ensureDir()
    const sanitized = projects.map((p) => {
      const copy = { ...p }
      delete copy.missing
      return copy
    })
    writeJsonAtomic(PROJECTS_PATH, sanitized)
  }

  addProject(dirPath: string, name?: string): { project: Project; isNew: boolean } {
    const realPath = fs.realpathSync(dirPath)
    const stat = fs.statSync(realPath)
    if (!stat.isDirectory()) {
      throw new Error(`The specified path is not a directory: ${dirPath}`)
    }
    fs.accessSync(realPath, fs.constants.R_OK)

    const projects = this.getProjects()
    const existing = projects.find((p) => p.path === realPath)
    if (existing) {
      return { project: existing, isNew: false }
    }

    const now = new Date().toISOString()
    const defaultName = path.basename(realPath) || 'New Project'
    const newProject: Project = {
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name?.trim() || defaultName,
      path: realPath,
      createdAt: now,
      lastOpenedAt: now,
      missing: false
    }

    const updated = [newProject, ...projects]
    this.saveProjects(updated)
    return { project: newProject, isNew: true }
  }

  renameProject(id: string, newName: string): Project | null {
    const projects = this.getProjects()
    const project = projects.find((p) => p.id === id)
    if (!project) return null
    project.name = newName.trim() || project.name
    this.saveProjects(projects)
    return project
  }

  removeProject(id: string): boolean {
    const projects = this.getProjects()
    const filtered = projects.filter((p) => p.id !== id)
    this.saveProjects(filtered)

    const config = this.getConfig()
    if (config && config.activeProjectId === id) {
      delete config.activeProjectId
      this.saveConfig(config)
    }
    this.removeProjectKanbanChanges(id)
    this.removeProjectKanbanReminders(id)
    return true
  }

  private onKanbanSaved: (() => void) | null = null

  setOnKanbanSaved(callback: (() => void) | null): void {
    this.onKanbanSaved = callback
  }

  private removeProjectKanbanReminders(projectId: string): void {
    try {
      if (!fs.existsSync(KANBAN_REMINDERS_PATH)) return
      const parsed = JSON.parse(fs.readFileSync(KANBAN_REMINDERS_PATH, 'utf-8')) as {
        sent?: Record<string, string>
      }
      if (!parsed?.sent) return
      const entries = Object.entries(parsed.sent)
      const kept = entries.filter(([key]) => !key.startsWith(`${projectId}:`))
      if (kept.length !== entries.length) {
        writeJsonAtomic(KANBAN_REMINDERS_PATH, { version: 1, sent: Object.fromEntries(kept) })
      }
    } catch (err) {
      console.error(
        '[Winess Storage] Failed to clean kanban-reminders.json for removed project:',
        err
      )
    }
  }

  private removeProjectKanbanChanges(projectId: string): void {
    try {
      if (!fs.existsSync(KANBAN_CHANGES_PATH)) return
      const raw = fs.readFileSync(KANBAN_CHANGES_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as {
        version?: number
        cards?: Record<string, { projectId?: string }>
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.cards) return
      let changed = false
      const nextCards: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(parsed.cards)) {
        if (entry?.projectId === projectId || key.startsWith(`${projectId}::`)) {
          changed = true
          continue
        }
        nextCards[key] = entry
      }
      if (changed) {
        writeJsonAtomic(KANBAN_CHANGES_PATH, {
          version: 1,
          cards: nextCards
        })
      }
    } catch (err) {
      console.error('[Winess Storage] Failed to clean kanban-changes.json for removed project:', err)
    }
  }

  restoreProject(project: Project, wasActive = false): { project: Project; config?: WinessConfig } {
    const projects = this.getProjects()

    const conflict = projects.find((p) => p.path === project.path && p.id !== project.id)
    if (conflict) {
      throw new Error(`Another project is already registered with this path: ${project.path}`)
    }

    let isMissing = false
    try {
      isMissing = !(fs.existsSync(project.path) && fs.statSync(project.path).isDirectory())
    } catch {
      isMissing = true
    }

    const restored: Project = {
      ...project,
      missing: isMissing
    }

    const existingIndex = projects.findIndex((p) => p.id === project.id)
    let updated: Project[]
    if (existingIndex >= 0) {
      updated = [...projects]
      updated[existingIndex] = restored
    } else {
      updated = [restored, ...projects]
    }
    this.saveProjects(updated)

    let config: WinessConfig | null = null
    if (wasActive) {
      config = this.getConfig()
      if (config) {
        config.activeProjectId = restored.id
        config = this.saveConfig(config)
      }
    }

    return { project: restored, config: config || undefined }
  }

  setActiveProject(id: string): { project: Project; config: WinessConfig } {
    const projects = this.getProjects()
    const project = projects.find((p) => p.id === id)
    if (!project) {
      throw new Error(`Project not found: ${id}`)
    }

    let isMissing = false
    try {
      isMissing = !(fs.existsSync(project.path) && fs.statSync(project.path).isDirectory())
    } catch {
      isMissing = true
    }

    project.missing = isMissing
    project.lastOpenedAt = new Date().toISOString()
    this.saveProjects(projects)

    let config = this.getConfig()
    if (!config) {
      throw new Error('Winess config not found. Please complete setup first.')
    }

    config.activeProjectId = project.id
    config = this.saveConfig(config)

    return { project, config }
  }

  updateProjectWorkspace(
    id: string,
    workspace: Partial<ProjectWorkspaceState>
  ): Project | null {
    const projects = this.getProjects()
    const project = projects.find((p) => p.id === id)
    if (!project) return null

    const defaultWorkspace: ProjectWorkspaceState = {
      panelOpen: true,
      panelWidth: 420,
      activeTab: 'files',
      splitRatio: 0.4
    }

    const mergedWorkspace: ProjectWorkspaceState = {
      ...defaultWorkspace,
      ...(project.workspace || {}),
      ...workspace
    }

    if (workspace.browserUrl !== undefined) {
      if (workspace.browserUrl === '') {
        delete mergedWorkspace.browserUrl
      } else if (isAllowedBrowserUrl(workspace.browserUrl)) {
        mergedWorkspace.browserUrl = workspace.browserUrl
      } else {
        // Reject invalid/unsafe URLs without overwriting prior valid URL
        if (project.workspace?.browserUrl && isAllowedBrowserUrl(project.workspace.browserUrl)) {
          mergedWorkspace.browserUrl = project.workspace.browserUrl
        } else {
          delete mergedWorkspace.browserUrl
        }
      }
    }

    project.workspace = mergedWorkspace

    this.saveProjects(projects)
    return project
  }

  relocateProject(id: string, newDirPath: string): Project {
    const projects = this.getProjects()
    const project = projects.find((p) => p.id === id)
    if (!project) {
      throw new Error(`Project not found: ${id}`)
    }

    const realPath = fs.realpathSync(newDirPath)
    const stat = fs.statSync(realPath)
    if (!stat.isDirectory()) {
      throw new Error(`The specified path is not a directory: ${newDirPath}`)
    }
    fs.accessSync(realPath, fs.constants.R_OK)

    const conflict = projects.find((p) => p.id !== id && p.path === realPath)
    if (conflict) {
      throw new Error(`Another project is already registered with this path: ${realPath}`)
    }

    project.path = realPath
    project.missing = false
    project.lastOpenedAt = new Date().toISOString()

    this.saveProjects(projects)
    return project
  }

  private readKanbanStore(): KanbanStoreFile {
    this.ensureDir()
    if (!fs.existsSync(KANBAN_PATH)) {
      return { version: 1, boards: {} }
    }
    try {
      const raw = fs.readFileSync(KANBAN_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as KanbanStoreFile
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.boards ||
        typeof parsed.boards !== 'object' ||
        Array.isArray(parsed.boards)
      ) {
        throw new Error('Malformed kanban.json structure')
      }
      return {
        version: 1,
        boards: parsed.boards
      }
    } catch (err) {
      console.error('[Winess Storage] Failed to read kanban.json, archiving corrupt file:', err)
      try {
        const corruptPath = `${KANBAN_PATH}.corrupt-${Date.now()}`
        fs.renameSync(KANBAN_PATH, corruptPath)
      } catch (renameErr) {
        console.error('[Winess Storage] Failed to rename corrupt kanban.json:', renameErr)
      }
      return { version: 1, boards: {} }
    }
  }

  getKanbanBoard(projectId: string): KanbanBoard | null {
    if (!projectId) return null
    const store = this.readKanbanStore()
    return store.boards[projectId] || null
  }

  saveKanbanBoard(board: KanbanBoard): KanbanBoard {
    const store = this.readKanbanStore()
    const updated: KanbanBoard = {
      ...board,
      version: 1,
      updatedAt: new Date().toISOString()
    }
    store.boards[board.projectId] = updated
    writeJsonAtomic(KANBAN_PATH, store)
    this.onKanbanSaved?.()
    return updated
  }

  listKanbanBoards(): KanbanBoard[] {
    const store = this.readKanbanStore()
    return Object.values(store.boards)
  }
}

export const storageManager = new StorageManager()
