import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Clock,
  Folder,
  FolderPlus,
  FolderSearch,
  FolderX,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2
} from 'lucide-react'
import { ChatSession, Project } from '../types'
import { sortProjects } from '../utils/projects'

interface ProjectsViewProps {
  projects: Project[]
  activeProjectId?: string
  sessions: ChatSession[]
  loading?: boolean
  onAddProject: () => void
  onOpenProject: (id: string, navigateToChat?: boolean) => void
  onRenameProject: (id: string, newName: string) => void
  onRemoveProject: (id: string) => void
  onRelocateProject: (id: string) => void
}

function formatRelativeTimePtBR(isoDate?: string): string {
  if (!isoDate) return 'Nunca acessado'
  try {
    const d = new Date(isoDate)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    if (diffMs < 0) return 'agora mesmo'
    const diffSecs = Math.floor(diffMs / 1000)
    const diffMins = Math.floor(diffSecs / 60)
    const diffHours = Math.floor(diffMins / 60)
    const diffDays = Math.floor(diffHours / 24)

    if (diffSecs < 60) return 'agora mesmo'
    if (diffMins < 60) return `há ${diffMins}m`
    if (diffHours < 24) return `há ${diffHours}h`
    if (diffDays === 1) return 'ontem'
    if (diffDays < 7) return `há ${diffDays}d`
    return d.toLocaleDateString('pt-BR')
  } catch {
    return 'recente'
  }
}

