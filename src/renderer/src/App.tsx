import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentRunRecord,
  AgentRunStreamEvent,
  AppearanceSettings,
  AppearanceSettingsUpdatePatch,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  ChatSettings,
  ChatSettingsUpdatePatch,
  NotificationsSettings,
  NotificationsSettingsUpdatePatch,
  CliModelsCacheMap,
  GeneralSettings,
  GeneralSettingsUpdatePatch,
  KanbanCard,
  LibraryDiskUsage,
  LibraryFileItem,
  LibraryUpdatePayload,
  ModelsSettings,
  PermissionsSettings,
  PermissionsSettingsUpdatePatch,
  ModelsSettingsUpdatePatch,
  PluginRecord,
  Project,
  ProjectWorkspaceState,
  RoutingMode,
  SettingsSectionId,
  ShortcutActionId,
  ShortcutsSettings,
  ShortcutsSettingsUpdatePatch,
  SidebarSectionId,
  SkillImportExecutePayload,
  SkillRecord,
  SkillSavePayload,
  StreamEvent,
  WinessConfig
} from './types'
import { SetupWizard } from './components/SetupWizard'
import { UserIdentityStep } from './components/UserIdentityStep'
import type { PrivacyCategoryId } from '../../shared/privacy'
import { Header, HeaderChatContext } from './components/Header'
import { ChatWindow } from './components/ChatWindow'
import { AgentsSubView } from './components/agents/AgentsView'
import { SkillsSubView } from './components/skills/SkillsView'
import { FilesSidebarFilter } from './components/files/fileUtils'
import { PendingAttachment } from './components/shared/AttachmentComposerBar'
import { Toast, ToastVariant } from './components/Toast'
import { UpdateBanner } from './components/updates/UpdateBanner'
import { getNoticeContent } from './components/updates/updateNoticeUtils'
import { useUpdateNotice } from './components/updates/useUpdateNotice'
import { cleanAboutError } from './components/settings/aboutUtils'
import { resolveModelOption } from './constants/models'
import {
  buildCardPrompt,
  moveCardToRoleColumn
} from './components/kanban/kanbanUtils'
import {
  getCachedKanbanBoard,
  loadOrCreateKanbanBoard,
  scheduleBoardSave
} from './components/kanban/useKanbanBoard'
import { useKanbanAgentBridge } from './components/kanban/useKanbanAgentBridge'
import { SettingsSaveState } from './components/settings/SettingsHeader'
import { SETTINGS_SECTION_LABELS } from './components/settings/settingsUtils'
import { useAppearance } from './components/settings/useAppearance'
import {
  isActiveAgentId,
  resolveFallbackAgentId,
  sortAgentsByPriority
} from '../../shared/agents'
import {
  normalizeAppearanceSettings,
  normalizeChatSettings,
  normalizeGeneralSettingsWithFallback,
  normalizeModelsSettings,
  normalizeNotificationsSettings,
  normalizePermissionsSettings,
  normalizeShortcutsSettings
} from '../../shared/settings'
import { ShortcutsProvider, useShortcut } from './components/shortcuts/useShortcut'
import { ShortcutsSheet } from './components/shortcuts/ShortcutsSheet'
import {
  resolveManualAgentForNewChat,
  resolveManualModelForNewChat
} from './components/settings/chatSettingsUtils'
import {
  mergePermissionsPatch,
  rollbackPermissionsPatch
} from './components/settings/permissionsUtils'
import { resolveToastDurationMs } from './components/settings/notificationSettingsUtils'

type SettingsSectionKey =
  | 'general'
  | 'appearance'
  | 'models'
  | 'permissions'
  | 'chat'
  | 'notifications'
  | 'shortcuts'

interface ConfigSectionAdapter<T, TPatch> {
  hasChanges: (patch: TPatch) => boolean
  read: (cfg: WinessConfig | null | undefined) => T
  merge: (current: T, patch: TPatch) => T
  rollback: (current: T, previous: T, patch: TPatch) => T
  write: (
    cfg: WinessConfig,
    value: T,
    meta: {
      patch: TPatch
      isRollback?: boolean
      previousSelectedAgentId?: AgentId
      syncedAgents?: AgentInfo[]
    }
  ) => WinessConfig
  persist: (patch: TPatch) => Promise<T>
  onAfterApply?: (value: T) => AgentInfo[] | undefined
}

function mergeModelsSettings(
  current: ModelsSettings,
  patch: ModelsSettingsUpdatePatch
): ModelsSettings {
  return normalizeModelsSettings({
    enabledAgents: patch.enabledAgents ?? current.enabledAgents,
    agentPriority: patch.agentPriority ?? current.agentPriority,
    selectedModels: patch.selectedModels
      ? { ...current.selectedModels, ...patch.selectedModels }
      : current.selectedModels,
    hiddenModels: patch.hiddenModels
      ? { ...current.hiddenModels, ...patch.hiddenModels }
      : current.hiddenModels
  })
}

function rollbackModelsSettings(
  current: ModelsSettings,
  previous: ModelsSettings,
  patch: ModelsSettingsUpdatePatch
): ModelsSettings {
  const nextSelectedModels = { ...current.selectedModels }
  if (patch.selectedModels) {
    for (const key of Object.keys(patch.selectedModels) as AgentId[]) {
      if (key in previous.selectedModels) {
        nextSelectedModels[key] = previous.selectedModels[key]
      } else {
        delete nextSelectedModels[key]
      }
    }
  }

  const nextHiddenModels = { ...current.hiddenModels }
  if (patch.hiddenModels) {
    for (const key of Object.keys(patch.hiddenModels) as AgentId[]) {
      if (key in previous.hiddenModels) {
        nextHiddenModels[key] = previous.hiddenModels[key]
      } else {
        delete nextHiddenModels[key]
      }
    }
  }

  return normalizeModelsSettings({
    enabledAgents:
      patch.enabledAgents !== undefined ? previous.enabledAgents : current.enabledAgents,
    agentPriority:
      patch.agentPriority !== undefined ? previous.agentPriority : current.agentPriority,
    selectedModels: nextSelectedModels,
    hiddenModels: nextHiddenModels
  })
}

function cleanErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback
  const raw = err instanceof Error ? err.message : String(err)
  const cleaned = raw
    .replace(/^(?:Error:\s*)?Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
    .trim()
  return cleaned || fallback
}

function createDefaultFreeSession(): ChatSession {
  const now = new Date().toISOString()
  return {
    id: `session-${Date.now()}`,
    title: 'Main Session #1',
    createdAt: now,
    updatedAt: now,
    messages: []
  }
}

