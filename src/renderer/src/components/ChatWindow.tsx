import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, FolderSearch } from 'lucide-react'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentRunRecord,
  AppearanceSettings,
  AppearanceSettingsUpdatePatch,
  ChatAttachment,
  ChatSession,
  ChatSettings,
  ChatSettingsUpdatePatch,
  CliModelsCacheMap,
  GeneralSettings,
  GeneralSettingsUpdatePatch,
  KanbanCard,
  LibraryDiskUsage,
  LibraryFileItem,
  LibraryUpdatePayload,
  ModelsSettings,
  ModelsSettingsUpdatePatch,
  NotificationsSettings,
  NotificationsSettingsUpdatePatch,
  PermissionsSettings,
  PermissionsSettingsUpdatePatch,
  PluginRecord,
  Project,
  RoutingMode,
  SettingsSectionId,
  ShortcutsSettings,
  ShortcutsSettingsUpdatePatch,
  SidebarSectionId,
  SkillImportExecutePayload,
  SkillRecord,
  SkillSavePayload,
  WinessConfig
} from '../types'
import { MessageItem } from './MessageItem'
import { Sidebar } from './Sidebar'
import { WelcomeScreen } from './WelcomeScreen'
import { ChatInput } from './ChatInput'
import { ProjectsView } from './ProjectsView'
import { KanbanView } from './kanban/KanbanView'
import { AgentsSubView, AgentsView } from './agents/AgentsView'
import { SkillsSubView, SkillsView } from './skills/SkillsView'
import { FilesView } from './files/FilesView'
import { PluginsView } from './plugins/PluginsView'
import { DashboardView } from './dashboard/DashboardView'
import { SettingsView } from './settings/SettingsView'
import { SettingsSaveState } from './settings/SettingsHeader'
import { FilesSidebarFilter } from './files/fileUtils'
import { PendingAttachment } from './shared/AttachmentComposerBar'
import { RightPanel } from './workspace/RightPanel'
import { ToastVariant } from './Toast'
import type { PendingUpdate } from './updates/updateNoticeUtils'
import { resolveFallbackAgentId } from '../../../shared/agents'
import type { PrivacyCategoryId } from '../../../shared/privacy'

interface ChatWindowProps {
  sessions: ChatSession[]
  activeSessionId: string
  activeSection: SidebarSectionId
  projectsView: 'list' | 'workspace'
  activeProjectChatId: Record<string, string>
  projects: Project[]
  activeProjectId?: string
  agents: AgentInfo[]
  customAgents: AgentProfile[]
  modelsCache: CliModelsCacheMap
  onRefreshModels: (agentId?: AgentId) => Promise<void> | void
  routingMode: RoutingMode
  selectedAgentId: AgentId
  selectedModels?: Partial<Record<AgentId, string>>
  hiddenModels?: Partial<Record<AgentId, string[]>>
  agentPriority?: readonly AgentId[]
  isRunning: boolean
  isSidebarCollapsed: boolean
  onToggleSidebarCollapse: () => void
  isPanelOpen: boolean
  panelWidth: number
  activeTab: string
  splitRatio: number
  browserUrl?: string
  onTogglePanel: (open?: boolean) => void
  onUpdatePanelWidth: (width: number) => void
  onUpdateActiveTab: (tabId: string) => void
  onUpdateSplitRatio: (ratio: number) => void
  onUpdateBrowserUrl?: (url: string) => void
  onSelectSection: (section: SidebarSectionId) => void
  onSelectSession: (id: string) => void
  onCreateSession: () => void
  onDeleteSession: (id: string) => void
  onRenameSession: (id: string, newTitle: string) => void
  onAddProject: () => void
  onSelectProject: (id: string) => void
  onRenameProject: (id: string, newName: string) => void
  onRemoveProject: (id: string) => void
  onRelocateProject: (id: string) => void
  onCreateProjectChat: (projectId: string) => void
  onSelectProjectChat: (projectId: string, chatId: string) => void
  onDeleteProjectChat: (projectId: string, chatId: string) => void
  onBackToProjectsList: () => void
  onToggleMode: (mode: RoutingMode) => void
  onSelectAgent: (agentId: AgentId, modelId?: string) => void
  onSendPrompt: (prompt: string, attachments?: PendingAttachment[]) => void
  onAbortPrompt: () => void
  onToast?: (
    message: string,
    variant?: ToastVariant,
    actionLabel?: string,
    onAction?: () => void
  ) => void
  config?: WinessConfig | null
  kanbanAllProjectsMode?: boolean
  kanbanFocusCardRequest?: { projectId: string; cardId: string; nonce: number } | null
  onKanbanFocusCardHandled?: () => void
  onSetKanbanAllProjectsMode?: (all: boolean) => void
  onSelectKanbanProject?: (projectId: string) => void
  onOpenOrCreateCardChat?: (card: KanbanCard, projectId: string) => void
  onRunCardWithAgent?: (card: KanbanCard, projectId: string) => void
  onStopCardAgent?: (card: KanbanCard, projectId: string) => void | Promise<void>
  onUnlinkCardChat?: (cardId: string, projectId: string) => void
  onSendCardAdjustment?: (card: KanbanCard, projectId: string, text: string) => void