function truncatePathMiddle(pathStr: string, maxLength = 38): string {
  if (!pathStr || pathStr.length <= maxLength) return pathStr
  const half = Math.floor((maxLength - 3) / 2)
  return `${pathStr.slice(0, half)}…${pathStr.slice(-half)}`
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  activeProjectId,
  sessions,
  loading = false,
  onAddProject,
  onOpenProject,
  onRenameProject,
  onRemoveProject,
  onRelocateProject
}) => {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState<string>('')
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const sortedProjects = sortProjects(projects, activeProjectId)

  useEffect(() => {
    if (!activeMenuId) return

    const handleClickOutside = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenuId(null)
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setActiveMenuId(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeMenuId])

  const handleStartRename = (project: Project): void => {
    setEditingId(project.id)
    setEditingName(project.name)
  }

  const handleSaveRename = (id: string): void => {
    const trimmed = editingName.trim()
    if (trimmed) {
      onRenameProject(id, trimmed)
    }
    setEditingId(null)
  }

  const handleCancelRename = (): void => {
    setEditingId(null)
    setEditingName('')
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden select-none bg-[var(--bg)]">
      {/* Header */}
      <div className="px-8 py-5 border-b border-[var(--line)] flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-[16px] font-semibold text-[var(--text)] tracking-tight">Projetos</h1>
          <p className="text-xs text-[var(--muted)]">Pastas de trabalho do agente</p>
        </div>

        <button
          type="button"
          onClick={onAddProject}
          aria-label="Adicionar projeto"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-medium transition-opacity shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Adicionar projeto</span>
        </button>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((skeletonKey) => (
              <div
                key={skeletonKey}
                className="bg-[var(--raise)] rounded-[10px] p-4 flex flex-col gap-4 animate-pulse border border-[var(--line)]"
              >
                <div className="h-4 w-28 rounded bg-[var(--hover)]" />
                <div className="h-3 w-3/4 rounded bg-[var(--hover)]" />
              </div>
            ))}
          </div>
        ) : projects.length === 0 ? (
          /* Empty State */
          <div className="h-full flex items-center justify-center">
            <div className="max-w-md w-full p-8 text-center flex flex-col items-center">
              <div className="w-12 h-12 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center mb-3 text-[var(--accent-text)]">
                <FolderPlus className="w-6 h-6" />
              </div>

              <h2 className="text-[15px] font-semibold text-[var(--text)] mb-1">
                Nenhum projeto ainda
              </h2>
              <p className="text-xs text-[var(--muted)] mb-5 leading-relaxed">
                Adicione uma pasta para o agente trabalhar nela.
              </p>

              <button
                type="button"
                onClick={onAddProject}
                aria-label="Adicionar projeto"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-medium transition-opacity focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar projeto</span>
              </button>
            </div>
          </div>
        ) : (
          /* Projects Grid */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {sortedProjects.map((project) => {
              const isActive = project.id === activeProjectId
              const chatCount = sessions.filter((s) => s.projectId === project.id).length
              const isEditing = editingId === project.id
              const isMenuOpen = activeMenuId === project.id

              return (
                <div
                  key={project.id}
                  className={`bg-[var(--side)] rounded-[10px] p-4 flex flex-col justify-between border transition-colors ${
                    project.missing
                      ? 'border-[var(--amber-line)]'
                      : isActive
                        ? 'border-[var(--accent)]'
                        : 'border-[var(--line)] hover:border-[var(--faint)]'
                  }`}
                >
                  {/* Top & Info Region */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {project.missing ? (
                          <FolderX className="w-4 h-4 text-[var(--amber)] shrink-0" />
                        ) : (
                          <Folder className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                        )}

                        {isEditing ? (
                          <div className="flex-1 min-w-0">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename(project.id)
                                if (e.key === 'Escape') handleCancelRename()
                              }}
                              onBlur={() => handleSaveRename(project.id)}
                              autoFocus
                              aria-label="Editar nome do projeto"
                              className="w-full text-sm font-medium bg-[var(--field)] border border-[var(--accent)] rounded px-2 py-0.5 text-[var(--text)] focus:outline-none"
                            />
                          </div>
                        ) : (
                          <span
                            className="font-medium text-[14px] text-[var(--text)] truncate"
                            title={project.name}
                          >
                            {project.name}
                          </span>
                        )}
                      </div>

                      {/* Badges */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent-text)]">
                            Ativo
                          </span>
                        )}
                        {project.missing && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--amber-soft)] text-[var(--amber-text)] border border-[var(--amber-line)] flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-[var(--amber)]" />
                            <span>Pasta não encontrada</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Path */}
                    <div className="mb-3">
                      <span
                        className="font-mono text-[11.5px] text-[var(--faint)] block truncate"
                        title={project.path}
                      >
                        {truncatePathMiddle(project.path)}
                      </span>
                    </div>

                    {/* Footer Info */}
                    <div className="flex items-center justify-between text-[11.5px] text-[var(--faint)] mb-3">
                      <div
                        className="flex items-center gap-1.5"
                        title={`Último acesso: ${project.lastOpenedAt}`}
                      >
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>Último acesso {formatRelativeTimePtBR(project.lastOpenedAt)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MessagesSquare className="w-3 h-3 shrink-0" />
                        <span>
                          {chatCount} {chatCount === 1 ? 'chat' : 'chats'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Area */}
                  <div className="pt-3 border-t border-[var(--line)] flex items-center justify-between gap-2 relative">
                    {project.missing ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onRemoveProject(project.id)}
                          aria-label={`Remover projeto ${project.name}`}
                          className="text-xs text-[var(--red-text)] hover:underline px-2 py-1 rounded-[7px] transition-colors flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--red)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remover da lista</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onRelocateProject(project.id)}
                          aria-label={`Localizar pasta do projeto ${project.name}`}
                          className="px-3 py-1.5 rounded-[7px] text-xs font-medium bg-[var(--amber-soft)] hover:bg-[var(--amber-soft-hover)] text-[var(--amber-text)] border border-[var(--amber-line)] transition-colors flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--amber)]"
                        >
                          <FolderSearch className="w-3.5 h-3.5" />
                          <span>Localizar pasta</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveMenuId((prev) => (prev === project.id ? null : project.id))
                            }
                            aria-label="Mais ações"
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            className="p-1.5 rounded-[7px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {isMenuOpen && (
                            <div
                              ref={menuRef}
                              role="menu"
                              className="absolute left-0 bottom-full mb-1 w-44 bg-[var(--side)] border border-[var(--line)] rounded-[8px] p-1 shadow-xl z-30 flex flex-col gap-0.5 text-xs"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  handleStartRename(project)
                                  setActiveMenuId(null)
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors text-left focus-visible:outline-none"
                              >
                                <Pencil className="w-3.5 h-3.5 shrink-0" />
                                <span>Renomear</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onRemoveProject(project.id)
                                  setActiveMenuId(null)
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[var(--red-text)] hover:bg-[var(--red-soft)] transition-colors text-left focus-visible:outline-none"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Remover da lista</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id, true)}
                          className="px-3 py-1 rounded-[7px] text-xs font-medium bg-[var(--raise)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                        >
                          Abrir
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