export const App: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true)
  const [showWizard, setShowWizard] = useState<boolean>(false)
  const [isReconfiguring, setIsReconfiguring] = useState<boolean>(false)
  const [config, setConfig] = useState<WinessConfig | null>(null)
  const [agents, setAgents] = useState<AgentInfo[]>([])
  const [customAgents, setCustomAgents] = useState<AgentProfile[]>([])
  const [modelsCache, setModelsCache] = useState<CliModelsCacheMap>({})
  const [newChatManualModelOverride, setNewChatManualModelOverride] = useState<{
    agentId: AgentId
    modelId: string
  } | null>(null)
  const [runsByAgent, setRunsByAgent] = useState<Record<string, AgentRunRecord[]>>({})
  const [liveRunOutputs, setLiveRunOutputs] = useState<Record<string, string>>({})
  const [agentsSubView, setAgentsSubView] = useState<AgentsSubView>('list')
  const [selectedCustomAgentId, setSelectedCustomAgentId] = useState<string | null>(null)
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [skillsSubView, setSkillsSubView] = useState<SkillsSubView>('list')
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null)
  const [plugins, setPlugins] = useState<PluginRecord[]>([])
  const [libraryItems, setLibraryItems] = useState<LibraryFileItem[]>([])
  const [libraryDiskUsage, setLibraryDiskUsage] = useState<LibraryDiskUsage | null>(null)
  const [filesFilter, setFilesFilter] = useState<FilesSidebarFilter>({ kind: 'all' })
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null)
  const [pendingInitialAttachments, setPendingInitialAttachments] = useState<PendingAttachment[]>(
    []
  )
  const [projects, setProjects] = useState<Project[]>([])
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [userHomeDir, setUserHomeDir] = useState<string>('')
  const [suggestedUserName, setSuggestedUserName] = useState<string>('')
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false)
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general')
  const [shortcutsSheetOpen, setShortcutsSheetOpen] = useState<boolean>(false)
  const [isRecordingShortcut, setIsRecordingShortcut] = useState<boolean>(false)
  const [appVersion, setAppVersion] = useState<string>('')
  const [settingsSaveState, setSettingsSaveState] = useState<SettingsSaveState>('saved')
  const [lastSettingsSavedAt, setLastSettingsSavedAt] = useState<string | null>(null)
  const inFlightSettingsSavesRef = useRef<number>(0)
  const inFlightBySectionRef = useRef<Record<SettingsSectionKey, number>>({
    general: 0,
    appearance: 0,
    models: 0,
    permissions: 0,
    chat: 0,
    notifications: 0,
    shortcuts: 0
  })

  const shortcutsSettings = useMemo(
    () => normalizeShortcutsSettings(config?.shortcuts),
    [config?.shortcuts]
  )

  const configuredAppearance = config ? normalizeAppearanceSettings(config.appearance) : undefined
  const { appearance: appearanceSettings, prefersDark } = useAppearance(configuredAppearance)

  // Free session active ID
  const [activeSessionId, setActiveSessionId] = useState<string>('')

  // Active chat ID per project: Record<projectId, sessionId>
  const [activeProjectChatId, setActiveProjectChatId] = useState<Record<string, string>>({})

  // Projects section view mode: 'list' | 'workspace'
  const [projectsView, setProjectsView] = useState<'list' | 'workspace'>('list')
  const [kanbanAllProjectsMode, setKanbanAllProjectsMode] = useState<boolean>(false)
  const [kanbanFocusCardRequest, setKanbanFocusCardRequest] = useState<{
    projectId: string
    cardId: string
    nonce: number
  } | null>(null)

  const [activeSection, setActiveSection] = useState<SidebarSectionId>(() => {
    try {
      const saved = window.localStorage.getItem('winess:sidebar-open-section')
      if (saved === 'projects' || saved === 'projetos') {
        return 'projects'
      }
      if (saved === 'sessions' || saved === 'chats') {
        return 'sessions'
      }
    } catch {
      // ignore
    }
    return 'sessions'
  })

  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)
  const [toast, setToast] = useState<{
    id: string
    message: string
    variant?: ToastVariant
    actionLabel?: string
    onAction?: () => void
  } | null>(null)

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('winess:sidebar-collapsed') === 'true'
    } catch {
      return false
    }
  })

  const sessionsRef = useRef<ChatSession[]>(sessions)
  sessionsRef.current = sessions

  const projectsRef = useRef<Project[]>(projects)
  projectsRef.current = projects

  const activeSectionRef = useRef<SidebarSectionId>(activeSection)
  activeSectionRef.current = activeSection

  const projectsViewRef = useRef<'list' | 'workspace'>(projectsView)
  projectsViewRef.current = projectsView

  const configRef = useRef<WinessConfig | null>(config)
  configRef.current = config

  const agentsRef = useRef<AgentInfo[]>(agents)
  agentsRef.current = agents

  const customAgentsRef = useRef<AgentProfile[]>(customAgents)
  customAgentsRef.current = customAgents

  const modelsCacheRef = useRef<CliModelsCacheMap>(modelsCache)
  modelsCacheRef.current = modelsCache

  const runsByAgentRef = useRef<Record<string, AgentRunRecord[]>>(runsByAgent)
  runsByAgentRef.current = runsByAgent

  const {
    activeRequestsRef,
    abortedRequestsRef,
    handleKanbanStreamEvent,
    markCardRunningOnManualSend
  } = useKanbanAgentBridge({
    loading,
    sessionsRef
  })

  const activeProject = projects.find((p) => p.id === config?.activeProjectId) || null

  // Quem já tinha o app configurado vê a tela de nome uma única vez.
  const needsUserName = config !== null && config.userDisplayName === undefined

  const defaultWorkspace: ProjectWorkspaceState = {
    panelOpen: true,
    panelWidth: 420,
    activeTab: 'files',
    splitRatio: 0.4
  }

  const activeWorkspaceState: ProjectWorkspaceState = {
    ...defaultWorkspace,
    ...(activeProject?.workspace || {})
  }

  const currentProjectChat = activeProject
    ? sessions.find(
        (s) =>
          s.id === activeProjectChatId[activeProject.id] &&
          s.projectId === activeProject.id &&
          (!s.agentProfileId || Boolean(s.kanbanCardId))
      ) ||
      sessions
        .filter(
          (s) =>
            s.projectId === activeProject.id &&
            (!s.agentProfileId || Boolean(s.kanbanCardId))
        )
        .sort(
          (a, b) =>
            new Date(b.updatedAt || b.createdAt).getTime() -
            new Date(a.updatedAt || a.createdAt).getTime()
        )[0]
    : null

  const currentFreeChat =
    sessions.find((s) => s.id === activeSessionId && !s.projectId && !s.agentProfileId) ||
    sessions.find((s) => !s.projectId && !s.agentProfileId) ||
    null

  const selectedCustomAgent =
    customAgents.find((a) => a.id === selectedCustomAgentId) || null

  const selectedSkill = skills.find((s) => s.id === selectedSkillId) || null

  const chatContext: HeaderChatContext =
    activeSection === 'sessions'
      ? {
          kind: 'free',
          title: currentFreeChat?.title || 'Main Session #1'
        }
      : activeSection === 'projects' && projectsView === 'workspace' && activeProject
        ? {
            kind: 'project',
            project: activeProject,
            title: currentProjectChat?.title || 'Novo chat'
          }
        : activeSection === 'kanban'
          ? {
              kind: 'kanban',
              project: activeProject || projects[0] || null,
              allProjects: kanbanAllProjectsMode
            }
          : activeSection === 'agents'
            ? {
                kind: 'agents',
                subView: agentsSubView,
                activeAgent: selectedCustomAgent,
                agents: customAgents,
                onBackToList: () => {
                  setAgentsSubView('list')
                  setSelectedCustomAgentId(null)
                },
                onSelectAgent: (aid: string) => {
                  setSelectedCustomAgentId(aid)
                  setAgentsSubView('detail')
                }
              }
            : activeSection === 'skills'
              ? {
                  kind: 'skills',
                  subView: skillsSubView,
                  activeSkill: selectedSkill,
                  skills,
                  onBackToList: () => {
                    setSkillsSubView('list')
                    setSelectedSkillId(null)
                  },
                  onSelectSkill: (sid: string) => {
                    setSelectedSkillId(sid)
                    setSkillsSubView('edit')
                  }
                }
              : activeSection === 'files'
                ? { kind: 'files' }
                : activeSection === 'plugins'
                  ? { kind: 'plugins' }
                  : activeSection === 'dashboard'
                    ? { kind: 'dashboard' }
                    : null

  const handleToggleSidebarCollapse = (): void => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('winess:sidebar-collapsed', String(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const handleSelectSidebarSection = (section: SidebarSectionId): void => {
    setSettingsOpen(false)
    setActiveSection(section)
    if (section === 'projects') {
      setProjectsView('list')
    } else if (section === 'agents') {
      setAgentsSubView('list')
      setSelectedCustomAgentId(null)
    } else if (section === 'skills') {
      setSkillsSubView('list')
      setSelectedSkillId(null)
    } else if (section === 'kanban') {
      if (!configRef.current?.activeProjectId && projectsRef.current.length > 0) {
        const firstId = projectsRef.current[0].id
        window.winessAPI
          .setActiveProject(firstId)
          .then((res) => {
            if (res.config) setConfig(res.config)
          })
          .catch(() => {
            // ignore
          })
      }
    }
  }

  const handleUpdateWorkspace = (partial: Partial<ProjectWorkspaceState>): void => {
    if (!activeProject) return

    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== activeProject.id) return p
        const updated = {
          ...defaultWorkspace,
          ...(p.workspace || {}),
          ...partial
        }
        return {
          ...p,
          workspace: updated
        }
      })
    )

    window.winessAPI.updateProjectWorkspace(activeProject.id, partial).catch((err) => {
      console.error('[Winess] Failed to update project workspace:', err)
    })
  }

  const handleShowToast = useCallback(
    (
      message: string,
      variant: ToastVariant = 'error',
      actionLabel?: string,
      onAction?: () => void
    ) => {
      setToast({
        id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        message,
        variant,
        actionLabel,
        onAction
      })
    },
    []
  )

  const {
    pending: pendingUpdate,
    dismissed: updateNoticeDismissed,
    dismiss: dismissUpdateNotice
  } = useUpdateNotice()
  const [updateActionBusy, setUpdateActionBusy] = useState<boolean>(false)

  const openAbout = useCallback((): void => {
    setSettingsSection('about')
    setSettingsOpen(true)
  }, [])

  const handleUpdateAction = useCallback(async (): Promise<void> => {
    if (!pendingUpdate) return
    const { action } = getNoticeContent(pendingUpdate)
    // `ready` não reinicia direto: o botão explícito fica em Configurações → Sobre.
    if (action === 'details') {
      openAbout()
      return
    }

    const fallback =
      action === 'download'
        ? 'Não foi possível baixar a atualização.'
        : 'Não foi possível abrir a página de releases.'
    const showFailure = (message: string): void =>
      handleShowToast(message, 'error', 'Ver detalhes', openAbout)

    setUpdateActionBusy(true)
    try {
      const { updater } = window.winessAPI
      const result = await (action === 'download' ? updater.download() : updater.openReleases())
      if (!result.ok) {
        showFailure(cleanAboutError(result.error, fallback))
      }
    } catch (err) {
      showFailure(cleanAboutError(err, fallback))
    } finally {
      setUpdateActionBusy(false)
    }
  }, [pendingUpdate, openAbout, handleShowToast])

  const updateConfigSection = useCallback(
    async <T, TPatch>(
      section: SettingsSectionKey,
      patch: TPatch,
      adapter: ConfigSectionAdapter<T, TPatch>,
      resolveErrorMessage?: (err: unknown) => string
    ): Promise<void> => {
      if (!adapter.hasChanges(patch)) return

      const previous = adapter.read(configRef.current)
      const previousSelectedAgentId = configRef.current?.selectedAgentId
      const optimistic = adapter.merge(previous, patch)
      const optimisticAgents = adapter.onAfterApply?.(optimistic)

      setConfig((prev) => {
        if (!prev) return prev
        const next = adapter.write(prev, optimistic, {
          patch,
          syncedAgents: optimisticAgents
        })
        configRef.current = next
        return next
      })

      inFlightSettingsSavesRef.current += 1
      inFlightBySectionRef.current[section] += 1
      setSettingsSaveState('saving')

      try {
        const saved = await adapter.persist(patch)
        inFlightSettingsSavesRef.current = Math.max(0, inFlightSettingsSavesRef.current - 1)
        inFlightBySectionRef.current[section] = Math.max(
          0,
          inFlightBySectionRef.current[section] - 1
        )
        if (inFlightBySectionRef.current[section] === 0) {
          const syncedAgents = adapter.onAfterApply?.(saved)
          setConfig((prev) => {
            if (!prev) return prev
            const next = adapter.write(prev, saved, {
              patch,
              syncedAgents
            })
            configRef.current = next
            return next
          })
        }
        if (inFlightSettingsSavesRef.current === 0) {
          setSettingsSaveState('saved')
          setLastSettingsSavedAt(new Date().toISOString())
        }
      } catch (err) {
        console.error(`[Winess] Failed to save ${section} settings:`, err)
        inFlightSettingsSavesRef.current = Math.max(0, inFlightSettingsSavesRef.current - 1)
        inFlightBySectionRef.current[section] = Math.max(
          0,
          inFlightBySectionRef.current[section] - 1
        )
        const currentBeforeRollback = adapter.read(configRef.current)
        const rolledBackPreview = adapter.rollback(currentBeforeRollback, previous, patch)
        const rolledBackAgents = adapter.onAfterApply?.(rolledBackPreview)
        setConfig((prev) => {
          if (!prev) return prev
          const current = adapter.read(prev)
          const rolledBack = adapter.rollback(current, previous, patch)
          const next = adapter.write(prev, rolledBack, {
            patch,
            isRollback: true,
            previousSelectedAgentId,
            syncedAgents: rolledBackAgents
          })
          configRef.current = next
          return next
        })
        setSettingsSaveState('error')
        const toastMessage = resolveErrorMessage
          ? resolveErrorMessage(err)
          : 'Não foi possível salvar a configuração'
        handleShowToast(toastMessage, 'error')
      }
    },
    [handleShowToast]
  )

  const handleUpdateGeneralSettings = useCallback(
    async (patch: GeneralSettingsUpdatePatch): Promise<void> => {
      const patchKeys = Object.keys(patch) as Array<keyof GeneralSettingsUpdatePatch>
      await updateConfigSection<GeneralSettings, GeneralSettingsUpdatePatch>(
        'general',
        patch,
        {
          hasChanges: (p) => Object.keys(p).length > 0,
          read: (cfg) => normalizeGeneralSettingsWithFallback(cfg?.general, userHomeDir),
          merge: (current, p) => ({ ...current, ...p }),
          rollback: (current, previous) => {
            const rolledBack: GeneralSettings = { ...current }
            for (const key of patchKeys) {
              rolledBack[key] = previous[key] as never
            }
            return rolledBack
          },
          write: (cfg, nextGeneral) => ({ ...cfg, general: nextGeneral }),
          persist: (p) => window.winessAPI.settings.update(p)
        },
        (err) => {
          const cleaned = cleanErrorMessage(err, 'Não foi possível salvar a configuração')
          return cleaned.includes('Não foi possível registrar o atalho')
            ? 'Não foi possível registrar o atalho'
            : 'Não foi possível salvar a configuração'
        }
      )
    },
    [updateConfigSection, userHomeDir]
  )

  const handleUpdateAppearanceSettings = useCallback(
    async (patch: AppearanceSettingsUpdatePatch): Promise<void> => {
      const patchKeys = Object.keys(patch) as Array<keyof AppearanceSettingsUpdatePatch>
      await updateConfigSection<AppearanceSettings, AppearanceSettingsUpdatePatch>(
        'appearance',
        patch,
        {
          hasChanges: (p) => Object.keys(p).length > 0,
          read: (cfg) => normalizeAppearanceSettings(cfg?.appearance),
          merge: (current, p) => ({ ...current, ...p }),
          rollback: (current, previous) => {
            const rolledBack: AppearanceSettings = { ...current }
            for (const key of patchKeys) {
              rolledBack[key] = previous[key] as never
            }
            return rolledBack
          },
          write: (cfg, nextAppearance) => ({ ...cfg, appearance: nextAppearance }),
          persist: (p) => window.winessAPI.settings.updateAppearance(p)
        }
      )
    },
    [updateConfigSection]
  )

  const handleUpdateModelsSettings = useCallback(
    async (patch: ModelsSettingsUpdatePatch): Promise<void> => {
      await updateConfigSection<ModelsSettings, ModelsSettingsUpdatePatch>('models', patch, {
        hasChanges: (p) => Object.keys(p).length > 0,
        read: (cfg) => normalizeModelsSettings(cfg),
        merge: mergeModelsSettings,
        rollback: rollbackModelsSettings,
        onAfterApply: (nextModels) => {
          const enabledSet = new Set(nextModels.enabledAgents)
          const synced = agentsRef.current.map((agent) =>
            isActiveAgentId(agent.id)
              ? { ...agent, enabled: enabledSet.has(agent.id) }
              : agent
          )
          agentsRef.current = synced
          setAgents(synced)
          return synced
        },
        write: (cfg, nextModels, meta) => {
          const nextCfg: WinessConfig = {
            ...cfg,
            enabledAgents: nextModels.enabledAgents,
            agentPriority: nextModels.agentPriority
          }
          if (Object.keys(nextModels.selectedModels).length > 0) {
            nextCfg.selectedModels = nextModels.selectedModels
          } else {
            delete nextCfg.selectedModels
          }
          if (Object.keys(nextModels.hiddenModels).length > 0) {
            nextCfg.hiddenModels = nextModels.hiddenModels
          } else {
            delete nextCfg.hiddenModels
          }

          if (meta.isRollback) {
            if (
              meta.previousSelectedAgentId &&
              isActiveAgentId(meta.previousSelectedAgentId) &&
              (nextModels.enabledAgents.length === 0 ||
                nextModels.enabledAgents.includes(meta.previousSelectedAgentId))
            ) {
              nextCfg.selectedAgentId = meta.previousSelectedAgentId
            } else if (
              nextModels.enabledAgents.length > 0 &&
              !nextModels.enabledAgents.includes(cfg.selectedAgentId)
            ) {
              nextCfg.selectedAgentId = resolveFallbackAgentId(
                { ...nextCfg, selectedAgentId: undefined },
                meta.syncedAgents
              )
            }
            return nextCfg
          }

          const shouldReconcileSelectedAgent =
            nextModels.enabledAgents.length > 0 &&
            ((meta.patch.enabledAgents !== undefined &&
              !nextModels.enabledAgents.includes(cfg.selectedAgentId)) ||
              (cfg.routingMode === 'AUTO' &&
                (meta.patch.agentPriority !== undefined ||
                  meta.patch.enabledAgents !== undefined)))

          if (shouldReconcileSelectedAgent) {
            nextCfg.selectedAgentId = resolveFallbackAgentId(
              { ...nextCfg, selectedAgentId: undefined },
              meta.syncedAgents
            )
          }

          return nextCfg
        },
        persist: (p) => window.winessAPI.settings.updateModels(p)
      })
    },
    [updateConfigSection]
  )

  const handleUpdatePermissionsSettings = useCallback(
    async (patch: PermissionsSettingsUpdatePatch): Promise<void> => {
      await updateConfigSection<PermissionsSettings, PermissionsSettingsUpdatePatch>(
        'permissions',
        patch,
        {
          hasChanges: (p) => Object.keys(p).length > 0,
          read: (cfg) => normalizePermissionsSettings(cfg?.permissions),
          merge: mergePermissionsPatch,
          rollback: rollbackPermissionsPatch,
          write: (cfg, nextPermissions) => ({ ...cfg, permissions: nextPermissions }),
          persist: (p) => window.winessAPI.settings.updatePermissions(p)
        }
      )
    },
    [updateConfigSection]
  )

  const handleUpdateChatSettings = useCallback(
    async (patch: ChatSettingsUpdatePatch): Promise<void> => {
      await updateConfigSection<ChatSettings, ChatSettingsUpdatePatch>('chat', patch, {
        hasChanges: (p) => Object.keys(p).length > 0,
        read: (cfg) => normalizeChatSettings(cfg?.chat),
        merge: (current, p) => normalizeChatSettings({ ...current, ...p }),
        rollback: (current, previous, p) => {
          const next = { ...current }
          for (const key of Object.keys(p) as (keyof ChatSettingsUpdatePatch)[]) {
            ;(next as Record<string, unknown>)[key] = previous[key]
          }
          return normalizeChatSettings(next)
        },
        write: (cfg, nextChat) => ({ ...cfg, chat: nextChat }),
        persist: (p) => window.winessAPI.settings.updateChat(p)
      })
    },
    [updateConfigSection]
  )

  const handleUpdateNotificationsSettings = useCallback(
    async (patch: NotificationsSettingsUpdatePatch): Promise<void> => {
      await updateConfigSection<NotificationsSettings, NotificationsSettingsUpdatePatch>(
        'notifications',
        patch,
        {
          hasChanges: (p) => Object.keys(p).length > 0,
          read: (cfg) => normalizeNotificationsSettings(cfg?.notifications),
          merge: (current, p) => normalizeNotificationsSettings({ ...current, ...p }),
          rollback: (current, previous, p) => {
            const next = { ...current }
            for (const key of Object.keys(p) as (keyof NotificationsSettingsUpdatePatch)[]) {
              ;(next as Record<string, unknown>)[key] = previous[key]
            }
            return normalizeNotificationsSettings(next)
          },
          write: (cfg, nextNotifications) => ({ ...cfg, notifications: nextNotifications }),
          persist: (p) => window.winessAPI.settings.updateNotifications(p)
        }
      )
    },
    [updateConfigSection]
  )

  const handleUpdateShortcutsSettings = useCallback(
    async (patch: ShortcutsSettingsUpdatePatch): Promise<void> => {
      await updateConfigSection<ShortcutsSettings, ShortcutsSettingsUpdatePatch>(
        'shortcuts',
        patch,
        {
          hasChanges: (p) =>
            p.singleKeyKanban !== undefined ||
            (p.overrides !== undefined && Object.keys(p.overrides).length > 0),
          read: (cfg) => normalizeShortcutsSettings(cfg?.shortcuts),
          merge: (current, p) =>
            normalizeShortcutsSettings({
              singleKeyKanban: p.singleKeyKanban ?? current.singleKeyKanban,
              overrides: p.overrides
                ? { ...current.overrides, ...p.overrides }
                : current.overrides
            }),
          rollback: (current, previous, p) => {
            const nextOverrides = { ...current.overrides }
            if (p.overrides) {
              for (const key of Object.keys(p.overrides) as ShortcutActionId[]) {
                if (Object.prototype.hasOwnProperty.call(previous.overrides, key)) {
                  nextOverrides[key] = previous.overrides[key]
                } else {
                  delete nextOverrides[key]
                }
              }
            }
            return normalizeShortcutsSettings({
              singleKeyKanban:
                p.singleKeyKanban !== undefined ? previous.singleKeyKanban : current.singleKeyKanban,
              overrides: nextOverrides
            })
          },
          write: (cfg, nextShortcuts) => ({ ...cfg, shortcuts: nextShortcuts }),
          persist: (p) => window.winessAPI.settings.updateShortcuts(p)
        }
      )
    },
    [updateConfigSection]
  )

  const handleTestNotification = useCallback(async (): Promise<void> => {
    try {
      const res = await window.winessAPI.notifications.test()
      if (!res.ok) {
        handleShowToast(res.reason || 'Não foi possível enviar a notificação de teste.', 'error')
      }
    } catch {
      handleShowToast('Falha ao disparar notificação de teste.', 'error')
    }
  }, [handleShowToast])

  const applyNewChatDefaults = useCallback(
    async (
      overrideConfig?: WinessConfig | null,
      overrideAgents?: AgentInfo[],
      overrideModelsCache?: CliModelsCacheMap
    ): Promise<void> => {
      const currentConfig = overrideConfig ?? configRef.current
      if (!currentConfig) return
      const currentAgents = overrideAgents ?? agentsRef.current
      const currentModelsCache = overrideModelsCache ?? modelsCache
      const chatCfg = normalizeChatSettings(currentConfig.chat)

      if (chatCfg.defaultMode === 'AUTO') {
        setNewChatManualModelOverride(null)
        if (currentConfig.routingMode !== 'AUTO') {
          const enabled = sortAgentsByPriority(
            currentAgents.filter((a) => a.available && a.enabled),
            currentConfig.agentPriority
          )
          const readyQueue = enabled.filter((a) => a.quotaStatus !== 'exhausted')
          const validSelected =
            readyQueue[0]?.id ||
            enabled[0]?.id ||
            resolveFallbackAgentId(currentConfig, currentAgents)
          const res = await window.winessAPI.updateRouting({
            routingMode: 'AUTO',
            selectedAgentId: validSelected
          })
          if (res.config) {
            configRef.current = res.config
            setConfig(res.config)
          }
          agentsRef.current = res.agents
          setAgents(res.agents)
        }
        return
      }

      const targetAgentId = resolveManualAgentForNewChat(chatCfg, currentAgents, currentConfig)
      const targetModelId = resolveManualModelForNewChat(
        targetAgentId,
        chatCfg,
        currentModelsCache,
        currentConfig.hiddenModels
      )
      setNewChatManualModelOverride(
        targetModelId ? { agentId: targetAgentId, modelId: targetModelId } : null
      )
      if (
        currentConfig.routingMode !== 'MANUAL' ||
        currentConfig.selectedAgentId !== targetAgentId
      ) {
        const res = await window.winessAPI.updateRouting({
          routingMode: 'MANUAL',
          selectedAgentId: targetAgentId
        })
        if (res.config) {
          configRef.current = res.config
          setConfig(res.config)
        }
        agentsRef.current = res.agents
        setAgents(res.agents)
      }
    },
    [modelsCache]
  )

  const handleRescanAgents = useCallback(async (): Promise<void> => {
    try {
      const scanned = await window.winessAPI.scanAgents()
      agentsRef.current = scanned
      setAgents(scanned)
      setConfig((prev) => {
        if (!prev) return prev
        const nextDetected: WinessConfig['detectedAgents'] = {
          ...(prev.detectedAgents || {})
        }
        for (const agent of scanned) {
          if (!isActiveAgentId(agent.id)) continue
          nextDetected[agent.id] = {
            resolvedPath: agent.resolvedPath,
            version: agent.version,
            available: agent.available
          }
        }
        const next: WinessConfig = { ...prev, detectedAgents: nextDetected }
        configRef.current = next
        return next
      })
    } catch (err) {
      console.error('[Winess] Failed to rescan agents:', err)
      handleShowToast('Não foi possível verificar os CLIs instalados', 'error')
    }
  }, [handleShowToast])

  const handlePickProjectsDir = useCallback(async (): Promise<void> => {
    try {
      const updatedGeneral = await window.winessAPI.settings.pickProjectsDir()
      if (!updatedGeneral) return
      setConfig((prev) => {
        if (!prev) return prev
        const next = { ...prev, general: updatedGeneral }
        configRef.current = next
        return next
      })
      setSettingsSaveState('saved')
      setLastSettingsSavedAt(new Date().toISOString())
    } catch (err) {
      console.error('[Winess] Failed to pick default projects directory:', err)
      setSettingsSaveState('error')
      handleShowToast('Não foi possível salvar a configuração', 'error')
    }
  }, [handleShowToast])

  useEffect(() => {
    const handleToastEvent = (e: Event): void => {
      const customEvent = e as CustomEvent<{ message: string; variant?: ToastVariant }>
      if (customEvent.detail?.message) {
        handleShowToast(customEvent.detail.message, customEvent.detail.variant || 'error')
      }
    }
    window.addEventListener('winess:show-toast', handleToastEvent)
    return () => window.removeEventListener('winess:show-toast', handleToastEvent)
  }, [handleShowToast])

  const refreshLibrary = useCallback(async (): Promise<void> => {
    try {
      const [items, usage] = await Promise.all([
        window.winessAPI.libraryList(),
        window.winessAPI.libraryUsage()
      ])
      setLibraryItems(items)
      setLibraryDiskUsage(usage)
    } catch (err) {
      console.warn('[Winess] Failed to load library:', err)
    }
  }, [])

  // Initial load
  useEffect(() => {
    const init = async (): Promise<void> => {
      try {
        let home = ''
        try {
          home = await window.winessAPI.getHomeDir()
        } catch {
          home = ''
        }
        setUserHomeDir(home)

        const status = await window.winessAPI.checkSetup()
        agentsRef.current = status.agents
        setAgents(status.agents)
        setAppVersion(status.appVersion || '')
        setSuggestedUserName(status.suggestedUserName || '')

        if (!status.isConfigured || !status.config) {
          setShowWizard(true)
        } else {
          setConfig(status.config)
          setShowWizard(false)
          const loadedAppearance = normalizeAppearanceSettings(status.config.appearance)
          if (loadedAppearance.startSidebarCollapsed) {
            setIsSidebarCollapsed(true)
          }
        }

        const storedProjects = await window.winessAPI.listProjects()
        projectsRef.current = storedProjects
        setProjects(storedProjects)

        try {
          const loadedModels = await window.winessAPI.modelsList()
          modelsCacheRef.current = loadedModels
          setModelsCache(loadedModels)
        } catch (err) {
          console.warn('[Winess] Failed to load models cache:', err)
        }

        try {
          const loadedCustomAgents = await window.winessAPI.agentsList()
          customAgentsRef.current = loadedCustomAgents
          setCustomAgents(loadedCustomAgents)

          const initialRuns: Record<string, AgentRunRecord[]> = {}
          await Promise.all(
            loadedCustomAgents.map(async (ag) => {
              try {
                initialRuns[ag.id] = await window.winessAPI.agentsRunsList({ agentId: ag.id })
              } catch {
                initialRuns[ag.id] = []
              }
            })
          )
          runsByAgentRef.current = initialRuns
          setRunsByAgent(initialRuns)
        } catch (err) {
          console.warn('[Winess] Failed to load custom agents:', err)
        }

        try {
          const loadedSkills = await window.winessAPI.skillsList()
          setSkills(loadedSkills)
        } catch (err) {
          console.warn('[Winess] Failed to load skills:', err)
        }

        try {
          if (window.winessAPI.plugins?.list) {
            const loadedPlugins = await window.winessAPI.plugins.list()
            setPlugins(loadedPlugins)
          }
        } catch (err) {
          console.warn('[Winess] Failed to load plugins:', err)
        }

        await refreshLibrary()

        const storedSessions = await window.winessAPI.getSessions()
        let allSessions = [...storedSessions]

        // Ensure at least one free session exists (excluding specialist agent sessions)
        const freeList = allSessions.filter((s) => !s.projectId && !s.agentProfileId)
        const onOpenMode =
          status.isConfigured && status.config
            ? (status.config.general?.onOpen ?? 'resume')
            : 'resume'
        let initialFreeId: string

        if (onOpenMode === 'new-chat') {
          if (freeList.length === 0) {
            const defaultFree = createDefaultFreeSession()
            allSessions = [defaultFree, ...allSessions]
            initialFreeId = defaultFree.id
            await window.winessAPI.saveSessions(allSessions)
          } else if (freeList[0].messages.length > 0) {
            const now = new Date().toISOString()
            const newFreeSession: ChatSession = {
              id: `session-${Date.now()}`,
              title: `Session #${freeList.length + 1}`,
              createdAt: now,
              updatedAt: now,
              messages: []
            }
            allSessions = [newFreeSession, ...allSessions]
            initialFreeId = newFreeSession.id
            await window.winessAPI.saveSessions(allSessions)
          } else {
            initialFreeId = freeList[0].id
          }
        } else if (freeList.length === 0) {
          const defaultFree = createDefaultFreeSession()
          allSessions = [defaultFree, ...allSessions]
          initialFreeId = defaultFree.id
          await window.winessAPI.saveSessions(allSessions)
        } else {
          initialFreeId = freeList[0].id
        }

        setSessions(allSessions)
        setActiveSessionId(initialFreeId)

        // Initialize activeProjectChatId for projects
        const initialProjectChatMap: Record<string, string> = {}
        for (const proj of storedProjects) {
          const chats = allSessions
            .filter(
              (s) =>
                s.projectId === proj.id &&
                (!s.agentProfileId || Boolean(s.kanbanCardId))
            )
            .sort(
              (a, b) =>
                new Date(b.updatedAt || b.createdAt).getTime() -
                new Date(a.updatedAt || a.createdAt).getTime()
            )
          if (chats.length > 0) {
            initialProjectChatMap[proj.id] = chats[0].id
          }
        }
        setActiveProjectChatId(initialProjectChatMap)

        if (onOpenMode === 'new-chat') {
          setActiveSection('sessions')
          setProjectsView('list')
          void applyNewChatDefaults(status.config, status.agents)
        } else if (status.config?.activeProjectId) {
          const activeProj = storedProjects.find((p) => p.id === status.config?.activeProjectId)
          if (activeProj) {
            setProjectsView('workspace')
          }
        }
      } finally {
        setLoading(false)
      }
    }

    init()
  }, [])

  // Subscribe to IPC streaming events & real-time agent status
  useEffect(() => {
    const unsubStream = window.winessAPI.onStreamEvent((event: StreamEvent) => {
      handleKanbanStreamEvent(event)

      if (event.errorCode === 'CWD_NOT_FOUND') {
        const targetSession = sessionsRef.current.find((s) => s.id === event.sessionId)
        const targetProjectId = targetSession
          ? targetSession.projectId
          : activeSectionRef.current === 'projects' && projectsViewRef.current === 'workspace'
            ? configRef.current?.activeProjectId
            : undefined

        if (targetProjectId) {
          setProjects((prev) => {
            const next = prev.map((p) => (p.id === targetProjectId ? { ...p, missing: true } : p))
            projectsRef.current = next
            return next
          })
          setActiveRequestId(null)

          window.winessAPI
            .listProjects()
            .then((list) => {
              const next = list.map((p) =>
                p.id === targetProjectId ? { ...p, missing: true } : p
              )
              projectsRef.current = next
              setProjects(next)
            })
            .catch((err) => {
              console.error('[Winess] Failed to reload projects after CWD_NOT_FOUND:', err)
            })
        }
      }

      setSessions((prevSessions) => {
        const updated = prevSessions.map((session) => {
          if (session.id !== event.sessionId) return session
          const messages = [...session.messages]

          if (event.type === 'start') {
            const assistantMsg: ChatMessage = {
              id: `${event.requestId}-${event.agentId}-${Date.now()}`,
              role: 'assistant',
              content: '',
              timestamp: new Date().toISOString(),
              agentId: event.agentId,
              agentName: event.agentName,
              isStreaming: true
            }
            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages: [...messages, assistantMsg]
            }
          }

          if (event.type === 'stdout' || event.type === 'stderr') {
            const lastIdx = messages.length - 1
            if (lastIdx >= 0 && messages[lastIdx].role === 'assistant') {
              messages[lastIdx] = {
                ...messages[lastIdx],
                content: messages[lastIdx].content + (event.chunk || '')
              }
            }
            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages
            }
          }

          if (event.type === 'failover') {
            const lastIdx = messages.length - 1
            if (
              lastIdx >= 0 &&
              messages[lastIdx].role === 'assistant' &&
              messages[lastIdx].isStreaming &&
              !messages[lastIdx].content.trim()
            ) {
              messages.pop()
            } else if (lastIdx >= 0 && messages[lastIdx].isStreaming) {
              messages[lastIdx] = { ...messages[lastIdx], isStreaming: false }
            }

            const routerNotice: ChatMessage = {
              id: `router-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: 'router',
              content:
                event.notice ||
                `[Winess Router: Quota limit reached on Agent ${event.agentName}. Routing to next available agent...]`,
              timestamp: new Date().toISOString(),
              failoverFrom: event.failoverFrom,
              failoverTo: event.failoverTo
            }

            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages: [...messages, routerNotice]
            }
          }

          if (event.type === 'done') {
            const lastIdx = messages.length - 1
            if (lastIdx >= 0 && messages[lastIdx].role === 'assistant') {
              messages[lastIdx] = {
                ...messages[lastIdx],
                isStreaming: false
              }
            }
            setActiveRequestId(null)
            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages
            }
          }

          if (event.type === 'error') {
            const lastIdx = messages.length - 1
            if (
              lastIdx >= 0 &&
              messages[lastIdx].role === 'assistant' &&
              messages[lastIdx].isStreaming
            ) {
              messages[lastIdx] = {
                ...messages[lastIdx],
                content:
                  (messages[lastIdx].content ? messages[lastIdx].content + '\n' : '') +
                  (event.chunk || 'Agent execution error.'),
                isStreaming: false,
                isError: true
              }
            } else {
              messages.push({
                id: `err-${Date.now()}`,
                role: 'assistant',
                content: event.chunk || 'Agent execution error.',
                timestamp: new Date().toISOString(),
                agentId: event.agentId,
                agentName: event.agentName,
                isError: true,
                isStreaming: false
              })
            }
            setActiveRequestId(null)
            return {
              ...session,
              updatedAt: new Date().toISOString(),
              messages
            }
          }

          return session
        })

        window.winessAPI.saveSessions(updated)
        return updated
      })
    })

    const unsubStatus = window.winessAPI.onAgentsStatus((updatedAgents: AgentInfo[]) => {
      agentsRef.current = updatedAgents
      setAgents(updatedAgents)
    })

    const unsubAgentsChanged = window.winessAPI.onAgentsChanged((updatedList: AgentProfile[]) => {
      customAgentsRef.current = updatedList
      setCustomAgents(updatedList)
    })

    const unsubAgentRunUpdated = window.winessAPI.onAgentRunUpdated(
      ({ agent, run }: { agent: AgentProfile; run: AgentRunRecord }) => {
        setCustomAgents((prev) => {
          const exists = prev.some((a) => a.id === agent.id)
          const next = exists
            ? prev.map((a) => (a.id === agent.id ? agent : a))
            : [...prev, agent]
          customAgentsRef.current = next
          return next
        })

        setRunsByAgent((prev) => {
          const list = prev[agent.id] || []
          const idx = list.findIndex((r) => r.id === run.id)
          let nextList: AgentRunRecord[]
          if (idx >= 0) {
            nextList = [...list]
            nextList[idx] = run
          } else {
            nextList = [run, ...list]
          }
          nextList.sort(
            (a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || '')
          )
          const nextMap = { ...prev, [agent.id]: nextList }
          runsByAgentRef.current = nextMap
          return nextMap
        })

        if (run.status !== 'running') {
          setLiveRunOutputs((prev) => {
            if (!(run.id in prev)) return prev
            const copy = { ...prev }
            delete copy[run.id]
            return copy
          })
        }
      }
    )

    const unsubAgentRunStream = window.winessAPI.onAgentRunStream(
      (event: AgentRunStreamEvent) => {
        setLiveRunOutputs((prev) => ({
          ...prev,
          [event.runId]: (prev[event.runId] || '') + event.chunk
        }))
      }
    )

    const unsubLibraryChanged = window.winessAPI.onLibraryChanged(() => {
      void refreshLibrary()
    })

    const unsubPluginsChanged = window.winessAPI.plugins?.onChanged
      ? window.winessAPI.plugins.onChanged((updatedPlugins: PluginRecord[]) => {
          setPlugins(updatedPlugins)
        })
      : () => {}

    return () => {
      unsubStream()
      unsubStatus()
      unsubAgentsChanged()
      unsubAgentRunUpdated()
      unsubAgentRunStream()
      unsubLibraryChanged()
      unsubPluginsChanged()
    }
  }, [handleKanbanStreamEvent, refreshLibrary])

  // Revalidate projects when window gains focus
  useEffect(() => {
    const handleWindowFocus = async (): Promise<void> => {
      try {
        const list = await window.winessAPI.listProjects()
        projectsRef.current = list
        setProjects(list)
      } catch (err) {
        console.error('[Winess] Failed to revalidate projects on window focus:', err)
      }
    }

    window.addEventListener('focus', handleWindowFocus)
    return () => {
      window.removeEventListener('focus', handleWindowFocus)
    }
  }, [])

  // Revalidate projects whenever opening the workspace view
  useEffect(() => {
    if (activeSection === 'projects' && projectsView === 'workspace' && config?.activeProjectId) {
      window.winessAPI
        .listProjects()
        .then((list) => {
          projectsRef.current = list
          setProjects(list)
        })
        .catch((err) => {
          console.error('[Winess] Failed to revalidate projects on workspace open:', err)
        })
    }
  }, [activeSection, projectsView, config?.activeProjectId])

  const handleSaveUserName = async (name: string): Promise<void> => {
    const updated = await window.winessAPI.setUserDisplayName(name)
    configRef.current = updated
    setConfig(updated)
  }

  const handleCompleteWizard = async (
    selectedIds: AgentId[],
    userName: string
  ): Promise<void> => {
    const result = await window.winessAPI.completeSetup({
      selectedAgentIds: selectedIds,
      workingDirectory: config?.workingDirectory,
      userDisplayName: userName
    })
    setConfig(result.config)
    agentsRef.current = result.agents
    setAgents(result.agents)
    setShowWizard(false)
    setIsReconfiguring(false)
    try {
      const refreshedModels = await window.winessAPI.modelsRefresh()
      modelsCacheRef.current = refreshedModels
      setModelsCache(refreshedModels)
    } catch {
      // ignore
    }
  }

  const handleRefreshModels = useCallback(async (agentId?: AgentId): Promise<void> => {
    try {
      const updated = await window.winessAPI.modelsRefresh(
        agentId ? { agentId } : undefined
      )
      modelsCacheRef.current = updated
      setModelsCache(updated)
    } catch (err) {
      console.error('[Winess] Failed to refresh models:', err)
    }
  }, [])

  const handleToggleMode = async (mode: RoutingMode): Promise<void> => {
    setNewChatManualModelOverride(null)
    const enabled = sortAgentsByPriority(
      agents.filter((a) => a.available && a.enabled),
      config?.agentPriority
    )
    const readyQueue = enabled.filter((a) => a.quotaStatus !== 'exhausted')
    const validSelected =
      mode === 'AUTO'
        ? readyQueue[0]?.id || enabled[0]?.id || resolveFallbackAgentId(config, agents)
        : enabled.find((a) => a.id === config?.selectedAgentId)?.id ||
          enabled[0]?.id ||
          resolveFallbackAgentId(config, agents)

    const res = await window.winessAPI.updateRouting({
      routingMode: mode,
      selectedAgentId: validSelected
    })
    if (res.config) setConfig(res.config)
    agentsRef.current = res.agents
    setAgents(res.agents)
  }

  const handleSelectAgent = async (agentId: AgentId, modelId?: string): Promise<void> => {
    setNewChatManualModelOverride(null)
    const res = await window.winessAPI.updateRouting({
      routingMode: config?.routingMode || 'MANUAL',
      selectedAgentId: agentId,
      selectedModel: modelId
    })
    if (res.config) setConfig(res.config)
    agentsRef.current = res.agents
    setAgents(res.agents)
  }

  // Project Selection: Opens workspace in the most recent chat, keeps activeSection='projects'
  const handleSelectProject = async (id: string): Promise<void> => {
    try {
      const res = await window.winessAPI.setActiveProject(id)
      if (res.config) setConfig(res.config)
      const list = await window.winessAPI.listProjects()
      projectsRef.current = list
      setProjects(list)

      const projectChats = sessionsRef.current
        .filter((s) => s.projectId === id)
        .sort(
          (a, b) =>
            new Date(b.updatedAt || b.createdAt).getTime() -
            new Date(a.updatedAt || a.createdAt).getTime()
        )

      let targetChatId: string
      if (projectChats.length > 0) {
        targetChatId = projectChats[0].id
      } else {
        const now = new Date().toISOString()
        const newChat: ChatSession = {
          id: `session-${Date.now()}`,
          title: 'Novo chat',
          createdAt: now,
          updatedAt: now,
          projectId: id,
          messages: []
        }
        const updated = [newChat, ...sessionsRef.current]
        setSessions(updated)
        sessionsRef.current = updated
        await window.winessAPI.saveSessions(updated)
        targetChatId = newChat.id
        void applyNewChatDefaults()
      }

      setActiveProjectChatId((prev) => ({ ...prev, [id]: targetChatId }))
      setSettingsOpen(false)
      setActiveSection('projects')
      setProjectsView('workspace')
    } catch (err: unknown) {
      const msg = cleanErrorMessage(err, 'Falha ao abrir projeto.')
      console.error('[Winess] Failed to set active project:', msg)
      setToast({
        id: `toast-${Date.now()}`,
        message: msg,
        variant: 'error'
      })
      const list = await window.winessAPI.listProjects()
      projectsRef.current = list
      setProjects(list)
    }
  }

  const handleSelectProjectInKanban = async (id: string): Promise<void> => {
    try {
      setSettingsOpen(false)
      setKanbanAllProjectsMode(false)
      const res = await window.winessAPI.setActiveProject(id)
      if (res.config) setConfig(res.config)
      const list = await window.winessAPI.listProjects()
      projectsRef.current = list
      setProjects(list)
    } catch (err: unknown) {
      const msg = cleanErrorMessage(err, 'Falha ao trocar projeto no Kanban.')
      console.error('[Winess] Failed to switch project in Kanban:', msg)
      handleShowToast(msg, 'error')
    }
  }

  const handleAddProject = async (): Promise<void> => {
    try {
      const newProj = await window.winessAPI.addProject()
      if (!newProj) return
      await handleSelectProject(newProj.id)
    } catch (err: unknown) {
      const msg = cleanErrorMessage(err, 'Falha ao adicionar projeto')
      console.error('[Winess] Failed to add project:', msg)
      setToast({
        id: `toast-${Date.now()}`,
        message: msg,
        variant: 'error'
      })
    }
  }

  const handleRenameProject = async (id: string, newName: string): Promise<void> => {
    try {
      await window.winessAPI.renameProject(id, newName)
      const list = await window.winessAPI.listProjects()
      projectsRef.current = list
      setProjects(list)
    } catch (err: unknown) {
      const msg = cleanErrorMessage(err, 'Falha ao renomear projeto.')
      console.error('[Winess] Failed to rename project:', err)
      setToast({
        id: `toast-${Date.now()}`,
        message: msg,
        variant: 'error'
      })
    }
  }

  const handleRemoveProject = async (id: string): Promise<void> => {
    const projectToRemove = projects.find((p) => p.id === id)
    if (!projectToRemove) return

    const wasActive = config?.activeProjectId === id

    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id)
      projectsRef.current = next
      return next
    })
    if (wasActive) {
      setConfig((prev) => (prev ? { ...prev, activeProjectId: undefined } : null))
      setProjectsView('list')
    }

    try {
      await window.winessAPI.removeProject(id)
    } catch (err: unknown) {
      console.error('[Winess] Failed to remove project in storage:', err)
    }

    setToast({
      id: `toast-${Date.now()}`,
      message: `Projeto "${projectToRemove.name}" removido da lista`,
      actionLabel: 'Desfazer',
      onAction: async () => {
        setProjects((prev) => {
          const next = [projectToRemove, ...prev.filter((p) => p.id !== projectToRemove.id)]
          projectsRef.current = next
          return next
        })
        if (wasActive) {
          setConfig((prev) =>
            prev
              ? {
                  ...prev,
                  activeProjectId: projectToRemove.id
                }
              : null
          )
          setProjectsView('workspace')
        }
        try {
          const res = await window.winessAPI.restoreProject(projectToRemove, wasActive)
          if (res.config) {
            setConfig(res.config)
          }
          const list = await window.winessAPI.listProjects()
          projectsRef.current = list
          setProjects(list)
        } catch (err: unknown) {
          const msg = cleanErrorMessage(err, 'Falha ao restaurar projeto.')
          console.error('[Winess] Failed to restore project:', err)
          setToast({
            id: `toast-${Date.now()}`,
            message: msg,
            variant: 'error'
          })
        }
      }
    })
  }

  const handleRelocateProject = async (id: string): Promise<void> => {
    try {
      const updated = await window.winessAPI.relocateProject(id)
      if (!updated) return
      setProjects((prev) => {
        const next = prev.map((p) =>
          p.id === id ? { ...p, ...updated, path: updated.path, missing: false } : p
        )
        projectsRef.current = next
        return next
      })
      const list = await window.winessAPI.listProjects()
      projectsRef.current = list
      setProjects(list)
      const status = await window.winessAPI.checkSetup()
      if (status.config) setConfig(status.config)
      setToast({
        id: `toast-${Date.now()}`,
        message: 'Pasta atualizada',
        variant: 'info'
      })
    } catch (err: unknown) {
      const msg = cleanErrorMessage(err, 'Falha ao localizar pasta do projeto.')
      console.error('[Winess] Failed to relocate project:', msg)
      setToast({
        id: `toast-${Date.now()}`,
        message: msg,
        variant: 'error'
      })
    }
  }

  // Free Sessions handlers
  const handleCreateSession = useCallback((): void => {
    const currentSessions = sessionsRef.current
    const freeList = currentSessions.filter((s) => !s.projectId && !s.agentProfileId)
    const now = new Date().toISOString()
    const newSession: ChatSession = {
      id: `session-${Date.now()}`,
      title: `Session #${freeList.length + 1}`,
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    const updated = [newSession, ...currentSessions]
    setSessions(updated)
    sessionsRef.current = updated
    setActiveSessionId(newSession.id)
    setSettingsOpen(false)
    setActiveSection('sessions')
    window.winessAPI.saveSessions(updated)
    void applyNewChatDefaults()
  }, [applyNewChatDefaults])

  // Atalhos globais do app via registro único (hooks sempre antes de qualquer early return)
  useShortcut(
    'workspace.togglePanel',
    (e) => {
      e.preventDefault()
      handleUpdateWorkspace({ panelOpen: !activeWorkspaceState.panelOpen })
    },
    {
      enabled:
        !loading &&
        !showWizard &&
        !needsUserName &&
        !settingsOpen &&
        Boolean(activeProject) &&
        activeSection === 'projects' &&
        projectsView === 'workspace',
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  useShortcut(
    'general.newChat',
    (e) => {
      e.preventDefault()
      handleCreateSession()
    },
    {
      enabled: !loading && !showWizard && !needsUserName,
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  useShortcut(
    'general.openSettings',
    (e) => {
      if (settingsOpen) return
      e.preventDefault()
      setSettingsSection('general')
      setSettingsOpen(true)
    },
    {
      enabled: !loading && !showWizard && !needsUserName,
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  useShortcut(
    'general.showAllShortcuts',
    (e) => {
      e.preventDefault()
      setShortcutsSheetOpen((prev) => !prev)
    },
    {
      enabled: !loading && !showWizard && !needsUserName,
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  useShortcut(
    'general.closeSettings',
    (e) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return
      }
      e.preventDefault()
      setSettingsOpen(false)
    },
    {
      enabled: !loading && !showWizard && settingsOpen && !shortcutsSheetOpen,
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  useShortcut(
    'general.toggleSidebar',
    (e) => {
      e.preventDefault()
      handleToggleSidebarCollapse()
    },
    {
      enabled: !loading && !showWizard && !needsUserName,
      settingsOverride: shortcutsSettings,
      isRecordingOverride: isRecordingShortcut
    }
  )

  const handleSelectSession = (id: string): void => {
    setActiveSessionId(id)
    setSettingsOpen(false)
    setActiveSection('sessions')
  }

  const handleDeleteSession = (id: string): void => {
    const remainingFree = sessions.filter(
      (s) => !s.projectId && !s.agentProfileId && s.id !== id
    )
    let updated: ChatSession[]
    let nextActiveId: string

    if (remainingFree.length === 0) {
      const fallback = createDefaultFreeSession()
      updated = [fallback, ...sessions.filter((s) => s.id !== id)]
      nextActiveId = fallback.id
    } else {
      updated = sessions.filter((s) => s.id !== id)
      nextActiveId = remainingFree[0].id
    }

    setSessions(updated)
    sessionsRef.current = updated
    if (activeSessionId === id) {
      setActiveSessionId(nextActiveId)
    }
    window.winessAPI.saveSessions(updated)
  }

  // Project Chats handlers
  const handleCreateProjectChat = (projectId: string): void => {
    const now = new Date().toISOString()
    const newChat: ChatSession = {
      id: `session-${Date.now()}`,
      title: 'Novo chat',
      createdAt: now,
      updatedAt: now,
      projectId,
      messages: []
    }
    const updated = [newChat, ...sessions]
    setSessions(updated)
    sessionsRef.current = updated
    setActiveProjectChatId((prev) => ({ ...prev, [projectId]: newChat.id }))
    setSettingsOpen(false)
    setActiveSection('projects')
    setProjectsView('workspace')
    window.winessAPI.saveSessions(updated)
    void applyNewChatDefaults()
    window.winessAPI
      .listProjects()
      .then((list) => {
        projectsRef.current = list
        setProjects(list)
      })
      .catch((err) => {
        console.error('[Winess] Failed to revalidate projects on project chat create:', err)
      })
  }

  const handleSelectProjectChat = (projectId: string, chatId: string): void => {
    setActiveProjectChatId((prev) => ({ ...prev, [projectId]: chatId }))
    setSettingsOpen(false)
    setActiveSection('projects')
    setProjectsView('workspace')
    if (config?.activeProjectId !== projectId) {
      handleSelectProject(projectId).then(() => {
        setActiveProjectChatId((prev) => ({ ...prev, [projectId]: chatId }))
      })
    } else {
      window.winessAPI
        .listProjects()
        .then((list) => {
          projectsRef.current = list
          setProjects(list)
        })
        .catch((err) => {
          console.error('[Winess] Failed to revalidate projects on project chat select:', err)
        })
    }
  }

  const handleDeleteProjectChat = (projectId: string, chatId: string): void => {
    const remainingChats = sessions
      .filter((s) => s.projectId === projectId && s.id !== chatId)
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      )

    let updated: ChatSession[]
    let nextActiveId: string

    if (remainingChats.length === 0) {
      const now = new Date().toISOString()
      const newChat: ChatSession = {
        id: `session-${Date.now()}`,
        title: 'Novo chat',
        createdAt: now,
        updatedAt: now,
        projectId,
        messages: []
      }
      updated = [newChat, ...sessions.filter((s) => s.id !== chatId)]
      nextActiveId = newChat.id
    } else {
      updated = sessions.filter((s) => s.id !== chatId)
      nextActiveId = remainingChats[0].id
    }

    setSessions(updated)
    sessionsRef.current = updated
    setActiveProjectChatId((prev) => ({ ...prev, [projectId]: nextActiveId }))
    window.winessAPI.saveSessions(updated)

    // Clear linkedSessionId from any Kanban card in this project's board
    loadOrCreateKanbanBoard(projectId)
      .then((board) => {
        let changed = false
        const nextCards = { ...board.cards }
        for (const [cid, card] of Object.entries(nextCards)) {
          if (card.linkedSessionId === chatId) {
            const copy = { ...card }
            delete copy.linkedSessionId
            nextCards[cid] = copy
            changed = true
          }
        }
        if (changed) {
          scheduleBoardSave({ ...board, cards: nextCards }, true)
        }
      })
      .catch(() => {
        // ignore
      })
  }

  const handleRenameSession = (id: string, newTitle: string): void => {
    const updated = sessions.map((s) =>
      s.id === id
        ? {
            ...s,
            title: newTitle,
            titleEditedByUser: true,
            updatedAt: new Date().toISOString()
          }
        : s
    )
    setSessions(updated)
    sessionsRef.current = updated
    window.winessAPI.saveSessions(updated)
  }

  const handleBackToProjectsList = (): void => {
    setProjectsView('list')
  }

  const getCurrentOpenSession = (): ChatSession | undefined => {
    if (activeSection === 'projects' && projectsView === 'workspace' && activeProject) {
      const currentChatId = activeProjectChatId[activeProject.id]
      return (
        sessions.find(
          (s) =>
            s.id === currentChatId &&
            s.projectId === activeProject.id &&
            (!s.agentProfileId || Boolean(s.kanbanCardId))
        ) ||
        sessions
          .filter(
            (s) =>
              s.projectId === activeProject.id &&
              (!s.agentProfileId || Boolean(s.kanbanCardId))
          )
          .sort(
            (a, b) =>
              new Date(b.updatedAt || b.createdAt).getTime() -
              new Date(a.updatedAt || a.createdAt).getTime()
          )[0]
      )
    }
    return (
      sessions.find((s) => s.id === activeSessionId && !s.projectId && !s.agentProfileId) ||
      sessions.find((s) => !s.projectId && !s.agentProfileId) ||
      sessions[0]
    )
  }

  const resolveChatWorkingDirectory = (
    session?: ChatSession,
    projectList: Project[] = projectsRef.current
  ): string => {
    if (!session) return userHomeDir || ''
    if (session.projectId) {
      const proj =
        projectList.find((p) => p.id === session.projectId) ||
        projectsRef.current.find((p) => p.id === session.projectId) ||
        projects.find((p) => p.id === session.projectId)
      return proj?.path || ''
    }
    return session.workingDirectory || userHomeDir || ''
  }

  const sendPromptToSession = async (
    sessionId: string,
    prompt: string,
    opts?: {
      agentId?: AgentId
      agentProfileId?: string
      model?: string
      overrideWorkingDirectory?: string
      kanbanCardId?: string
      kanbanProjectId?: string
      disableFailover?: boolean
      requestId?: string
      sessionOverride?: ChatSession
      skipKanbanPreMark?: boolean
      pendingAttachments?: PendingAttachment[]
    }
  ): Promise<boolean> => {
    const targetSession =
      opts?.sessionOverride || sessionsRef.current.find((s) => s.id === sessionId)
    if (!targetSession) return false

    let latestProjects = projectsRef.current
    if (targetSession.projectId) {
      latestProjects = await window.winessAPI.listProjects()
      projectsRef.current = latestProjects
      setProjects(latestProjects)

      const chatProject = latestProjects.find((p) => p.id === targetSession.projectId)
      if (!chatProject || chatProject.missing || !chatProject.path) {
        handleShowToast(
          'A pasta deste projeto não foi encontrada. Localize a pasta para continuar.',
          'error'
        )
        return false
      }
    }

    let effectiveWorkingDirectory =
      opts?.overrideWorkingDirectory ||
      resolveChatWorkingDirectory(targetSession, latestProjects)

    if (!targetSession.projectId && (!effectiveWorkingDirectory || !userHomeDir)) {
      try {
        const home = await window.winessAPI.getHomeDir()
        if (home) {
          setUserHomeDir(home)
          effectiveWorkingDirectory =
            opts?.overrideWorkingDirectory || targetSession.workingDirectory || home
        }
      } catch (err) {
        console.error('[Winess] Failed to resolve home directory via IPC:', err)
      }
    }

    if (!effectiveWorkingDirectory) {
      handleShowToast('Diretório de trabalho não definido.', 'error')
      return false
    }

    const currentConfig = configRef.current
    const currentAgents = agentsRef.current
    let effectiveAgentId: AgentId
    if (opts?.agentId) {
      effectiveAgentId = opts.agentId
    } else if (currentConfig?.routingMode === 'AUTO') {
      const enabledSorted = sortAgentsByPriority(
        currentAgents.filter((a) => a.available && a.enabled),
        currentConfig.agentPriority
      )
      const readyQueue = enabledSorted.filter((a) => a.quotaStatus !== 'exhausted')
      const activeRunning = enabledSorted.find((a) => a.quotaStatus === 'running')
      const preferredReady = readyQueue.find((a) => a.id === currentConfig.selectedAgentId)
      effectiveAgentId =
        activeRunning?.id ||
        preferredReady?.id ||
        readyQueue[0]?.id ||
        enabledSorted[0]?.id ||
        resolveFallbackAgentId(currentConfig, currentAgents)
    } else {
      effectiveAgentId = resolveFallbackAgentId(currentConfig, currentAgents)
    }
    const manualChatModel =
      currentConfig?.routingMode === 'MANUAL' &&
      newChatManualModelOverride?.agentId === effectiveAgentId
        ? newChatManualModelOverride.modelId
        : undefined
    const selectedModelId =
      opts?.model || manualChatModel || currentConfig?.selectedModels?.[effectiveAgentId]

    // Resolve and upload pending attachments before mutating session state
    const resolvedAttachments: ChatAttachment[] = []
    if (opts?.pendingAttachments && opts.pendingAttachments.length > 0) {
      const uploadMeta = {
        sessionId: targetSession.id,
        projectId: targetSession.projectId,
        cli: effectiveAgentId,
        model: selectedModelId
      }
      try {
        for (const att of opts.pendingAttachments) {
          if (att.existingLibraryItemId && att.existingStoredPath) {
            resolvedAttachments.push({
              libraryItemId: att.existingLibraryItemId,
              name: att.name,
              size: att.size,
              category: att.category,
              mimeType: att.mimeType,
              storedPath: att.existingStoredPath
            })
            continue
          }

          let uploadedItem: LibraryFileItem | null = null
          if (att.pickToken) {
            uploadedItem = await window.winessAPI.libraryUploadPicked({
              token: att.pickToken,
              meta: uploadMeta
            })
          } else if (att.buffer) {
            uploadedItem = await window.winessAPI.libraryUploadBuffer({
              name: att.name,
              data: att.buffer,
              mimeType: att.mimeType,
              meta: uploadMeta
            })
          }

          if (uploadedItem) {
            const latestVersion = uploadedItem.versions[uploadedItem.versions.length - 1]
            resolvedAttachments.push({
              libraryItemId: uploadedItem.id,
              name: uploadedItem.name,
              size: uploadedItem.size,
              category: uploadedItem.category,
              mimeType: uploadedItem.mimeType,
              storedPath: latestVersion?.storedPath || ''
            })
          }
        }
      } catch (err) {
        handleShowToast(
          cleanErrorMessage(err, 'Falha ao enviar anexo para a biblioteca.'),
          'error'
        )
        return false
      }
    }

    const trimmedPrompt = prompt.trim()
    if (!trimmedPrompt && resolvedAttachments.length === 0) {
      return false
    }

    const requestId =
      opts?.requestId || `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    activeRequestsRef.current.add(requestId)
    setActiveRequestId(requestId)

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
      attachments: resolvedAttachments.length > 0 ? resolvedAttachments : undefined
    }

    const historyForContext = targetSession.messages.map((m) => ({
      role: m.role,
      content: m.content,
      agentName: m.agentName
    }))

    const titleSource = trimmedPrompt || resolvedAttachments[0]?.name || 'Novo chat'
    const updatedTitle =
      !targetSession.titleEditedByUser && targetSession.messages.length === 0
        ? titleSource.slice(0, 34) + (titleSource.length > 34 ? '...' : '')
        : targetSession.title

    const currentSessions = sessionsRef.current
    const existsInList = currentSessions.some((s) => s.id === targetSession.id)
    const updatedSessions = existsInList
      ? currentSessions.map((s) =>
          s.id === targetSession.id
            ? {
                ...s,
                title: updatedTitle,
                updatedAt: new Date().toISOString(),
                messages: [...s.messages, userMsg]
              }
            : s
        )
      : [
          {
            ...targetSession,
            title: updatedTitle,
            updatedAt: new Date().toISOString(),
            messages: [...targetSession.messages, userMsg]
          },
          ...currentSessions
        ]

    setSessions(updatedSessions)
    sessionsRef.current = updatedSessions
    await window.winessAPI.saveSessions(updatedSessions)

    const modelOption = resolveModelOption(
      modelsCacheRef.current,
      effectiveAgentId,
      selectedModelId
    )

    if (!opts?.skipKanbanPreMark) {
      markCardRunningOnManualSend(targetSession, requestId, modelOption.label)
    }

    const promptForCli =
      trimmedPrompt || (resolvedAttachments.length > 0 ? 'Analise o(s) arquivo(s) anexado(s).' : '')

    await window.winessAPI.sendPrompt({
      requestId,
      sessionId: targetSession.id,
      prompt: promptForCli,
      history: historyForContext,
      workingDirectory: effectiveWorkingDirectory,
      overrideWorkingDirectory: opts?.overrideWorkingDirectory,
      agentId: opts?.agentId,
      agentProfileId: opts?.agentProfileId || targetSession.agentProfileId,
      projectId: targetSession?.projectId,
      kanbanCardId: opts?.kanbanCardId || targetSession.kanbanCardId,
      kanbanProjectId: opts?.kanbanProjectId || targetSession.projectId,
      model: opts?.model,
      disableFailover: opts?.disableFailover,
      attachments: resolvedAttachments.length > 0 ? resolvedAttachments : undefined
    })
    return true
  }

  const handleSendPrompt = async (
    prompt: string,
    attachments?: PendingAttachment[]
  ): Promise<void> => {
    const currentSession = getCurrentOpenSession()
    if (!currentSession) return
    await sendPromptToSession(currentSession.id, prompt, {
      pendingAttachments: attachments
    })
  }

  // Custom Agents Section Handlers
  const handleChangeAgentsSubView = useCallback(
    (view: AgentsSubView, agentId?: string | null): void => {
      setAgentsSubView(view)
      if (agentId !== undefined) {
        setSelectedCustomAgentId(agentId)
        if (agentId) {
          window.winessAPI
            .agentsRunsList({ agentId })
            .then((runs) => {
              setRunsByAgent((prev) => {
                const next = { ...prev, [agentId]: runs }
                runsByAgentRef.current = next
                return next
              })
            })
            .catch(() => {
              // ignore
            })
        }
      }
    },
    []
  )

  const handleSaveCustomAgent = async (
    draft: Partial<AgentProfile> & { id?: string }
  ): Promise<AgentProfile> => {
    const saved = await window.winessAPI.agentsSave(draft)
    setCustomAgents((prev) => {
      const exists = prev.some((a) => a.id === saved.id)
      const next = exists
        ? prev.map((a) => (a.id === saved.id ? saved : a))
        : [...prev, saved]
      customAgentsRef.current = next
      return next
    })
    return saved
  }

  const handleDeleteCustomAgent = async (agentId: string): Promise<void> => {
    await window.winessAPI.agentsDelete(agentId)
    setCustomAgents((prev) => {
      const next = prev.filter((a) => a.id !== agentId)
      customAgentsRef.current = next
      return next
    })
    setRunsByAgent((prev) => {
      const copy = { ...prev }
      delete copy[agentId]
      runsByAgentRef.current = copy
      return copy
    })
    setSessions((prev) => {
      const next = prev.filter((s) => !(s.agentProfileId === agentId && !s.kanbanCardId))
      sessionsRef.current = next
      return next
    })
    setSkills((prev) =>
      prev.map((s) =>
        s.agentIds.includes(agentId)
          ? { ...s, agentIds: s.agentIds.filter((id) => id !== agentId) }
          : s
      )
    )
    if (selectedCustomAgentId === agentId) {
      setSelectedCustomAgentId(null)
      setAgentsSubView('list')
    }
    handleShowToast('Agente excluído', 'default')
  }

  const handleToggleAgentRoutine = async (
    agentId: string,
    enabled: boolean
  ): Promise<void> => {
    try {
      const updated = await window.winessAPI.agentsToggleRoutine({ agentId, enabled })
      setCustomAgents((prev) => {
        const next = prev.map((a) => (a.id === agentId ? updated : a))
        customAgentsRef.current = next
        return next
      })
    } catch (err) {
      const msg = cleanErrorMessage(err, 'Falha ao alternar rotina.')
      handleShowToast(msg, 'error')
    }
  }

  const handleQuickChangeAgentModel = async (
    agentId: string,
    modelId: string,
    modelLabel?: string
  ): Promise<AgentProfile | void> => {
    try {
      const updated = await window.winessAPI.agentsQuickModel({
        agentId,
        modelId,
        modelLabel
      })
      setCustomAgents((prev) => {
        const next = prev.map((a) => (a.id === agentId ? updated : a))
        customAgentsRef.current = next
        return next
      })
      return updated
    } catch (err) {
      const msg = cleanErrorMessage(err, 'Falha ao atualizar modelo do agente.')
      handleShowToast(msg, 'error')
    }
  }

  const handleRunCustomAgentNow = async (
    agentId: string,
    promptOverride?: string
  ): Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }> => {
    const res = await window.winessAPI.agentsRunNow({
      agentId,
      promptOverride,
      trigger: 'manual'
    })
    if (res.run) {
      const runRecord = res.run
      setRunsByAgent((prev) => {
        const list = prev[agentId] || []
        const exists = list.some((r) => r.id === runRecord.id)
        const nextList = exists
          ? list.map((r) => (r.id === runRecord.id ? runRecord : r))
          : [runRecord, ...list]
        const next = { ...prev, [agentId]: nextList }
        runsByAgentRef.current = next
        return next
      })
    }
    return res
  }

  const handleStopCustomAgentRun = async (
    agentId: string,
    runId?: string
  ): Promise<boolean> => {
    return window.winessAPI.agentsStopRun({ agentId, runId })
  }

  const handleOpenAgentRunAsChat = async (
    agentId: string,
    runId: string
  ): Promise<ChatSession> => {
    const session = await window.winessAPI.agentsOpenRunAsChat({ agentId, runId })
    const allSessions = await window.winessAPI.getSessions()
    sessionsRef.current = allSessions
    setSessions(allSessions)
    return session
  }

  const handleCreateAgentChatSession = async (
    agent: AgentProfile
  ): Promise<ChatSession> => {
    const nowIso = new Date().toISOString()
    const scopeProj = agent.scopeProjectId
      ? projectsRef.current.find((p) => p.id === agent.scopeProjectId)
      : null
    const existingCount = sessionsRef.current.filter(
      (s) => s.agentProfileId === agent.id && !s.kanbanCardId
    ).length
    const newSession: ChatSession = {
      id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${agent.name} #${existingCount + 1}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      agentProfileId: agent.id,
      workingDirectory: scopeProj ? scopeProj.path : userHomeDir,
      messages: []
    }
    const updated = [newSession, ...sessionsRef.current]
    setSessions(updated)
    sessionsRef.current = updated
    await window.winessAPI.saveSessions(updated)
    return newSession
  }

  const handleDeleteAgentChatSession = async (sessionId: string): Promise<void> => {
    const updated = sessionsRef.current.filter((s) => s.id !== sessionId)
    setSessions(updated)
    sessionsRef.current = updated
    await window.winessAPI.saveSessions(updated)
  }

  const handleSendAgentChatMessage = async (
    agent: AgentProfile,
    sessionId: string,
    prompt: string,
    attachments?: PendingAttachment[]
  ): Promise<void> => {
    const scopeProj = agent.scopeProjectId
      ? projectsRef.current.find((p) => p.id === agent.scopeProjectId)
      : null
    if (agent.scopeProjectId && (!scopeProj || scopeProj.missing)) {
      handleShowToast(
        `Pasta do projeto de escopo não encontrada para ${agent.name}.`,
        'error'
      )
      return
    }
    const cwd = scopeProj ? scopeProj.path : userHomeDir
    await sendPromptToSession(sessionId, prompt, {
      agentId: agent.cliId,
      agentProfileId: agent.id,
      model: agent.modelId,
      overrideWorkingDirectory: cwd,
      disableFailover: true,
      skipKanbanPreMark: true,
      pendingAttachments: attachments
    })
  }

  // Library (Files) Section Handlers
  const handleUpdateLibraryItem = async (
    payload: LibraryUpdatePayload
  ): Promise<LibraryFileItem> => {
    const updated = await window.winessAPI.libraryUpdate(payload)
    setLibraryItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
    return updated
  }

  const handleRemoveLibraryItem = async (id: string): Promise<void> => {
    await window.winessAPI.libraryRemove(id)
    setLibraryItems((prev) => prev.filter((item) => item.id !== id))
    if (selectedFileId === id) {
      setSelectedFileId(null)
    }
    void refreshLibrary()
  }

  // Recarrega do disco após a limpeza, para que um próximo saveSessions não regrave o que foi apagado.
  // (Não há debounce de sessões: todo saveSessions parte de sessionsRef/prev, atualizados aqui.)
  const handlePrivacyDataCleared = async (categories: PrivacyCategoryId[]): Promise<void> => {
    if (categories.includes('sessions')) {
      let fresh = await window.winessAPI.getSessions()
      const freeChat = fresh.find((s) => !s.projectId && !s.agentProfileId)
      const activeSurvived = fresh.some((s) => s.id === activeSessionId)
      let nextActiveId = activeSurvived ? activeSessionId : freeChat?.id
      if (!nextActiveId) {
        const emptyChat = createDefaultFreeSession()
        fresh = [emptyChat, ...fresh]
        nextActiveId = emptyChat.id
      }
      sessionsRef.current = fresh
      setSessions(fresh)
      setActiveSessionId(nextActiveId)
      setActiveProjectChatId({})
      if (!activeSurvived && !freeChat) {
        await window.winessAPI.saveSessions(fresh)
      }
    }
    if (categories.includes('library')) {
      setSelectedFileId(null)
      setPendingInitialAttachments([])
      await refreshLibrary()
    }
    if (categories.includes('agentRuns')) {
      runsByAgentRef.current = {}
      setRunsByAgent({})
      setLiveRunOutputs({})
    }
  }

  const handleOpenAttachment = useCallback((attachment: ChatAttachment): void => {
    setSelectedFileId(attachment.libraryItemId)
    setActiveSection('files')
  }, [])

  const handleGoToSession = (sessionId: string): void => {
    const target = sessionsRef.current.find((s) => s.id === sessionId)
    if (!target) {
      handleShowToast('Conversa não encontrada.', 'info')
      return
    }
    if (target.agentProfileId && !target.kanbanCardId) {
      handleChangeAgentsSubView('detail', target.agentProfileId)
      setActiveSection('agents')
      return
    }
    if (target.projectId) {
      handleSelectProjectChat(target.projectId, target.id)
      return
    }
    handleSelectSession(target.id)
  }

  const handleAttachInNewChat = (item: LibraryFileItem, version?: number): void => {
    const targetVersion =
      (version !== undefined ? item.versions.find((v) => v.version === version) : undefined) ||
      item.versions[item.versions.length - 1]
    if (!targetVersion?.storedPath) {
      handleShowToast('Arquivo indisponível para anexar.', 'error')
      return
    }

    const pending: PendingAttachment = {
      id: `lib-${item.id}-v${targetVersion.version}-${Date.now()}`,
      name: item.name,
      size: targetVersion.size,
      category: item.category,
      mimeType: item.mimeType,
      existingLibraryItemId: item.id,
      existingStoredPath: targetVersion.storedPath
    }

    setPendingInitialAttachments([pending])

    if (item.projectId) {
      const proj = projectsRef.current.find((p) => p.id === item.projectId)
      if (proj && !proj.missing) {
        handleCreateProjectChat(proj.id)
        return
      }
    }
    handleCreateSession()
  }

  const handleConsumedInitialAttachments = useCallback((): void => {
    setPendingInitialAttachments([])
  }, [])

  // Skills Section Handlers
  const handleChangeSkillsSubView = useCallback(
    (view: SkillsSubView, skillId?: string | null): void => {
      setSkillsSubView(view)
      if (skillId !== undefined) {
        setSelectedSkillId(skillId)
      } else if (view === 'list' || view === 'create') {
        setSelectedSkillId(null)
      }
    },
    []
  )

  const handleSaveSkill = async (payload: SkillSavePayload): Promise<SkillRecord> => {
    const saved = await window.winessAPI.skillsSave(payload)
    setSkills((prev) => {
      const exists = prev.some((s) => s.id === saved.id)
      return exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...prev]
    })
    return saved
  }

  const handleSyncAgentSkills = useCallback(
    async (agentId: string, linkedSkillIds: string[]): Promise<void> => {
      if (!agentId) return
      const targetSet = new Set(linkedSkillIds)
      const latestSkills = await window.winessAPI.skillsList()
      const updatedMap = new Map<string, SkillRecord>()

      for (const skill of latestSkills) {
        const hasAgent = Array.isArray(skill.agentIds) && skill.agentIds.includes(agentId)
        const shouldHave = targetSet.has(skill.id)
        if (hasAgent === shouldHave) continue

        const nextAgentIds = shouldHave
          ? Array.from(new Set([...(skill.agentIds || []), agentId]))
          : (skill.agentIds || []).filter((id) => id !== agentId)

        const saved = await window.winessAPI.skillsSave({
          id: skill.id,
          name: skill.name,
          emoji: skill.emoji,
          whenToUse: skill.whenToUse,
          scopeProjectId: skill.scopeProjectId,
          trigger: skill.trigger,
          appliesTo: skill.appliesTo,
          enabled: skill.enabled,
          agentIds: nextAgentIds,
          instructions: skill.instructions,
          files: skill.files,
          source: skill.source
        })
        updatedMap.set(saved.id, saved)
      }

      if (updatedMap.size > 0) {
        setSkills((prev) => prev.map((s) => updatedMap.get(s.id) || s))
      }
    },
    []
  )

  const handleDeleteSkill = async (skillId: string): Promise<void> => {
    await window.winessAPI.skillsDelete(skillId)
    setSkills((prev) => prev.filter((s) => s.id !== skillId))
    if (selectedSkillId === skillId) {
      setSelectedSkillId(null)
      setSkillsSubView('list')
    }
    handleShowToast('Skill excluída', 'default')
  }

  const handleToggleSkill = async (
    skillId: string,
    enabled: boolean
  ): Promise<SkillRecord> => {
    const updated = await window.winessAPI.skillsToggle({ skillId, enabled })
    setSkills((prev) => prev.map((s) => (s.id === skillId ? updated : s)))
    return updated
  }

  const handleImportSkills = async (
    payload: SkillImportExecutePayload
  ): Promise<SkillRecord[]> => {
    const res = await window.winessAPI.skillsImport(payload)
    if (!res.ok) {
      throw new Error(res.error || 'Falha ao importar skill.')
    }
    const imported = res.skills || []
    if (imported.length > 0) {
      setSkills((prev) => {
        const importedIds = new Set(imported.map((s) => s.id))
        return [...imported, ...prev.filter((s) => !importedIds.has(s.id))]
      })
    }
    return imported
  }

  const handleTestSkillInChat = async (skill: SkillRecord): Promise<void> => {
    const scopedProject = skill.scopeProjectId
      ? projectsRef.current.find((p) => p.id === skill.scopeProjectId)
      : null
    if (scopedProject) {
      await handleSelectProject(scopedProject.id)
    } else {
      setActiveSection('sessions')
    }
    handleShowToast(`Pronto para testar a skill "${skill.name}" neste chat`, 'info')
  }

  const ensureLinkedProjectChatForCard = async (
    card: KanbanCard,
    projectId: string
  ): Promise<ChatSession> => {
    const existing = card.linkedSessionId
      ? sessionsRef.current.find((s) => s.id === card.linkedSessionId)
      : sessionsRef.current.find((s) => s.kanbanCardId === card.id && s.projectId === projectId)

    if (existing) {
      if (!existing.kanbanCardId) {
        const patched = sessionsRef.current.map((s) =>
          s.id === existing.id ? { ...s, kanbanCardId: card.id } : s
        )
        setSessions(patched)
        sessionsRef.current = patched
        await window.winessAPI.saveSessions(patched)
      }
      return { ...existing, kanbanCardId: card.id }
    }

    const nowIso = new Date().toISOString()
    const chatTitle = `${card.emoji ? `${card.emoji} ` : ''}${card.title}`.trim()
    const newChat: ChatSession = {
      id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: chatTitle || 'Nova tarefa',
      createdAt: nowIso,
      updatedAt: nowIso,
      projectId,
      kanbanCardId: card.id,
      titleEditedByUser: true,
      messages: []
    }

    const updated = [newChat, ...sessionsRef.current]
    setSessions(updated)
    sessionsRef.current = updated
    setActiveProjectChatId((prev) => ({
      ...prev,
      [projectId]: prev[projectId] || newChat.id
    }))
    await window.winessAPI.saveSessions(updated)
    return newChat
  }

  const handleOpenOrCreateCardChat = async (
    card: KanbanCard,
    projectId: string
  ): Promise<void> => {
    const chat = await ensureLinkedProjectChatForCard(card, projectId)
    const board =
      getCachedKanbanBoard(projectId) || (await loadOrCreateKanbanBoard(projectId))
    if (board.cards[card.id] && board.cards[card.id].linkedSessionId !== chat.id) {
      scheduleBoardSave(
        {
          ...board,
          cards: {
            ...board.cards,
            [card.id]: {
              ...board.cards[card.id],
              linkedSessionId: chat.id,
              updatedAt: new Date().toISOString()
            }
          }
        },
        true
      )
    }
    handleSelectProjectChat(projectId, chat.id)
  }

  const handleRunCardWithAgent = async (
    card: KanbanCard,
    projectId: string
  ): Promise<void> => {
    // 1. Validate project folder exists
    const latestProjects = await window.winessAPI.listProjects()
    projectsRef.current = latestProjects
    setProjects(latestProjects)
    const project = latestProjects.find((p) => p.id === projectId)

    if (!project || project.missing || !project.path) {
      handleShowToast(
        'A pasta deste projeto não foi encontrada. Localize a pasta para continuar.',
        'warning'
      )
      return
    }

    // 2. Ensure linked project chat exists (without navigating away from Kanban)
    const targetChat = await ensureLinkedProjectChatForCard(card, projectId)

    // 3. Build prompt = "<título>\n\n<descrição>" + pending checklist as `- [ ]`
    const prompt = buildCardPrompt(card)

    // 4. Resolve agent & model (support both created custom agents and direct local CLIs)
    const customProfile = card.customAgentId
      ? customAgentsRef.current.find((a) => a.id === card.customAgentId) || null
      : null

    if (customProfile) {
      const activeRuns = runsByAgentRef.current[customProfile.id] || []
      if (activeRuns.some((r) => r.status === 'running')) {
        handleShowToast(
          `O agente "${customProfile.name}" já está em execução no momento.`,
          'warning'
        )
        return
      }
    }

    const effectiveAgentId: AgentId =
      customProfile?.cliId || card.agentId || resolveFallbackAgentId(config, agents)
    const agentInfo = agents.find((a) => a.id === effectiveAgentId)
    const effectiveModelId = customProfile
      ? customProfile.modelId
      : config?.selectedModels?.[effectiveAgentId]
    const modelOption = resolveModelOption(
      modelsCacheRef.current,
      effectiveAgentId,
      effectiveModelId,
      customProfile?.modelLabel
    )
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    const nowIso = new Date().toISOString()

    // 5. Update card status = 'running', move to column with role === 'running'
    const currentBoard =
      getCachedKanbanBoard(projectId) || (await loadOrCreateKanbanBoard(projectId))
    let nextBoard = moveCardToRoleColumn(currentBoard, card.id, 'running')
    const latestCard = nextBoard.cards[card.id] || card
    nextBoard = {
      ...nextBoard,
      cards: {
        ...nextBoard.cards,
        [card.id]: {
          ...latestCard,
          linkedSessionId: targetChat.id,
          agentId: effectiveAgentId,
          customAgentId: customProfile ? customProfile.id : undefined,
          agentStatus: 'running',
          agentModel: modelOption.label,
          agentStartedAt: nowIso,
          lastRequestId: requestId,
          lastError: undefined,
          updatedAt: nowIso
        }
      }
    }
    scheduleBoardSave(nextBoard, true)

    // 6. Stay in Kanban and show toast with "Abrir chat"
    const displayAgentLabel = customProfile
      ? `${customProfile.emoji} ${customProfile.name}`
      : agentInfo?.name || effectiveAgentId

    handleShowToast(
      `Executando com ${displayAgentLabel}`,
      'info',
      'Abrir chat',
      () => {
        handleSelectProjectChat(projectId, targetChat.id)
      }
    )

    // 7. Dispatch prompt to runner (project.path ALWAYS wins as cwd for Kanban cards)
    await sendPromptToSession(targetChat.id, prompt, {
      agentId: effectiveAgentId,
      agentProfileId: customProfile?.id,
      model: effectiveModelId,
      overrideWorkingDirectory: project.path,
      kanbanCardId: card.id,
      kanbanProjectId: project.id,
      disableFailover: Boolean(customProfile),
      requestId,
      sessionOverride: targetChat,
      skipKanbanPreMark: true
    })
  }

  const handleUnlinkCardChat = (cardId: string, projectId: string): void => {
    const patched = sessionsRef.current.map((s) => {
      if (s.kanbanCardId === cardId && s.projectId === projectId) {
        const next = { ...s }
        delete next.kanbanCardId
        return next
      }
      return s
    })
    setSessions(patched)
    sessionsRef.current = patched
    void window.winessAPI.saveSessions(patched)
  }

  const handleStopCardAgent = async (
    card: KanbanCard,
    projectId: string
  ): Promise<void> => {
    if (card.lastRequestId) {
      abortedRequestsRef.current.add(card.lastRequestId)
      activeRequestsRef.current.delete(card.lastRequestId)
      await window.winessAPI.abortPrompt(card.lastRequestId)
      if (activeRequestId === card.lastRequestId) {
        setActiveRequestId(null)
      }
    }

    const currentBoard =
      getCachedKanbanBoard(projectId) || (await loadOrCreateKanbanBoard(projectId))
    const latestCard = currentBoard.cards[card.id]
    if (!latestCard) return

    const nowIso = new Date().toISOString()
    scheduleBoardSave(
      {
        ...currentBoard,
        cards: {
          ...currentBoard.cards,
          [card.id]: {
            ...latestCard,
            agentStatus: 'error',
            lastError: 'Interrompido',
            agentFinishedAt: nowIso,
            updatedAt: nowIso
          }
        }
      },
      true
    )
  }

  const handleSendCardAdjustment = async (
    card: KanbanCard,
    projectId: string,
    text: string
  ): Promise<void> => {
    const latestProjects = await window.winessAPI.listProjects()
    projectsRef.current = latestProjects
    setProjects(latestProjects)
    const project = latestProjects.find((p) => p.id === projectId)

    if (!project || project.missing || !project.path) {
      handleShowToast(
        'A pasta deste projeto não foi encontrada. Localize a pasta para continuar.',
        'warning'
      )
      return
    }

    const targetChat = await ensureLinkedProjectChatForCard(card, projectId)
    const customProfile = card.customAgentId
      ? customAgentsRef.current.find((a) => a.id === card.customAgentId) || null
      : null

    if (customProfile) {
      const activeRuns = runsByAgentRef.current[customProfile.id] || []
      if (activeRuns.some((r) => r.status === 'running')) {
        handleShowToast(
          `O agente "${customProfile.name}" já está em execução no momento.`,
          'warning'
        )
        return
      }
    }

    const effectiveAgentId: AgentId =
      customProfile?.cliId || card.agentId || resolveFallbackAgentId(config, agents)
    const effectiveModelId = customProfile
      ? customProfile.modelId
      : config?.selectedModels?.[effectiveAgentId]
    const modelOption = resolveModelOption(
      modelsCacheRef.current,
      effectiveAgentId,
      effectiveModelId,
      customProfile?.modelLabel
    )
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
    const nowIso = new Date().toISOString()

    const currentBoard =
      getCachedKanbanBoard(projectId) || (await loadOrCreateKanbanBoard(projectId))
    let nextBoard = moveCardToRoleColumn(currentBoard, card.id, 'running')
    const latestCard = nextBoard.cards[card.id] || card
    nextBoard = {
      ...nextBoard,
      cards: {
        ...nextBoard.cards,
        [card.id]: {
          ...latestCard,
          linkedSessionId: targetChat.id,
          agentId: effectiveAgentId,
          customAgentId: customProfile ? customProfile.id : undefined,
          agentStatus: 'running',
          agentModel: modelOption.label,
          agentStartedAt: nowIso,
          lastRequestId: requestId,
          lastError: undefined,
          updatedAt: nowIso
        }
      }
    }
    scheduleBoardSave(nextBoard, true)

    await sendPromptToSession(targetChat.id, text, {
      agentId: effectiveAgentId,
      agentProfileId: customProfile?.id,
      model: effectiveModelId,
      overrideWorkingDirectory: project.path,
      kanbanCardId: card.id,
      kanbanProjectId: project.id,
      disableFailover: Boolean(customProfile),
      requestId,
      sessionOverride: targetChat,
      skipKanbanPreMark: true
    })
  }

  const handleAbortPrompt = async (): Promise<void> => {
    if (!activeRequestId) return
    abortedRequestsRef.current.add(activeRequestId)
    activeRequestsRef.current.delete(activeRequestId)
    await window.winessAPI.abortPrompt(activeRequestId)
    setActiveRequestId(null)
  }

  useEffect(() => {
    const unsubscribe = window.winessAPI.notifications.onClicked((target) => {
      setSettingsOpen(false)
      if (target.kind === 'kanbanCard') {
        setActiveSection('kanban')
        void handleSelectProjectInKanban(target.projectId)
        setKanbanFocusCardRequest({
          projectId: target.projectId,
          cardId: target.cardId,
          nonce: Date.now()
        })
        return
      }
      if (target.kind === 'agent') {
        handleChangeAgentsSubView('detail', target.agentId)
        setActiveSection('agents')
        void window.winessAPI.notifications.markRead({ kind: 'agent', id: target.agentId })
        return
      }
      if (target.projectId) {
        handleSelectProjectChat(target.projectId, target.sessionId)
      } else {
        handleGoToSession(target.sessionId)
      }
      void window.winessAPI.notifications.markRead({ kind: 'session', id: target.sessionId })
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    if (settingsOpen) return
    if (activeSection === 'sessions' && activeSessionId) {
      void window.winessAPI.notifications.markRead({ kind: 'session', id: activeSessionId })
      return
    }
    if (
      activeSection === 'projects' &&
      projectsView === 'workspace' &&
      activeProject?.id &&
      activeProjectChatId[activeProject.id]
    ) {
      void window.winessAPI.notifications.markRead({
        kind: 'session',
        id: activeProjectChatId[activeProject.id]
      })
      return
    }
    if (activeSection === 'agents' && selectedCustomAgentId) {
      void window.winessAPI.notifications.markRead({
        kind: 'agent',
        id: selectedCustomAgentId
      })
    }
  }, [
    settingsOpen,
    activeSection,
    activeSessionId,
    projectsView,
    activeProject?.id,
    activeProjectChatId,
    selectedCustomAgentId
  ])

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
        <div className="bg-[var(--side)] border border-[var(--line)] rounded-[10px] px-5 py-3 text-xs font-mono text-[var(--muted)] animate-pulse">
          Inicializando Winess Agent…
        </div>
      </div>
    )
  }

  if (showWizard) {
    return (
      <SetupWizard
        initialAgents={agents}
        initialStep={isReconfiguring ? 'agents' : 'identity'}
        initialUserName={config?.userDisplayName ?? suggestedUserName}
        suggestedUserName={suggestedUserName}
        onComplete={handleCompleteWizard}
        isReconfiguring={isReconfiguring}
        onCancelReconfigure={
          isReconfiguring
            ? () => {
                setShowWizard(false)
                setIsReconfiguring(false)
              }
            : undefined
        }
      />
    )
  }

  if (needsUserName) {
    return (
      <UserIdentityStep
        initialName={suggestedUserName}
        suggestedName={suggestedUserName}
        onSubmit={handleSaveUserName}
        onSkip={() => handleSaveUserName('')}
      />
    )
  }

  const generalSettings = normalizeGeneralSettingsWithFallback(config?.general, userHomeDir)
  const modelsSettings = normalizeModelsSettings(config)
  const permissionsSettings = normalizePermissionsSettings(config?.permissions)
  const chatSettings = normalizeChatSettings(config?.chat)
  const notificationsSettings = normalizeNotificationsSettings(config?.notifications)

  const effectiveSelectedModels =
    config?.routingMode === 'MANUAL' && newChatManualModelOverride
      ? {
          ...(config.selectedModels || {}),
          [newChatManualModelOverride.agentId]: newChatManualModelOverride.modelId
        }
      : config?.selectedModels

  // Em Configurações → Sobre o próprio card já informa, sem contar como dispensa.
  const bannerUpdate =
    pendingUpdate && !updateNoticeDismissed && !(settingsOpen && settingsSection === 'about')
      ? pendingUpdate
      : null

  return (
    <ShortcutsProvider settings={shortcutsSettings} isRecording={isRecordingShortcut}>
      <div
        className={`h-screen w-screen grid ${
          bannerUpdate ? 'grid-rows-[44px_auto_1fr]' : 'grid-rows-[44px_1fr]'
        } bg-[var(--bg)] text-[var(--text)] overflow-hidden`}
      >
      <Header
        pendingUpdate={pendingUpdate}
        workingDirectory={
          settingsOpen
            ? ''
            : activeSection === 'kanban'
              ? kanbanAllProjectsMode
                ? ''
                : (activeProject || projects[0])?.path || ''
              : activeSection === 'agents'
                ? agentsSubView === 'list'
                  ? ''
                  : selectedCustomAgent?.scopeProjectId
                    ? projects.find((p) => p.id === selectedCustomAgent.scopeProjectId)?.path ||
                      userHomeDir
                    : userHomeDir
                : activeSection === 'skills'
                  ? skillsSubView === 'edit' && selectedSkill?.scopeProjectId
                    ? projects.find((p) => p.id === selectedSkill.scopeProjectId)?.path || ''
                    : ''
                  : activeSection === 'files' ||
                      activeSection === 'plugins' ||
                      activeSection === 'dashboard'
                    ? ''
                    : resolveChatWorkingDirectory(getCurrentOpenSession())
        }
        activeProject={activeProject || (activeSection === 'kanban' ? projects[0] || null : null)}
        chatContext={
          settingsOpen
            ? {
                kind: 'settings',
                sectionLabel: SETTINGS_SECTION_LABELS[settingsSection]
              }
            : chatContext
        }
        projects={projects}
        agents={agents}
        routingMode={config?.routingMode || 'AUTO'}
        selectedAgentId={resolveFallbackAgentId(config, agents)}
        selectedModels={effectiveSelectedModels}
        agentPriority={config?.agentPriority}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebarCollapse={handleToggleSidebarCollapse}
        isPanelOpen={activeWorkspaceState.panelOpen}
        showPanelToggle={
          !settingsOpen &&
          activeSection === 'projects' &&
          projectsView === 'workspace' &&
          !!activeProject
        }
        onTogglePanel={() =>
          handleUpdateWorkspace({ panelOpen: !activeWorkspaceState.panelOpen })
        }
        onToggleMode={handleToggleMode}
        onSelectAgent={handleSelectAgent}
        onSelectProject={(id) =>
          activeSection === 'kanban' ? handleSelectProjectInKanban(id) : handleSelectProject(id)
        }
        onAddProject={handleAddProject}
        onRemoveProject={handleRemoveProject}
        onOpenProjectsSection={() => {
          setSettingsOpen(false)
          setActiveSection('projects')
          setProjectsView('list')
        }}
        isSettingsOpen={settingsOpen}
        onOpenSettings={() => {
          setSettingsOpen((prev) => {
            if (!prev) {
              setSettingsSection('general')
              return true
            }
            return false
          })
        }}
      />

      {bannerUpdate && (
        <UpdateBanner
          pending={bannerUpdate}
          busy={updateActionBusy}
          onAction={() => void handleUpdateAction()}
          onDismiss={dismissUpdateNotice}
        />
      )}

      <ChatWindow
        pendingUpdate={pendingUpdate}
        onOpenAbout={openAbout}
        sessions={sessions}
        activeSessionId={activeSessionId}
        activeSection={activeSection}
        projectsView={projectsView}
        activeProjectChatId={activeProjectChatId}
        projects={projects}
        activeProjectId={config?.activeProjectId}
        agents={agents}
        customAgents={customAgents}
        modelsCache={modelsCache}
        onRefreshModels={handleRefreshModels}
        routingMode={config?.routingMode || 'AUTO'}
        selectedAgentId={resolveFallbackAgentId(config, agents)}
        selectedModels={effectiveSelectedModels}
        hiddenModels={config?.hiddenModels}
        agentPriority={config?.agentPriority}
        isRunning={activeRequestId !== null}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebarCollapse={handleToggleSidebarCollapse}
        isPanelOpen={activeWorkspaceState.panelOpen}
        panelWidth={activeWorkspaceState.panelWidth}
        activeTab={activeWorkspaceState.activeTab}
        splitRatio={activeWorkspaceState.splitRatio}
        browserUrl={activeWorkspaceState.browserUrl}
        onTogglePanel={(open) =>
          handleUpdateWorkspace({
            panelOpen: open !== undefined ? open : !activeWorkspaceState.panelOpen
          })
        }
        onUpdatePanelWidth={(width) => handleUpdateWorkspace({ panelWidth: width })}
        onUpdateActiveTab={(tabId) => handleUpdateWorkspace({ activeTab: tabId })}
        onUpdateSplitRatio={(ratio) => handleUpdateWorkspace({ splitRatio: ratio })}
        onUpdateBrowserUrl={(url) => handleUpdateWorkspace({ browserUrl: url })}
        onSelectSection={handleSelectSidebarSection}
        onSelectSession={handleSelectSession}
        onCreateSession={handleCreateSession}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
        onAddProject={handleAddProject}
        onSelectProject={handleSelectProject}
        onRenameProject={handleRenameProject}
        onRemoveProject={handleRemoveProject}
        onRelocateProject={handleRelocateProject}
        onCreateProjectChat={handleCreateProjectChat}
        onSelectProjectChat={handleSelectProjectChat}
        onDeleteProjectChat={handleDeleteProjectChat}
        onBackToProjectsList={handleBackToProjectsList}
        onToggleMode={handleToggleMode}
        onSelectAgent={handleSelectAgent}
        onSendPrompt={handleSendPrompt}
        onAbortPrompt={handleAbortPrompt}
        onToast={handleShowToast}
        config={config}
        kanbanAllProjectsMode={kanbanAllProjectsMode}
        kanbanFocusCardRequest={kanbanFocusCardRequest}
        onKanbanFocusCardHandled={() => setKanbanFocusCardRequest(null)}
        onSetKanbanAllProjectsMode={setKanbanAllProjectsMode}
        onSelectKanbanProject={handleSelectProjectInKanban}
        onOpenOrCreateCardChat={handleOpenOrCreateCardChat}
        onRunCardWithAgent={handleRunCardWithAgent}
        onStopCardAgent={handleStopCardAgent}
        onUnlinkCardChat={handleUnlinkCardChat}
        onSendCardAdjustment={handleSendCardAdjustment}
        agentsSubView={agentsSubView}
        selectedCustomAgentId={selectedCustomAgentId}
        runsByAgent={runsByAgent}
        liveRunOutputs={liveRunOutputs}
        onChangeAgentsSubView={handleChangeAgentsSubView}
        onSaveCustomAgent={handleSaveCustomAgent}
        onDeleteCustomAgent={handleDeleteCustomAgent}
        onToggleAgentRoutine={handleToggleAgentRoutine}
        onQuickChangeAgentModel={handleQuickChangeAgentModel}
        onRunCustomAgentNow={handleRunCustomAgentNow}
        onStopCustomAgentRun={handleStopCustomAgentRun}
        onOpenAgentRunAsChat={handleOpenAgentRunAsChat}
        onSendAgentChatMessage={handleSendAgentChatMessage}
        onCreateAgentChatSession={handleCreateAgentChatSession}
        onDeleteAgentChatSession={handleDeleteAgentChatSession}
        skills={skills}
        skillsSubView={skillsSubView}
        selectedSkillId={selectedSkillId}
        onChangeSkillsSubView={handleChangeSkillsSubView}
        onSaveSkill={handleSaveSkill}
        onSyncAgentSkills={handleSyncAgentSkills}
        onDeleteSkill={handleDeleteSkill}
        onToggleSkill={handleToggleSkill}
        onImportSkills={handleImportSkills}
        onTestSkillInChat={handleTestSkillInChat}
        libraryItems={libraryItems}
        libraryDiskUsage={libraryDiskUsage}
        filesFilter={filesFilter}
        selectedFileId={selectedFileId}
        onSelectFilesFilter={(filter) => {
          setSettingsOpen(false)
          setActiveSection('files')
          setFilesFilter(filter)
        }}
        onSelectFile={setSelectedFileId}
        onRefreshLibrary={refreshLibrary}
        onUpdateLibraryItem={handleUpdateLibraryItem}
        onRemoveLibraryItem={handleRemoveLibraryItem}
        onAttachInNewChat={handleAttachInNewChat}
        onGoToSession={handleGoToSession}
        onOpenAttachment={handleOpenAttachment}
        pendingInitialAttachments={pendingInitialAttachments}
        onConsumedInitialAttachments={handleConsumedInitialAttachments}
        plugins={plugins}
        onPluginsChange={setPlugins}
        settingsOpen={settingsOpen}
        settingsSection={settingsSection}
        onSelectSettingsSection={setSettingsSection}
        generalSettings={generalSettings}
        appearanceSettings={appearanceSettings}
        modelsSettings={modelsSettings}
        permissionsSettings={permissionsSettings}
        chatSettings={chatSettings}
        notificationsSettings={notificationsSettings}
        shortcutsSettings={shortcutsSettings}
        prefersDark={prefersDark}
        settingsSaveState={settingsSaveState}
        lastSettingsSavedAt={lastSettingsSavedAt}
        onUpdateGeneralSettings={handleUpdateGeneralSettings}
        onUpdateAppearanceSettings={handleUpdateAppearanceSettings}
        onUpdateModelsSettings={handleUpdateModelsSettings}
        onUpdatePermissionsSettings={handleUpdatePermissionsSettings}
        onUpdateChatSettings={handleUpdateChatSettings}
        onUpdateNotificationsSettings={handleUpdateNotificationsSettings}
        onUpdateShortcutsSettings={handleUpdateShortcutsSettings}
        onShortcutsRecordingChange={setIsRecordingShortcut}
        onTestNotification={handleTestNotification}
        onRescanAgents={handleRescanAgents}
        onPickProjectsDir={handlePickProjectsDir}
        onReconfigureClis={() => {
          setIsReconfiguring(true)
          setShowWizard(true)
        }}
        onPrivacyDataCleared={handlePrivacyDataCleared}
        appVersion={appVersion}
        homeDir={userHomeDir}
      />

      <ShortcutsSheet
        open={shortcutsSheetOpen}
        onClose={() => setShortcutsSheetOpen(false)}
        shortcutsSettings={shortcutsSettings}
        globalShortcut={generalSettings.globalShortcut}
      />

      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          variant={toast.variant}
          duration={resolveToastDurationMs(notificationsSettings.toastDuration)}
          actionLabel={toast.actionLabel}
          onAction={toast.onAction}
          onClose={() => setToast(null)}
        />
      )}
      </div>
    </ShortcutsProvider>
  )
}

export default App