  // Agents Section props
  agentsSubView: AgentsSubView
  selectedCustomAgentId: string | null
  runsByAgent: Record<string, AgentRunRecord[]>
  liveRunOutputs: Record<string, string>
  onChangeAgentsSubView: (view: AgentsSubView, agentId?: string | null) => void
  onSaveCustomAgent: (draft: Partial<AgentProfile> & { id?: string }) => Promise<AgentProfile>
  onDeleteCustomAgent: (agentId: string) => Promise<void>
  onToggleAgentRoutine: (agentId: string, enabled: boolean) => Promise<void>
  onQuickChangeAgentModel: (
    agentId: string,
    modelId: string,
    modelLabel?: string
  ) => Promise<AgentProfile | void>
  onRunCustomAgentNow: (
    agentId: string,
    promptOverride?: string
  ) => Promise<{ ok: boolean; run?: AgentRunRecord; error?: string }>
  onStopCustomAgentRun: (agentId: string, runId?: string) => Promise<boolean>
  onOpenAgentRunAsChat: (agentId: string, runId: string) => Promise<ChatSession>
  onSendAgentChatMessage: (
    agent: AgentProfile,
    sessionId: string,
    prompt: string,
    attachments?: PendingAttachment[]
  ) => Promise<void>
  onCreateAgentChatSession: (agent: AgentProfile) => Promise<ChatSession>
  onDeleteAgentChatSession: (sessionId: string) => Promise<void>

  // Skills Section props
  skills: SkillRecord[]
  skillsSubView: SkillsSubView
  selectedSkillId: string | null
  onChangeSkillsSubView: (view: SkillsSubView, skillId?: string | null) => void
  onSaveSkill: (payload: SkillSavePayload) => Promise<SkillRecord>
  onSyncAgentSkills?: (agentId: string, linkedSkillIds: string[]) => Promise<void>
  onDeleteSkill: (skillId: string) => Promise<void>
  onToggleSkill: (skillId: string, enabled: boolean) => Promise<SkillRecord>
  onImportSkills: (payload: SkillImportExecutePayload) => Promise<SkillRecord[]>
  onTestSkillInChat: (skill: SkillRecord) => Promise<void> | void

  // Files (Library) & Attachments props
  libraryItems: LibraryFileItem[]
  libraryDiskUsage?: LibraryDiskUsage | null
  filesFilter: FilesSidebarFilter
  selectedFileId: string | null
  onSelectFilesFilter: (filter: FilesSidebarFilter) => void
  onSelectFile: (fileId: string | null) => void
  onRefreshLibrary: () => Promise<void> | void
  onUpdateLibraryItem?: (payload: LibraryUpdatePayload) => Promise<LibraryFileItem>
  onRemoveLibraryItem?: (id: string) => Promise<void>
  onAttachInNewChat: (item: LibraryFileItem, version?: number) => void
  onGoToSession: (sessionId: string) => void
  onOpenAttachment: (attachment: ChatAttachment) => void
  pendingInitialAttachments?: PendingAttachment[]
  onConsumedInitialAttachments?: () => void
  plugins?: PluginRecord[]
  onPluginsChange?: (plugins: PluginRecord[]) => void

