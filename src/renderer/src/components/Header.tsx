import React, { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  Project,
  RoutingMode,
  SkillRecord
} from '../types'
import { ProjectQuickSwitcher } from './ProjectQuickSwitcher'
import { WinessLogo } from './WinessLogo'
import { getUpdateBadge, PendingUpdate } from './updates/updateNoticeUtils'

export type HeaderChatContext =
  | { kind: 'free'; title: string }
  | { kind: 'project'; project: Project; title: string }
  | { kind: 'kanban'; project: Project | null; allProjects?: boolean }
  | { kind: 'files' }
  | { kind: 'plugins' }
  | { kind: 'dashboard' }
  | { kind: 'settings'; sectionLabel: string }
  | {
      kind: 'agents'
      subView: 'list' | 'create' | 'detail'
      activeAgent?: AgentProfile | null
      agents: AgentProfile[]
      onBackToList?: () => void
      onSelectAgent?: (agentId: string) => void
    }
  | {
      kind: 'skills'
      subView: 'list' | 'create' | 'edit'
      activeSkill?: SkillRecord | null
      skills: SkillRecord[]
      onBackToList?: () => void
      onSelectSkill?: (skillId: string) => void
    }
  | null

interface HeaderProps {
  workingDirectory: string
  activeProject?: Project | null
  chatContext?: HeaderChatContext
  projects: Project[]
  agents?: AgentInfo[]
  routingMode?: RoutingMode
  selectedAgentId?: AgentId
  selectedModels?: Partial<Record<AgentId, string>>
  agentPriority?: readonly AgentId[]
  isSidebarCollapsed?: boolean
  onToggleSidebarCollapse?: () => void
  isPanelOpen?: boolean
  showPanelToggle?: boolean
  onTogglePanel?: () => void
  onToggleMode?: (mode: RoutingMode) => void
  onSelectAgent?: (agentId: AgentId, modelId?: string) => void
  onSelectProject: (id: string) => void
  onAddProject: () => void
  onRemoveProject?: (id: string) => void
  onOpenProjectsSection?: () => void
  isSettingsOpen?: boolean
  onOpenSettings: () => void
  pendingUpdate?: PendingUpdate | null
}

function truncatePathMiddle(pathStr: string, maxLength = 56): string {
  if (!pathStr || pathStr.length <= maxLength) return pathStr
  const half = Math.floor((maxLength - 1) / 2)
  return `${pathStr.slice(0, half)}…${pathStr.slice(-half)}`
}

