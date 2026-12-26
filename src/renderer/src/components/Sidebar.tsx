import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  Folder,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Plus,
  Trash2
} from 'lucide-react'
import { ChatSession, LibraryFileItem, Project, ShortcutsSettings, SidebarSectionId } from '../types'
import { ProjectQuickSwitcher } from './ProjectQuickSwitcher'
import { ChatListItem } from './ChatListItem'
import { WinessLogo } from './WinessLogo'
import { UserAvatar } from './UserAvatar'
import { resolveUserDisplay } from '../../../shared/userProfile'
import { sortProjects } from '../utils/projects'
import {
  FilesSidebarFilter,
  getLibrarySidebarCounts,
  isSameFilesSidebarFilter
} from './files/fileUtils'
import {
  formatAcceleratorText,
  formatAcceleratorTokens,
  resolveEffectiveAccelerator
} from './shortcuts/shortcutsUtils'
import { getUpdateBadge, PendingUpdate } from './updates/updateNoticeUtils'

const SIDEBAR_COLLAPSED_KEY = 'winess:sidebar-collapsed'
const SIDEBAR_OPEN_SECTION_KEY = 'winess:sidebar-open-section'

type AccordionSectionId = 'sessions' | 'projects'

interface ToolItemConfig {
  id: Exclude<SidebarSectionId, 'sessions' | 'projects'>
  label: string
  svg: React.ReactNode
}

const TOOL_ITEMS: ToolItemConfig[] = [
  {
    id: 'files',
    label: 'Arquivos',
    svg: (
      <>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
      </>
    )
  },
  {
    id: 'kanban',
    label: 'Kanban',
    svg: <path d="M6 5v14M12 5v8M18 5v11" />
  },
  {
    id: 'agents',
    label: 'Agentes',
    svg: (
      <>
        <rect x="5" y="8" width="14" height="11" rx="3" />
        <path d="M12 4v4" />
            <path strokeWidth="2.4" d="M9.5 13h.01M14.5 13h.01" />
      </>
    )
  },
  {
    id: 'skills',
    label: 'Skills',
    svg: <path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
  },
  {
    id: 'plugins',
    label: 'Plugins',
    svg: <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />
  },
  {
    id: 'dashboard',
    label: 'Painel',
    svg: <path d="M4 20h16M7 16v-4M12 16V8M17 16v-7" />
  }
]

interface SidebarProps {
  sessions: ChatSession[]
  activeSessionId?: string
  activeSection: SidebarSectionId
  projects: Project[]
  activeProjectId?: string
  activeProjectChatId?: Record<string, string>
  isCollapsed?: boolean
  onToggleCollapse?: () => void
  onSelectSection: (section: SidebarSectionId) => void
  onSelectSession: (id: string) => void
  onCreateSession: () => void
  onDeleteSession: (id: string) => void
  onRenameSession: (id: string, newTitle: string) => void
  onAddProject: () => Promise<void> | void
  onSelectProject: (id: string) => void
  onRemoveProject: (id: string) => void
  onCreateProjectChat: (projectId: string) => void
  onSelectProjectChat: (projectId: string, chatId: string) => void
  onDeleteProjectChat: (projectId: string, chatId: string) => void
  libraryItems?: LibraryFileItem[]
  filesFilter?: FilesSidebarFilter
  onSelectFilesFilter?: (filter: FilesSidebarFilter) => void
  expiredPluginsCount?: number
  appVersion?: string
  pendingUpdate?: PendingUpdate | null
  onOpenAbout?: () => void
  userDisplayName?: string
  shortcutsSettings?: ShortcutsSettings
}

function migrateSavedOpenSection(saved: string | null): AccordionSectionId | null {
  if (saved === null) return 'sessions'
  if (saved === 'none' || saved === '') return null
  if (saved === 'projects' || saved === 'projetos') return 'projects'
  if (saved === 'sessions' || saved === 'chats') return 'sessions'
  // Migrate legacy tool accordion values to 'sessions'
  return 'sessions'
}