  // Settings props
  settingsOpen: boolean
  settingsSection: SettingsSectionId
  onSelectSettingsSection: (section: SettingsSectionId) => void
  generalSettings: GeneralSettings
  appearanceSettings: AppearanceSettings
  modelsSettings: ModelsSettings
  permissionsSettings: PermissionsSettings
  chatSettings: ChatSettings
  notificationsSettings: NotificationsSettings
  shortcutsSettings: ShortcutsSettings
  prefersDark: boolean
  settingsSaveState: SettingsSaveState
  lastSettingsSavedAt: string | null
  onUpdateGeneralSettings: (patch: GeneralSettingsUpdatePatch) => void | Promise<void>
  onUpdateAppearanceSettings: (patch: AppearanceSettingsUpdatePatch) => void | Promise<void>
  onUpdateModelsSettings: (patch: ModelsSettingsUpdatePatch) => void | Promise<void>
  onUpdatePermissionsSettings: (patch: PermissionsSettingsUpdatePatch) => void | Promise<void>
  onUpdateChatSettings: (patch: ChatSettingsUpdatePatch) => void | Promise<void>
  onUpdateNotificationsSettings: (
    patch: NotificationsSettingsUpdatePatch
  ) => void | Promise<void>
  onUpdateShortcutsSettings: (patch: ShortcutsSettingsUpdatePatch) => void | Promise<void>
  onShortcutsRecordingChange?: (recording: boolean) => void
  onTestNotification: () => void | Promise<void>
  onRescanAgents: () => Promise<void>
  onPickProjectsDir: () => void | Promise<void>
  onReconfigureClis: () => void
  onPrivacyDataCleared: (categories: PrivacyCategoryId[]) => void | Promise<void>
  appVersion: string
  homeDir: string
  pendingUpdate: PendingUpdate | null
  onOpenAbout: () => void
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  pendingUpdate,
  onOpenAbout,
  sessions,
  activeSessionId,
  activeSection,
  projectsView,
  activeProjectChatId,
  projects,
  activeProjectId,
  agents,
  customAgents,
  modelsCache,
  onRefreshModels,
  routingMode,
  selectedAgentId,
  selectedModels,
  hiddenModels,
  agentPriority,
  isRunning,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
  isPanelOpen,
  panelWidth,
  activeTab,
  splitRatio,
  browserUrl,
  onTogglePanel,
  onUpdatePanelWidth,
  onUpdateActiveTab,
  onUpdateSplitRatio,
  onUpdateBrowserUrl,
  onSelectSection,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onRenameSession,
  onAddProject,
  onSelectProject,
  onRenameProject,
  onRemoveProject,
  onRelocateProject,
  onCreateProjectChat,
  onSelectProjectChat,
  onDeleteProjectChat,
  onToggleMode,
  onSelectAgent,
  onSendPrompt,
  onAbortPrompt,
  onToast,
  config = null,
  kanbanAllProjectsMode = false,
  kanbanFocusCardRequest,
  onKanbanFocusCardHandled,
  onSetKanbanAllProjectsMode,
  onSelectKanbanProject,
  onOpenOrCreateCardChat,
  onRunCardWithAgent,
  onStopCardAgent,
  onUnlinkCardChat,
  onSendCardAdjustment,
  agentsSubView,
  selectedCustomAgentId,
  runsByAgent,
  liveRunOutputs,
  onChangeAgentsSubView,
  onSaveCustomAgent,
  onDeleteCustomAgent,
  onToggleAgentRoutine,
  onQuickChangeAgentModel,
  onRunCustomAgentNow,
  onStopCustomAgentRun,
  onOpenAgentRunAsChat,
  onSendAgentChatMessage,
  onCreateAgentChatSession,
  onDeleteAgentChatSession,
  skills,
  skillsSubView,
  selectedSkillId,
  onChangeSkillsSubView,
  onSaveSkill,
  onSyncAgentSkills,
  onDeleteSkill,
  onToggleSkill,
  onImportSkills,
  onTestSkillInChat,
  libraryItems,
  libraryDiskUsage,
  filesFilter,
  selectedFileId,
  onSelectFilesFilter,
  onSelectFile,
  onRefreshLibrary,
  onUpdateLibraryItem,
  onRemoveLibraryItem,
  onAttachInNewChat,
  onGoToSession,
  onOpenAttachment,
  pendingInitialAttachments,
  onConsumedInitialAttachments,
  plugins = [],
  onPluginsChange,
  settingsOpen,
  settingsSection,
  onSelectSettingsSection,
  generalSettings,
  appearanceSettings,
  modelsSettings,
  permissionsSettings,
  chatSettings,
  notificationsSettings,
  shortcutsSettings,
  prefersDark,
  settingsSaveState,
  lastSettingsSavedAt,
  onUpdateGeneralSettings,
  onUpdateAppearanceSettings,
  onUpdateModelsSettings,
  onUpdatePermissionsSettings,
  onUpdateChatSettings,
  onUpdateNotificationsSettings,
  onUpdateShortcutsSettings,
  onShortcutsRecordingChange,
  onTestNotification,
  onRescanAgents,
  onPickProjectsDir,
  onReconfigureClis,
  onPrivacyDataCleared,
  appVersion,
  homeDir
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const activeProject = projects.find((p) => p.id === activeProjectId) || null