export const Header: React.FC<HeaderProps> = ({
  workingDirectory,
  activeProject,
  chatContext,
  projects,
  isSidebarCollapsed = false,
  onToggleSidebarCollapse,
  isPanelOpen = false,
  showPanelToggle = false,
  onTogglePanel,
  onSelectProject,
  onAddProject,
  onRemoveProject,
  onOpenProjectsSection,
  isSettingsOpen = false,
  onOpenSettings,
  pendingUpdate
}) => {
  const updateBadge = pendingUpdate ? getUpdateBadge(pendingUpdate) : null
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false)
  const [isAgentSwitcherOpen, setIsAgentSwitcherOpen] = useState(false)
  const [isSkillSwitcherOpen, setIsSkillSwitcherOpen] = useState(false)
  const agentSwitcherRef = useRef<HTMLDivElement>(null)
  const skillSwitcherRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent): void => {
      if (
        agentSwitcherRef.current &&
        !agentSwitcherRef.current.contains(e.target as Node)
      ) {
        setIsAgentSwitcherOpen(false)
      }
      if (
        skillSwitcherRef.current &&
        !skillSwitcherRef.current.contains(e.target as Node)
      ) {
        setIsSkillSwitcherOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [])

  // Item 6.2: When a free chat, Agents, Skills, Files, or Dashboard is open, no project appears as "Ativo"
  const effectiveActiveProjectId =
    chatContext?.kind === 'free' ||
    chatContext?.kind === 'agents' ||
    chatContext?.kind === 'skills' ||
    chatContext?.kind === 'files' ||
    chatContext?.kind === 'plugins' ||
    chatContext?.kind === 'dashboard' ||
    chatContext?.kind === 'settings' ||
    (chatContext?.kind === 'kanban' && chatContext.allProjects)
      ? undefined
      : activeProject?.id

  return (
    <header className="w-full h-[44px] min-h-[44px] flex items-center gap-[14px] pl-[16px] pr-[14px] border-b border-[var(--line)] bg-[var(--bg)] select-none relative z-50">
      {/* Left: Brand & Sidebar Toggle (total width + left padding + gap = 248px sidebar width) */}
      <div className="flex items-center gap-[9px] w-[218px] shrink-0 font-semibold text-[13px] tracking-[-0.01em] text-[var(--text)]">
        <WinessLogo size={18} className="w-[18px] h-[18px] shrink-0" />
        <span className="truncate">Winess Agent</span>
        <span className="flex-1" />
        {onToggleSidebarCollapse && (
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`w-[28px] h-[28px] rounded-[7px] grid place-items-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              !isSidebarCollapsed
                ? 'text-[var(--text)] bg-[var(--sel)]'
                : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
            }`}
          >
            <svg
              className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16" />
            </svg>
          </button>
        )}
      </div>

      {/* Single Breadcrumb: Project / Chat Title, Chat livre / Title, Kanban, Files, Agentes, Skills, or Settings */}
      <div className="relative flex items-center min-w-0">
        {chatContext?.kind === 'settings' ? (
          <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
            <span className="text-[var(--muted)]">Configurações</span>
            <span className="text-[var(--faint)]">/</span>
            <span className="font-medium text-[var(--text)] truncate max-w-[240px]">
              {chatContext.sectionLabel}
            </span>
          </div>
        ) : chatContext?.kind === 'files' ? (
          <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
            <span className="text-[var(--muted)]">Arquivos</span>
          </div>
        ) : chatContext?.kind === 'plugins' ? (
          <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
            <span className="text-[var(--muted)]">Plugins</span>
          </div>
        ) : chatContext?.kind === 'dashboard' ? (
          <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
            <span className="text-[var(--muted)]">Painel</span>
          </div>
        ) : chatContext?.kind === 'skills' ? (
          chatContext.subView === 'list' ? (
            <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
              <span className="text-[var(--muted)]">Skills</span>
            </div>
          ) : (
            <div ref={skillSwitcherRef} className="relative flex items-center gap-[5px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
              <button
                type="button"
                onClick={() => chatContext.onBackToList?.()}
                className="text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Skills
              </button>
              <span className="text-[var(--faint)]">/</span>
              <button
                type="button"
                onClick={() => {
                  if (chatContext.skills.length > 0) {
                    setIsSkillSwitcherOpen((prev) => !prev)
                  }
                }}
                className="inline-flex items-center gap-[6px] font-medium text-[var(--text)] hover:bg-[var(--hover)] px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer"
              >
                <span className="truncate max-w-[240px]">
                  {chatContext.subView === 'create'
                    ? 'Nova skill'
                    : chatContext.activeSkill?.name || 'Skill'}
                </span>
                <svg
                  className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 10l4 4 4-4" />
                </svg>
              </button>

              {isSkillSwitcherOpen && chatContext.skills.length > 0 && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-[230px] max-h-[280px] overflow-y-auto p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl">
                  {chatContext.skills.map((sk) => {
                    const isCurrent = chatContext.activeSkill?.id === sk.id
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => {
                          setIsSkillSwitcherOpen(false)
                          chatContext.onSelectSkill?.(sk.id)
                        }}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--sel)] text-[var(--text)]'
                            : 'text-[var(--text)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <i className="emo text-[14px] shrink-0">{sk.emoji || '✨'}</i>
                        <span className="truncate flex-1">{sk.name}</span>
                        {isCurrent && (
                          <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        ) : chatContext?.kind === 'agents' ? (
          chatContext.subView === 'list' ? (
            <div className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
              <span className="text-[var(--muted)]">Agentes</span>
            </div>
          ) : (
            <div ref={agentSwitcherRef} className="relative flex items-center gap-[5px] text-[13px] px-[8px] py-[4px] rounded-[7px]">
              <button
                type="button"
                onClick={() => chatContext.onBackToList?.()}
                className="text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                Agentes
              </button>
              <span className="text-[var(--faint)]">/</span>
              <button
                type="button"
                onClick={() => {
                  if (chatContext.agents.length > 0) {
                    setIsAgentSwitcherOpen((prev) => !prev)
                  }
                }}
                className="inline-flex items-center gap-[6px] font-medium text-[var(--text)] hover:bg-[var(--hover)] px-1.5 py-0.5 rounded-[5px] transition-colors cursor-pointer"
              >
                <span className="truncate max-w-[240px]">
                  {chatContext.subView === 'create'
                    ? 'Novo agente'
                    : chatContext.activeAgent?.name || 'Agente'}
                </span>
                <svg
                  className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
                  viewBox="0 0 24 24"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 10l4 4 4-4" />
                </svg>
              </button>

              {isAgentSwitcherOpen && chatContext.agents.length > 0 && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-[230px] max-h-[280px] overflow-y-auto p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl">
                  {chatContext.agents.map((ag) => {
                    const isCurrent = chatContext.activeAgent?.id === ag.id
                    return (
                      <button
                        key={ag.id}
                        type="button"
                        onClick={() => {
                          setIsAgentSwitcherOpen(false)
                          chatContext.onSelectAgent?.(ag.id)
                        }}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--sel)] text-[var(--text)]'
                            : 'text-[var(--text)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <i className="emo text-[14px] shrink-0">{ag.emoji || '🤖'}</i>
                        <span className="truncate flex-1">{ag.name}</span>
                        {isCurrent && (
                          <Check className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        ) : chatContext?.kind === 'free' ? (
          <button
            type="button"
            onClick={() => setIsSwitcherOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isSwitcherOpen}
            aria-label={`Chat livre: ${chatContext.title}. Clique para trocar de projeto`}
            title={
              workingDirectory
                ? `Chat livre / ${chatContext.title}\n${workingDirectory}`
                : `Chat livre / ${chatContext.title}`
            }
            className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer min-w-0"
          >
            <span className="text-[var(--muted)] shrink-0">Chat livre</span>
            <span className="text-[var(--faint)] shrink-0"> / </span>
            <span className="font-medium text-[var(--text)] truncate max-w-[240px]">
              {chatContext.title}
            </span>
            <svg
              className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 10l4 4 4-4" />
            </svg>
          </button>
        ) : chatContext?.kind === 'project' ? (
          <button
            type="button"
            onClick={() => setIsSwitcherOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isSwitcherOpen}
            aria-label={
              chatContext.project.missing
                ? `Projeto ativo: ${chatContext.project.name} (pasta não encontrada). Clique para trocar de projeto`
                : `Projeto ativo: ${chatContext.project.name}. Clique para trocar de projeto`
            }
            title={
              chatContext.project.missing
                ? `Pasta não encontrada\n${chatContext.project.path}`
                : `${chatContext.project.name}\n${chatContext.project.path}`
            }
            className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer min-w-0"
          >
            {chatContext.project.missing && (
              <span
                className="w-[6px] h-[6px] rounded-full bg-[var(--amber)] shrink-0"
                title="Pasta não encontrada"
              />
            )}
            <span className="text-[var(--muted)] truncate max-w-[160px]">
              {chatContext.project.name}
            </span>
            <span className="text-[var(--faint)] shrink-0"> / </span>
            <span className="font-medium text-[var(--text)] truncate max-w-[240px]">
              {chatContext.title}
            </span>
            <svg
              className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 10l4 4 4-4" />
            </svg>
          </button>
        ) : chatContext?.kind === 'kanban' ? (
          <button
            type="button"
            onClick={() => setIsSwitcherOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isSwitcherOpen}
            aria-label={
              chatContext.allProjects
                ? 'Kanban: Todos os projetos. Clique para trocar de projeto'
                : chatContext.project
                  ? `Kanban: ${chatContext.project.name}. Clique para trocar de projeto`
                  : 'Kanban: Selecionar projeto'
            }
            title={
              chatContext.allProjects
                ? 'Kanban / Todos os projetos'
                : chatContext.project
                  ? `Kanban / ${chatContext.project.name}\n${chatContext.project.path}`
                  : 'Kanban'
            }
            className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer min-w-0"
          >
            {!chatContext.allProjects && chatContext.project?.missing && (
              <span
                className="w-[6px] h-[6px] rounded-full bg-[var(--amber)] shrink-0"
                title="Pasta não encontrada"
              />
            )}
            <span className="text-[var(--muted)] shrink-0">Kanban</span>
            <span className="text-[var(--faint)] shrink-0">/</span>
            <span className="font-medium text-[var(--text)] truncate max-w-[240px]">
              {chatContext.allProjects
                ? 'Todos os projetos'
                : chatContext.project?.name || 'Selecionar projeto'}
            </span>
            <svg
              className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 10l4 4 4-4" />
            </svg>
          </button>
        ) : activeProject ? (
          <button
            type="button"
            onClick={() => setIsSwitcherOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isSwitcherOpen}
            aria-label={
              activeProject.missing
                ? `Projeto ativo: ${activeProject.name} (pasta não encontrada). Clique para trocar de projeto`
                : `Projeto ativo: ${activeProject.name}. Clique para trocar de projeto`
            }
            title={
              activeProject.missing
                ? `Pasta não encontrada\n${activeProject.path}`
                : `${activeProject.name}\n${activeProject.path}`
            }
            className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer min-w-0"
          >
            {activeProject.missing && (
              <span
                className="w-[6px] h-[6px] rounded-full bg-[var(--amber)] shrink-0"
                title="Pasta não encontrada"
              />
            )}
            <span className="text-[var(--muted)]">Projetos</span>
            <span className="text-[var(--faint)]"> / </span>
            <span className="font-medium text-[var(--text)] truncate max-w-[220px]">
              {activeProject.name}
            </span>
            <svg
              className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 10l4 4 4-4" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsSwitcherOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={isSwitcherOpen}
            aria-label="Selecionar projeto"
            title={
              workingDirectory
                ? `Diretório de trabalho: ${workingDirectory}\nClique para selecionar ou adicionar um projeto`
                : 'Clique para selecionar ou adicionar um projeto'
            }
            className="flex items-center gap-[7px] text-[13px] px-[8px] py-[4px] rounded-[7px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
          >
            <span>Selecionar projeto</span>
            <svg
              className="w-[13px] h-[13px] text-[var(--faint)] stroke-current fill-none stroke-[1.6] shrink-0"
              viewBox="0 0 24 24"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 10l4 4 4-4" />
            </svg>
          </button>
        )}

        <ProjectQuickSwitcher
          isOpen={isSwitcherOpen}
          onClose={() => setIsSwitcherOpen(false)}
          projects={projects}
          activeProjectId={effectiveActiveProjectId}
          onSelectProject={onSelectProject}
          onAddProject={onAddProject}
          onRemoveProject={onRemoveProject}
          onOpenProjectsSection={onOpenProjectsSection}
          positionClasses="top-full left-0 mt-1.5"
        />
      </div>

      {/* Working directory path in small faint monospace */}
      {workingDirectory && (
        <span
          className="font-mono text-[11.5px] text-[var(--faint)] truncate min-w-0"
          title={workingDirectory}
        >
          {truncatePathMiddle(workingDirectory)}
        </span>
      )}

      <span className="flex-1" />

      {/* Right: Icons only (Search, Settings, Right Panel Toggle) */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setIsSwitcherOpen((prev) => !prev)}
          title="Buscar projeto"
          aria-label="Buscar"
          className="w-[28px] h-[28px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <svg
            className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title={updateBadge ? `Configurações — ${updateBadge.label}` : 'Configurações'}
          aria-label={
            updateBadge ? `Abrir configurações, ${updateBadge.label}` : 'Abrir configurações'
          }
          aria-pressed={isSettingsOpen}
          className={`relative w-[28px] h-[28px] rounded-[7px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
            isSettingsOpen
              ? 'bg-[var(--sel)] text-[var(--text)]'
              : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
          }`}
        >
          <svg
            className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          {updateBadge && (
            <span
              aria-hidden="true"
              className={`absolute top-[3px] right-[3px] w-[6px] h-[6px] rounded-full ${updateBadge.dotClass}`}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (showPanelToggle && onTogglePanel) {
              onTogglePanel()
            }
          }}
          title={
            showPanelToggle && isPanelOpen
              ? 'Fechar painel lateral (Ctrl+B)'
              : 'Abrir painel lateral (Ctrl+B)'
          }
          aria-label={
            showPanelToggle && isPanelOpen ? 'Fechar painel lateral' : 'Abrir painel lateral'
          }
          className={`w-[28px] h-[28px] rounded-[7px] grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
            showPanelToggle && isPanelOpen
              ? 'text-[var(--text)] bg-[var(--sel)]'
              : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
          }`}
        >
          <svg
            className="w-[15px] h-[15px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M15 4v16" />
          </svg>
        </button>
      </div>
    </header>
  )
}