const getInitialOpenSection = (): AccordionSectionId | null => {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_OPEN_SECTION_KEY)
    const migrated = migrateSavedOpenSection(saved)
    if (saved !== null && saved !== 'none' && saved !== 'sessions' && saved !== 'projects') {
      window.localStorage.setItem(SIDEBAR_OPEN_SECTION_KEY, migrated || 'none')
    }
    return migrated
  } catch {
    return 'sessions'
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  sessions,
  activeSessionId,
  activeSection,
  projects,
  activeProjectId,
  activeProjectChatId = {},
  isCollapsed: controlledIsCollapsed,
  onSelectSection,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onRenameSession,
  onAddProject,
  onSelectProject,
  onRemoveProject,
  onCreateProjectChat,
  onSelectProjectChat,
  onDeleteProjectChat,
  libraryItems = [],
  filesFilter = { kind: 'all' },
  onSelectFilesFilter,
  expiredPluginsCount = 0,
  appVersion = '',
  pendingUpdate,
  onOpenAbout,
  userDisplayName,
  shortcutsSettings
}) => {
  const { label: userLabel, initial: userInitial } = resolveUserDisplay(userDisplayName)
  const updateBadge = pendingUpdate ? getUpdateBadge(pendingUpdate) : null

  const [internalIsCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'
    } catch {
      return false
    }
  })

  const isCollapsed =
    controlledIsCollapsed !== undefined ? controlledIsCollapsed : internalIsCollapsed

  const [openSection, setOpenSection] = useState<AccordionSectionId | null>(getInitialOpenSection)
  const prevActiveSectionRef = useRef<SidebarSectionId>(activeSection)

  // When activeSection changes externally to 'sessions' or 'projects', open that accordion section
  useEffect(() => {
    if (prevActiveSectionRef.current !== activeSection) {
      prevActiveSectionRef.current = activeSection
      if (activeSection === 'sessions' || activeSection === 'projects') {
        setOpenSection(activeSection)
        try {
          window.localStorage.setItem(SIDEBAR_OPEN_SECTION_KEY, activeSection)
        } catch {
          // ignore
        }
      }
    }
  }, [activeSection])

  const [isCollapsedQuickSwitcherOpen, setIsCollapsedQuickSwitcherOpen] = useState(false)
  const [isAddingProject, setIsAddingProject] = useState(false)
  const sidebarProjectsRef = useRef<(HTMLDivElement | HTMLButtonElement | null)[]>([])

  // Item 6.2: When a free chat, Files, Plugins, or Dashboard is open, no project appears as active
  const effectiveActiveProjectId =
    activeSection === 'sessions' ||
    activeSection === 'files' ||
    activeSection === 'plugins' ||
    activeSection === 'dashboard'
      ? undefined
      : activeProjectId

  const libraryCounts = useMemo(() => getLibrarySidebarCounts(libraryItems), [libraryItems])

  const newChatShortcut = useMemo(() => {
    const effective = resolveEffectiveAccelerator('general.newChat', shortcutsSettings)
    if (!effective) return null
    const titleText = formatAcceleratorText(effective)
    if (!titleText) return null
    const labelText = formatAcceleratorTokens(effective)
      .map((t) => (t.kind === 'plus' ? ' ' : t.label))
      .join('')
    return { titleText, labelText }
  }, [shortcutsSettings])

  const activeProject = projects.find((p) => p.id === effectiveActiveProjectId)
  const sortedProjects = sortProjects(projects, effectiveActiveProjectId)

  // Free sessions (sessions without projectId and not belonging to an AgentProfile)
  const freeSessions = sessions.filter((s) => !s.projectId && !s.agentProfileId)

  const handleAccordionClick = (sectionId: AccordionSectionId): void => {
    if (openSection === sectionId) {
      setOpenSection(null)
      try {
        window.localStorage.setItem(SIDEBAR_OPEN_SECTION_KEY, 'none')
      } catch {
        // ignore
      }
    } else {
      setOpenSection(sectionId)
      try {
        window.localStorage.setItem(SIDEBAR_OPEN_SECTION_KEY, sectionId)
      } catch {
        // ignore
      }
      if (sectionId !== 'projects') {
        onSelectSection(sectionId)
      }
    }
  }

  const handleOpenAllProjects = (e: React.MouseEvent): void => {
    e.stopPropagation()
    prevActiveSectionRef.current = 'projects'
    onSelectSection('projects')
  }

  const handleNewChatClick = (): void => {
    setOpenSection('sessions')
    try {
      window.localStorage.setItem(SIDEBAR_OPEN_SECTION_KEY, 'sessions')
    } catch {
      // ignore
    }
    onCreateSession()
  }

  const handleAddProject = async (e?: React.MouseEvent): Promise<void> => {
    if (e) e.stopPropagation()
    if (isAddingProject) return
    setIsAddingProject(true)
    try {
      await onAddProject()
    } finally {
      setIsAddingProject(false)
    }
  }

  if (isCollapsed) {
    return (
      <aside className="w-14 bg-[var(--side)] border-r border-[var(--line)] flex flex-col items-center py-3 px-1.5 select-none shrink-0 relative z-40">
        <div
          aria-hidden="true"
          className="w-9 h-9 grid place-items-center mb-1.5 shrink-0"
        >
          <WinessLogo size={18} className="w-[18px] h-[18px] shrink-0" />
        </div>
        <nav
          aria-label="Sidebar navigation"
          className="flex-1 flex flex-col items-center gap-1.5 w-full"
        >
          {/* Novo chat */}
          <button
            type="button"
            onClick={handleNewChatClick}
            title={newChatShortcut ? `Novo chat (${newChatShortcut.titleText})` : 'Novo chat'}
            aria-label="Novo chat"
            className="w-9 h-9 rounded-[7px] grid place-items-center text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <svg
              className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15.5 4.5l4 4L8 20H4v-4z" />
            </svg>
          </button>

          {/* Chats */}
          <button
            type="button"
            onClick={() => onSelectSection('sessions')}
            title="Chats"
            aria-label="Chats"
            className={`w-9 h-9 rounded-[7px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              activeSection === 'sessions'
                ? 'bg-[var(--sel)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
            }`}
          >
            <MessageSquare className="w-[15px] h-[15px]" />
          </button>

          {/* Projetos */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsCollapsedQuickSwitcherOpen((prev) => !prev)}
              title={
                activeProject
                  ? `Projetos — ${activeProject.name}${activeProject.missing ? ' (Pasta não encontrada)' : ''}`
                  : 'Projetos'
              }
              aria-label={activeProject ? `Projetos: ${activeProject.name}` : 'Projetos'}
              aria-haspopup="menu"
              aria-expanded={isCollapsedQuickSwitcherOpen}
              className={`relative w-9 h-9 rounded-[7px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                activeSection === 'projects'
                  ? 'bg-[var(--sel)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
              }`}
            >
              <Folder className="w-[15px] h-[15px]" />
              {activeProject && (
                <span
                  className={`absolute top-1.5 right-1.5 w-[6px] h-[6px] rounded-full ${
                    activeProject.missing ? 'bg-amber-400' : 'bg-[var(--accent)]'
                  }`}
                  title={`Ativo: ${activeProject.name}`}
                />
              )}
            </button>

            <ProjectQuickSwitcher
              isOpen={isCollapsedQuickSwitcherOpen}
              onClose={() => setIsCollapsedQuickSwitcherOpen(false)}
              projects={projects}
              activeProjectId={effectiveActiveProjectId}
              onSelectProject={(id) => {
                onSelectProject(id)
                setIsCollapsedQuickSwitcherOpen(false)
              }}
              onAddProject={handleAddProject}
              onRemoveProject={onRemoveProject}
              onOpenProjectsSection={() => {
                onSelectSection('projects')
                setIsCollapsedQuickSwitcherOpen(false)
              }}
              positionClasses="left-full top-0 ml-2"
            />
          </div>

          <div className="w-6 h-[1px] bg-[var(--line)] my-1.5" />

          {/* Ferramentas */}
          {TOOL_ITEMS.map((tool) => {
            const isActive = activeSection === tool.id
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectSection(tool.id)}
                title={tool.label}
                aria-label={tool.label}
                className={`relative w-9 h-9 rounded-[7px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                  isActive
                    ? 'bg-[var(--sel)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                }`}
              >
                <svg
                  className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {tool.svg}
                </svg>
                {tool.id === 'plugins' && expiredPluginsCount > 0 && (
                  <span
                    className="absolute top-1.5 right-1.5 w-[6px] h-[6px] rounded-full bg-[var(--red)]"
                    title={`${expiredPluginsCount} plugin(s) expirado(s)`}
                  />
                )}
              </button>
            )
          })}
        </nav>

        {/* Footer avatar */}
        <div className="mt-auto pt-3 border-t border-[var(--line)] w-full flex justify-center">
          <UserAvatar
            initial={userInitial}
            title={appVersion ? `${userLabel} · v${appVersion}` : userLabel}
          />
        </div>
      </aside>
    )
  }

  const isChatsOpen = openSection === 'sessions'
  const isProjectsOpen = openSection === 'projects'

  return (
    <aside className="w-[248px] bg-[var(--side)] border-r border-[var(--line)] flex flex-col px-[10px] py-[12px] min-h-0 select-none shrink-0 relative z-40">
      <nav
        aria-label="Sidebar navigation"
        className="flex-1 flex flex-col min-h-0 overflow-y-auto overflow-x-hidden"
      >
        {/* Top: Novo chat */}
        <button
          type="button"
          onClick={handleNewChatClick}
          className="w-full flex items-center gap-[9px] px-[10px] py-[7px] rounded-[8px] text-[var(--text)] font-medium mb-[14px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] shrink-0"
        >
          <svg
            className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15.5 4.5l4 4L8 20H4v-4z" />
          </svg>
          <span>Novo chat</span>
          {newChatShortcut && (
            <span className="ml-auto font-mono text-[11px] text-[var(--faint)] font-normal">
              {newChatShortcut.labelText}
            </span>
          )}
        </button>

        {/* Group 1: Chats (Accordion) */}
        <div className="flex flex-col">
          <button
            type="button"
            onClick={() => handleAccordionClick('sessions')}
            aria-expanded={isChatsOpen}
            className="group w-full text-[11.5px] text-[var(--faint)] hover:text-[var(--muted)] px-[10px] mt-[2px] mb-[4px] flex items-center justify-between font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded"
          >
            <span>Chats</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--faint)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0 accordion-chevron ${
                isChatsOpen ? 'accordion-open' : 'accordion-closed'
              }`}
            />
          </button>

          <div
            className={`accordion-wrapper ${
              isChatsOpen ? 'accordion-open' : 'accordion-closed'
            }`}
          >
            <div
              className="overflow-hidden min-h-0"
              {...(!isChatsOpen ? { inert: '' } : {})}
            >
              <div className="flex flex-col gap-[var(--row-gap)]">
                {freeSessions.length === 0 ? (
                  <div className="px-[10px] py-1.5 text-xs text-[var(--faint)]">
                    Nenhum chat livre
                  </div>
                ) : (
                  freeSessions.map((session) => {
                    const isSessionActive =
                      activeSection === 'sessions' && session.id === activeSessionId

                    return (
                      <ChatListItem
                        key={session.id}
                        session={session}
                        isActive={isSessionActive}
                        onSelect={() => onSelectSession(session.id)}
                        onRename={onRenameSession}
                        onDelete={onDeleteSession}
                      />
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Group 2: Projetos (Accordion) */}
        <div className="flex flex-col">
          <div className="group flex items-center justify-between px-[10px] mt-[14px] mb-[4px]">
            <button
              type="button"
              onClick={() => handleAccordionClick('projects')}
              aria-expanded={isProjectsOpen}
              className="flex-1 flex items-center gap-1.5 text-[11.5px] text-[var(--faint)] hover:text-[var(--muted)] font-medium text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded"
            >
              <span>Projetos</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--faint)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0 accordion-chevron ${
                  isProjectsOpen ? 'accordion-open' : 'accordion-closed'
                }`}
              />
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleOpenAllProjects}
                title="Todos os projetos"
                aria-label="Todos os projetos"
                className={`p-0.5 rounded hover:bg-[var(--hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                  activeSection === 'projects' && !effectiveActiveProjectId
                    ? 'text-[var(--text)] bg-[var(--hover)]'
                    : 'text-[var(--faint)] hover:text-[var(--text)] opacity-90'
                }`}
              >
                <LayoutGrid className="w-[13.5px] h-[13.5px]" />
              </button>

              <button
                ref={(el) => {
                  sidebarProjectsRef.current[0] = el
                }}
                type="button"
                onClick={handleAddProject}
                disabled={isAddingProject}
                aria-label="Adicionar projeto"
                title="Adicionar projeto"
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    sidebarProjectsRef.current[1]?.focus()
                  }
                }}
                className="text-[var(--faint)] hover:text-[var(--text)] opacity-90 p-0.5 rounded hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] disabled:opacity-50"
              >
                {isAddingProject ? (
                  <Loader2 className="w-[13px] h-[13px] animate-spin text-[var(--accent)]" />
                ) : (
                  <svg
                    className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
                    viewBox="0 0 24 24"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <div
            className={`accordion-wrapper ${
              isProjectsOpen ? 'accordion-open' : 'accordion-closed'
            }`}
          >
            <div
              className="overflow-hidden min-h-0"
              {...(!isProjectsOpen ? { inert: '' } : {})}
            >
              <div
                role="list"
                aria-label="Projetos"
                className="flex flex-col gap-[var(--row-gap)]"
              >
                {sortedProjects.length === 0 ? (
                  <div className="px-[10px] py-1.5 text-xs text-[var(--faint)]">
                    Nenhum projeto ainda
                  </div>
                ) : (
                  sortedProjects.map((proj, idx) => {
                    const isProjectActive = Boolean(
                      effectiveActiveProjectId && proj.id === effectiveActiveProjectId
                    )
                    const projectChats = sessions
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
                    const currentChatId =
                      activeProjectChatId[proj.id] || projectChats[0]?.id

                    return (
                      <div key={proj.id} className="flex flex-col">
                        <div
                          ref={(el) => {
                            sidebarProjectsRef.current[idx + 1] = el
                          }}
                          tabIndex={0}
                          role="button"
                          onClick={() => onSelectProject(proj.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault()
                              const nextIdx = idx + 2
                              if (nextIdx < sidebarProjectsRef.current.length) {
                                sidebarProjectsRef.current[nextIdx]?.focus()
                              } else {
                                sidebarProjectsRef.current[0]?.focus()
                              }
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault()
                              const prevIdx = idx
                              sidebarProjectsRef.current[prevIdx]?.focus()
                            } else if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              onSelectProject(proj.id)
                            }
                          }}
                          title={
                            proj.missing
                              ? `Pasta não encontrada\n${proj.path}`
                              : proj.path
                          }
                          aria-label={
                            proj.missing
                              ? `${proj.name} (pasta não encontrada)`
                              : proj.name
                          }
                          className={`group flex items-center gap-[9px] px-[10px] py-[5px] rounded-[7px] h-[var(--row-h)] whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                            isProjectActive
                              ? 'text-[var(--text)] hover:bg-[var(--hover)]'
                              : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                          }`}
                        >
                          {proj.missing ? (
                            <span
                              className="w-[6px] h-[6px] rounded-full bg-amber-400 shrink-0"
                              title="Pasta não encontrada"
                            />
                          ) : isProjectActive ? (
                            <span
                              className="w-[6px] h-[6px] rounded-full bg-[var(--accent)] shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <span className="w-[6px] h-[6px] shrink-0" aria-hidden="true" />
                          )}

                          <span
                            className={`truncate ${
                              proj.missing ? 'text-[var(--amber-text)]' : ''
                            }`}
                          >
                            {proj.name}
                          </span>

                          <span className="ml-auto text-[11.5px] text-[var(--faint)] group-hover:hidden group-focus-within:hidden">
                            {projectChats.length}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onRemoveProject(proj.id)
                            }}
                            aria-label={`Remover projeto ${proj.name}`}
                            title={`Remover projeto ${proj.name}`}
                            className="ml-auto hidden group-hover:grid group-focus-within:grid w-[22px] h-[22px] place-items-center rounded-[5px] text-[var(--faint)] hover:text-[var(--red)] hover:bg-[var(--hover)] shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                          >
                            <Trash2 className="w-[13.5px] h-[13.5px]" />
                          </button>
                        </div>

                        {/* Nested chats for the active project */}
                        {isProjectActive && (
                          <div className="ml-[17px] pl-[10px] border-l border-[var(--line)] flex flex-col gap-[var(--row-gap)] my-0.5">
                            {projectChats.map((chat) => (
                              <ChatListItem
                                key={chat.id}
                                session={chat}
                                compact={true}
                                isActive={
                                  activeSection === 'projects' &&
                                  chat.id === currentChatId
                                }
                                onSelect={() => onSelectProjectChat(proj.id, chat.id)}
                                onRename={onRenameSession}
                                onDelete={(id) => onDeleteProjectChat(proj.id, id)}
                              />
                            ))}

                            <button
                              type="button"
                              onClick={() => onCreateProjectChat(proj.id)}
                              className="w-full flex items-center gap-[7px] px-[10px] py-[4px] h-[calc(var(--row-h)-2px)] rounded-[7px] text-[12.5px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                            >
                              <Plus className="w-3.5 h-3.5 shrink-0" />
                              <span>Novo chat</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Group 3: Ferramentas (Fixed list, always visible, no accordion) */}
        <div className="text-[11.5px] text-[var(--faint)] px-[10px] mt-[22px] mb-[4px] font-medium">
          Ferramentas
        </div>
        <div className="flex flex-col gap-[var(--row-gap)]">
          {TOOL_ITEMS.map((tool) => {
            const isActive = activeSection === tool.id
            const showFilesSubItems = tool.id === 'files' && isActive
            const filesBaseItems: Array<{
              key: string
              label: string
              count: number
              filter: FilesSidebarFilter
            }> = [
              {
                key: 'all',
                label: 'Todos os arquivos',
                count: libraryCounts.all,
                filter: { kind: 'all' }
              },
              {
                key: 'uploaded',
                label: 'Enviados por mim',
                count: libraryCounts.uploaded,
                filter: { kind: 'uploaded' }
              },
              {
                key: 'ai',
                label: 'Gerados por IA',
                count: libraryCounts.ai,
                filter: { kind: 'ai' }
              },
              {
                key: 'favorites',
                label: 'Favoritos',
                count: libraryCounts.favorites,
                filter: { kind: 'favorites' }
              }
            ]

            return (
              <div key={tool.id} className="flex flex-col">
                <button
                  type="button"
                  onClick={() => onSelectSection(tool.id)}
                  aria-label={tool.label}
                  className={`w-full flex items-center gap-[9px] px-[10px] py-[5px] rounded-[7px] h-[var(--row-h)] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                    isActive
                      ? 'bg-[var(--sel)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                  }`}
                >
                  <svg
                    className="w-[14px] h-[14px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
                    viewBox="0 0 24 24"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {tool.svg}
                  </svg>
                  <span className="truncate">{tool.label}</span>
                  {tool.id === 'files' && libraryCounts.all > 0 && (
                    <span className="ml-auto text-[11px] text-[var(--faint)]">
                      {libraryCounts.all}
                    </span>
                  )}
                  {tool.id === 'plugins' && expiredPluginsCount > 0 && (
                    <span
                      className="ml-auto w-[6px] h-[6px] rounded-full bg-[var(--red)] shrink-0"
                      title={`${expiredPluginsCount} plugin(s) expirado(s)`}
                    />
                  )}
                </button>

                {showFilesSubItems && (
                  <div className="ml-[17px] pl-[10px] border-l border-[var(--line)] flex flex-col gap-[var(--row-gap)] my-1">
                    {filesBaseItems.map((sub) => {
                      const subActive = isSameFilesSidebarFilter(filesFilter, sub.filter)
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          onClick={() => onSelectFilesFilter?.(sub.filter)}
                          className={`w-full flex items-center justify-between gap-2 px-[8px] py-[4px] h-[calc(var(--row-h)-3px)] rounded-[6px] text-[12px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                            subActive
                              ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                              : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="truncate">{sub.label}</span>
                          <span className="mono text-[10.5px] text-[var(--faint)] shrink-0">
                            {sub.count}
                          </span>
                        </button>
                      )
                    })}

                    {projects.length > 0 && (
                      <div className="mt-1.5 flex flex-col gap-[var(--row-gap)]">
                        <div className="px-[8px] py-[2px] text-[10.5px] font-medium text-[var(--faint)]">
                          Por projeto
                        </div>
                        {sortedProjects.map((proj) => {
                          const projFilter: FilesSidebarFilter = {
                            kind: 'project',
                            projectId: proj.id
                          }
                          const projActive = isSameFilesSidebarFilter(filesFilter, projFilter)
                          const projCount = libraryCounts.byProject[proj.id] || 0
                          return (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => onSelectFilesFilter?.(projFilter)}
                              title={proj.name}
                              className={`w-full flex items-center justify-between gap-2 px-[8px] py-[4px] h-[calc(var(--row-h)-4px)] rounded-[6px] text-[12px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                                projActive
                                  ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                              }`}
                            >
                              <span className="truncate">{proj.name}</span>
                              <span className="mono text-[10.5px] text-[var(--faint)] shrink-0">
                                {projCount}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </nav>

      {/* Sidebar Footer */}
      <div className="mt-auto flex items-center gap-[9px] px-[10px] pt-[12px] pb-[2px] text-[var(--muted)] border-t border-[var(--line)] shrink-0">
        <UserAvatar initial={userInitial} />
        <span className="min-w-0 truncate" title={userLabel}>
          {userLabel}
        </span>
        {appVersion &&
          (updateBadge ? (
            <button
              type="button"
              onClick={onOpenAbout}
              title={`Ver ${updateBadge.label}`}
              aria-label={`v${appVersion}, ${updateBadge.label}. Abrir Sobre`}
              className="ml-auto shrink-0 inline-flex items-center gap-[5px] px-[5px] py-[2px] rounded-[5px] text-[11px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              v{appVersion}
              <span
                aria-hidden="true"
                className={`w-[6px] h-[6px] rounded-full ${updateBadge.dotClass}`}
              />
            </button>
          ) : (
            <span className="ml-auto shrink-0 text-[11px] text-[var(--faint)]">v{appVersion}</span>
          ))}
      </div>
    </aside>
  )
}