  // Determine current active chat based on section and projectsView
  let currentSession: ChatSession | undefined

  if (activeSection === 'projects' && projectsView === 'workspace' && activeProject) {
    const currentChatId = activeProjectChatId[activeProject.id]
    currentSession =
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
  } else {
    // Free chat: sessions without projectId and without agentProfileId
    currentSession =
      sessions.find((s) => s.id === activeSessionId && !s.projectId && !s.agentProfileId) ||
      sessions.find((s) => !s.projectId && !s.agentProfileId) ||
      sessions[0]
  }

  const isEmpty = !currentSession || currentSession.messages.length === 0
  const isWorkspace =
    activeSection === 'projects' && projectsView === 'workspace' && !!activeProject

  const isProjectMissing = Boolean(isWorkspace && activeProject && activeProject.missing)

  const [isFadingOut, setIsFadingOut] = useState(false)
  const prevMissingRef = useRef(isProjectMissing)

  useEffect(() => {
    if (prevMissingRef.current && !isProjectMissing) {
      setIsFadingOut(true)
      const timer = window.setTimeout(() => {
        setIsFadingOut(false)
      }, 150)
      return () => window.clearTimeout(timer)
    }
    prevMissingRef.current = isProjectMissing
  }, [isProjectMissing])

  const showMissingBanner = isProjectMissing || isFadingOut

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: document.documentElement.dataset.reduceMotion === 'true' ? 'auto' : 'smooth'
    })
  }, [currentSession?.messages])

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-[var(--bg)]">
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        activeSection={activeSection}
        projects={projects}
        activeProjectId={
          activeSection === 'kanban' && kanbanAllProjectsMode ? undefined : activeProjectId
        }
        activeProjectChatId={activeProjectChatId}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={onToggleSidebarCollapse}
        onSelectSection={onSelectSection}
        onSelectSession={onSelectSession}
        onCreateSession={onCreateSession}
        onDeleteSession={onDeleteSession}
        onRenameSession={onRenameSession}
        onAddProject={onAddProject}
        onSelectProject={onSelectProject}
        onRemoveProject={onRemoveProject}
        onCreateProjectChat={onCreateProjectChat}
        onSelectProjectChat={onSelectProjectChat}
        onDeleteProjectChat={onDeleteProjectChat}
        libraryItems={libraryItems}
        filesFilter={filesFilter}
        onSelectFilesFilter={onSelectFilesFilter}
        expiredPluginsCount={plugins.filter((p) => p.status === 'expired').length}
        appVersion={appVersion}
        pendingUpdate={pendingUpdate}
        onOpenAbout={onOpenAbout}
        userDisplayName={config?.userDisplayName}
        shortcutsSettings={shortcutsSettings}
      />

      {/* Main Content Area */}
      {settingsOpen ? (
        <SettingsView
          activeSection={settingsSection}
          onSelectSection={onSelectSettingsSection}
          generalSettings={generalSettings}
          appearanceSettings={appearanceSettings}
          modelsSettings={modelsSettings}
          permissionsSettings={permissionsSettings}
          chatSettings={chatSettings}
          notificationsSettings={notificationsSettings}
          shortcutsSettings={shortcutsSettings}
          agents={agents}
          modelsCache={modelsCache}
          prefersDark={prefersDark}
          homeDir={homeDir}
          appVersion={appVersion}
          pendingUpdate={pendingUpdate}
          saveState={settingsSaveState}
          lastSavedAt={lastSettingsSavedAt}
          onUpdateGeneralSettings={onUpdateGeneralSettings}
          onUpdateAppearanceSettings={onUpdateAppearanceSettings}
          onUpdateModelsSettings={onUpdateModelsSettings}
          onUpdatePermissionsSettings={onUpdatePermissionsSettings}
          onUpdateChatSettings={onUpdateChatSettings}
          onUpdateNotificationsSettings={onUpdateNotificationsSettings}
          onUpdateShortcutsSettings={onUpdateShortcutsSettings}
          onShortcutsRecordingChange={onShortcutsRecordingChange}
          onTestNotification={onTestNotification}
          onRescanAgents={onRescanAgents}
          onRefreshModels={onRefreshModels}
          onPickProjectsDir={onPickProjectsDir}
          onReconfigureClis={onReconfigureClis}
          onPrivacyDataCleared={onPrivacyDataCleared}
        />
      ) : activeSection === 'sessions' ? (
        /* Free chat session — WITHOUT RightPanel */
        <main className="flex-1 flex flex-col min-h-0 min-w-0 bg-[var(--bg)] overflow-hidden">
          <div className="flex-1 overflow-y-auto px-[40px] pt-[36px] pb-[10px]">
            {isEmpty ? (
              <div className="max-w-[700px] w-full mx-auto">
                <WelcomeScreen />
              </div>
            ) : (
              <div className="max-w-[700px] w-full mx-auto flex flex-col gap-[26px]">
                <div className="text-center text-[11.5px] text-[var(--faint)] select-none">
                  Hoje
                </div>
                {currentSession?.messages.map((msg) => (
                  <MessageItem
                    key={msg.id}
                    message={msg}
                    onOpenAttachment={onOpenAttachment}
                    showMessageTimestamps={chatSettings.showMessageTimestamps}
                    wrapCodeBlocks={chatSettings.wrapCodeBlocks}
                    showProviderInResponses={chatSettings.showProviderInResponses}
                  />
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          <ChatInput
            agents={agents}
            routingMode={routingMode}
            selectedAgentId={selectedAgentId}
            selectedModels={selectedModels}
            hiddenModels={hiddenModels}
            modelsCache={modelsCache}
            onRefreshModels={onRefreshModels}
            agentPriority={agentPriority}
            sendKey={chatSettings.sendKey}
            isRunning={isRunning}
            initialAttachments={pendingInitialAttachments}
            onConsumedInitialAttachments={onConsumedInitialAttachments}
            onErrorToast={(msg) => onToast?.(msg, 'error')}
            onToggleMode={onToggleMode}
            onSelectAgent={onSelectAgent}
            onSendPrompt={onSendPrompt}
            onAbortPrompt={onAbortPrompt}
          />
        </main>
      ) : activeSection === 'projects' ? (
        projectsView === 'workspace' && activeProject ? (
          /* Project Workspace — Chat focado + RightPanel */
          <div className="flex-1 flex overflow-hidden relative min-w-0 min-h-0">
            <main className="flex-1 flex flex-col min-h-0 min-w-0 bg-[var(--bg)] overflow-hidden">
              <div className="flex-1 overflow-y-auto px-[40px] pt-[36px] pb-[10px]">
                {isEmpty ? (
                  <div className="max-w-[700px] w-full mx-auto">
                    <WelcomeScreen project={activeProject} />
                  </div>
                ) : (
                  <div className="max-w-[700px] w-full mx-auto flex flex-col gap-[26px]">
                    <div className="text-center text-[11.5px] text-[var(--faint)] select-none">
                      Hoje
                    </div>
                    {currentSession?.messages.map((msg) => (
                      <MessageItem
                        key={msg.id}
                        message={msg}
                        onOpenAttachment={onOpenAttachment}
                        showMessageTimestamps={chatSettings.showMessageTimestamps}
                        wrapCodeBlocks={chatSettings.wrapCodeBlocks}
                        showProviderInResponses={chatSettings.showProviderInResponses}
                      />
                    ))}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              <ChatInput
                agents={agents}
                routingMode={routingMode}
                selectedAgentId={selectedAgentId}
                selectedModels={selectedModels}
                hiddenModels={hiddenModels}
                modelsCache={modelsCache}
                onRefreshModels={onRefreshModels}
                agentPriority={agentPriority}
                sendKey={chatSettings.sendKey}
                projectName={activeProject.name}
                isRunning={isRunning}
                disabled={isProjectMissing}
                disabledPlaceholder="Localize a pasta para continuar"
                disabledTooltip="A pasta deste projeto não foi encontrada. Localize a pasta para continuar."
                initialAttachments={pendingInitialAttachments}
                onConsumedInitialAttachments={onConsumedInitialAttachments}
                onErrorToast={(msg) => onToast?.(msg, 'error')}
                warningBanner={
                  showMissingBanner && activeProject ? (
                    <div
                      role="alert"
                      className={`w-full bg-[var(--amber-soft)] border border-[var(--amber-line)] rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-opacity duration-150 ease-out ${
                        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-medium text-[var(--amber-text)]">
                            A pasta deste projeto não foi encontrada
                          </span>
                          <span
                            className="font-mono text-[11.5px] text-[var(--muted)] truncate"
                            title={activeProject.path}
                          >
                            {activeProject.path}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRemoveProject(activeProject.id)}
                          className="text-xs text-[var(--red-text)] hover:underline transition-colors px-1 py-1"
                        >
                          Remover da lista
                        </button>

                        <button
                          type="button"
                          onClick={() => onRelocateProject(activeProject.id)}
                          aria-label="Localizar pasta"
                          className="px-3 py-1.5 rounded-[8px] text-xs font-medium bg-[var(--amber-soft)] hover:bg-[var(--amber-soft-hover)] text-[var(--amber-text)] border border-[var(--amber-line)] transition-colors flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--amber)]"
                        >
                          <FolderSearch className="w-3.5 h-3.5" />
                          <span>Localizar pasta</span>
                        </button>
                      </div>
                    </div>
                  ) : null
                }
                onToggleMode={onToggleMode}
                onSelectAgent={onSelectAgent}
                onSendPrompt={onSendPrompt}
                onAbortPrompt={onAbortPrompt}
              />
            </main>

            {/* Right Panel for Project Workspace */}
            <RightPanel
              isOpen={isPanelOpen}
              panelWidth={panelWidth}
              activeTab={activeTab}
              splitRatio={splitRatio}
              activeProjectId={activeProject.id}
              activeProjectName={activeProject.name}
              activeProjectPath={activeProject.path}
              isProjectMissing={Boolean(activeProject.missing)}
              browserUrl={browserUrl}
              onClose={() => onTogglePanel(false)}
              onUpdateWidth={onUpdatePanelWidth}
              onUpdateActiveTab={onUpdateActiveTab}
              onUpdateSplitRatio={onUpdateSplitRatio}
              onUpdateBrowserUrl={onUpdateBrowserUrl}
            />
          </div>
        ) : (
          /* Projects Grid View */
          <main className="flex-1 flex flex-col bg-[var(--bg)] overflow-hidden min-h-0">
            <ProjectsView
              projects={projects}
              activeProjectId={activeProjectId}
              sessions={sessions}
              onAddProject={onAddProject}
              onOpenProject={(id) => onSelectProject(id)}
              onRenameProject={onRenameProject}
              onRemoveProject={onRemoveProject}
              onRelocateProject={onRelocateProject}
            />
          </main>
        )
      ) : activeSection === 'kanban' ? (
        <KanbanView
          projects={projects}
          activeProjectId={activeProjectId}
          allProjectsMode={kanbanAllProjectsMode}
          focusCardRequest={kanbanFocusCardRequest}
          onFocusCardHandled={onKanbanFocusCardHandled}
          onSetAllProjectsMode={(all) => onSetKanbanAllProjectsMode?.(all)}
          onSelectProject={(id) =>
            onSelectKanbanProject ? onSelectKanbanProject(id) : onSelectProject(id)
          }
          onAddProject={onAddProject}
          config={config}
          agents={agents}
          customAgents={customAgents}
          modelsCache={modelsCache}
          onRefreshModels={onRefreshModels}
          sessions={sessions}
          onSelectProjectChat={onSelectProjectChat}
          onOpenOrCreateCardChat={onOpenOrCreateCardChat}
          onSelectAgent={onSelectAgent}
          onRunCardWithAgent={onRunCardWithAgent}
          onStopCardAgent={onStopCardAgent}
          onUnlinkCardChat={onUnlinkCardChat}
          onSendCardAdjustment={onSendCardAdjustment}
          onToast={(msg, variant, actionLabel, onAction) =>
            onToast?.(msg, variant, actionLabel, onAction)
          }
        />
      ) : activeSection === 'agents' ? (
        <AgentsView
          customAgents={customAgents}
          cliAgents={agents}
          defaultCliId={selectedAgentId || resolveFallbackAgentId(null)}
          projects={projects}
          activeProject={activeProject}
          skills={skills}
          globalPermissions={permissionsSettings}
          onSyncAgentSkills={onSyncAgentSkills}
          modelsCache={modelsCache}
          sessions={sessions}
          selectedAgentId={selectedCustomAgentId}
          subView={agentsSubView}
          runsByAgent={runsByAgent}
          liveOutputs={liveRunOutputs}
          onChangeSubView={onChangeAgentsSubView}
          onRefreshModels={onRefreshModels}
          onSaveAgent={onSaveCustomAgent}
          onDeleteAgent={onDeleteCustomAgent}
          onToggleRoutine={onToggleAgentRoutine}
          onQuickChangeModel={onQuickChangeAgentModel}
          onRunAgentNow={onRunCustomAgentNow}
          onStopAgentRun={onStopCustomAgentRun}
          onOpenRunAsChat={onOpenAgentRunAsChat}
          onSendAgentChatMessage={onSendAgentChatMessage}
          onCreateAgentChatSession={onCreateAgentChatSession}
          onDeleteAgentChatSession={onDeleteAgentChatSession}
          onAbortPrompt={onAbortPrompt}
          chatSettings={chatSettings}
          isChatStreaming={isRunning}
          onOpenAttachment={onOpenAttachment}
          onToast={onToast}
        />
      ) : activeSection === 'skills' ? (
        <SkillsView
          skills={skills}
          projects={projects}
          activeProject={activeProject}
          customAgents={customAgents}
          subView={skillsSubView}
          selectedSkillId={selectedSkillId}
          onChangeSubView={onChangeSkillsSubView}
          onSaveSkill={onSaveSkill}
          onDeleteSkill={onDeleteSkill}
          onToggleSkill={onToggleSkill}
          onImportSkills={onImportSkills}
          onTestSkillInChat={onTestSkillInChat}
          onToast={onToast}
        />
      ) : activeSection === 'files' ? (
        <FilesView
          items={libraryItems}
          diskUsage={libraryDiskUsage}
          sessions={sessions}
          projects={projects}
          sidebarFilter={filesFilter}
          selectedFileId={selectedFileId}
          onSelectFile={onSelectFile}
          onChangeSidebarFilter={onSelectFilesFilter}
          onRefresh={onRefreshLibrary}
          onUpdateItem={onUpdateLibraryItem}
          onRemoveItem={onRemoveLibraryItem}
          onAttachInNewChat={onAttachInNewChat}
          onGoToSession={onGoToSession}
          onToast={(msg, variant) => onToast?.(msg, variant)}
        />
      ) : activeSection === 'plugins' ? (
        <PluginsView
          plugins={plugins}
          onPluginsChange={onPluginsChange}
          customAgents={customAgents}
          projects={projects}
          onToast={onToast}
        />
      ) : activeSection === 'dashboard' ? (
        <DashboardView onToast={onToast} />
      ) : (() => {
        const _exhaustive: never = activeSection
        return _exhaustive
      })()}
    </div>
  )
}
