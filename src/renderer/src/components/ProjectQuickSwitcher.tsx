import React, { useEffect, useRef, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { Project } from '../types'
import { sortProjects } from '../utils/projects'

interface ProjectQuickSwitcherProps {
  isOpen: boolean
  onClose: () => void
  projects: Project[]
  activeProjectId?: string
  onSelectProject: (id: string) => void
  onAddProject: () => Promise<void> | void
  onRemoveProject?: (id: string) => void
  onOpenProjectsSection?: () => void
  positionClasses?: string
}

export const ProjectQuickSwitcher: React.FC<ProjectQuickSwitcherProps> = ({
  isOpen,
  onClose,
  projects,
  activeProjectId,
  onSelectProject,
  onAddProject,
  onRemoveProject,
  positionClasses = 'top-full left-0 mt-1.5'
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [isAdding, setIsAdding] = useState(false)
  const itemsRef = useRef<(HTMLElement | null)[]>([])

  const sortedProjects = sortProjects(projects, activeProjectId)

  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose()
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleAddClick = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    if (isAdding) return
    setIsAdding(true)
    try {
      await onAddProject()
      onClose()
    } finally {
      setIsAdding(false)
    }
  }

  const handleSelect = (project: Project): void => {
    onSelectProject(project.id)
    onClose()
  }

  const handleListKeyDown = (e: React.KeyboardEvent): void => {
    const total = 1 + sortedProjects.length
    const currentIndex = itemsRef.current.findIndex((el) => el === document.activeElement)

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const nextIndex = currentIndex < total - 1 ? currentIndex + 1 : 0
      itemsRef.current[nextIndex]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : total - 1
      itemsRef.current[prevIndex]?.focus()
    }
  }

  return (
    <div
      ref={containerRef}
      onKeyDown={handleListKeyDown}
      role="menu"
      aria-label="Troca rápida de projeto"
      className={`absolute ${positionClasses} w-[250px] bg-[var(--side)] border border-[var(--line)] rounded-[10px] p-1.5 shadow-xl z-50 flex flex-col gap-1 select-none`}
    >
      {/* Add Project */}
      <button
        ref={(el) => {
          itemsRef.current[0] = el
        }}
        type="button"
        role="menuitem"
        onClick={handleAddClick}
        disabled={isAdding}
        aria-label="Adicionar projeto"
        className="w-full h-[var(--row-h)] px-2.5 rounded-[7px] text-[13px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] flex items-center gap-2 transition-colors disabled:opacity-60"
      >
        {isAdding ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
        ) : (
          <Plus className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>Adicionar projeto</span>
      </button>

      <div className="h-[1px] bg-[var(--line)] my-0.5" />

      {/* Projects list */}
      <div className="flex flex-col gap-[var(--row-gap)] max-h-[220px] overflow-y-auto">
        {sortedProjects.length === 0 ? (
          <div className="text-center py-2 text-xs text-[var(--faint)]">Nenhum projeto ainda</div>
        ) : (
          sortedProjects.map((proj, idx) => {
            const isActive = Boolean(activeProjectId && proj.id === activeProjectId)
            return (
              <div
                key={proj.id}
                ref={(el) => {
                  itemsRef.current[idx + 1] = el
                }}
                role="menuitem"
                tabIndex={0}
                onClick={() => handleSelect(proj)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleSelect(proj)
                  }
                }}
                title={proj.missing ? `Pasta não encontrada\n${proj.path}` : proj.path}
                aria-label={proj.missing ? `${proj.name} (pasta não encontrada)` : proj.name}
                className={`group relative w-full h-[var(--row-h)] px-2.5 rounded-[7px] flex items-center justify-between gap-2 text-left text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                  isActive
                    ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                    : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {proj.missing ? (
                    <span
                      className="w-[6px] h-[6px] rounded-full bg-[var(--amber)] shrink-0"
                      title="Pasta não encontrada"
                    />
                  ) : isActive ? (
                    <span
                      className="w-[6px] h-[6px] rounded-full bg-[var(--accent)] shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="w-[6px] h-[6px] shrink-0" aria-hidden="true" />
                  )}
                  <span className={`truncate ${proj.missing ? 'text-[var(--amber-text)]' : ''}`}>
                    {proj.name}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isActive && (
                    <span className="text-[11px] text-[var(--faint)] font-normal shrink-0">
                      Ativo
                    </span>
                  )}
                  {proj.missing && (
                    <span className="text-[11px] text-[var(--amber-text)] font-normal shrink-0">
                      Não encontrada
                    </span>
                  )}
                  {onRemoveProject && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRemoveProject(proj.id)
                      }}
                      aria-label={`Remover projeto ${proj.name}`}
                      className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-[var(--faint)] hover:text-[var(--red)] transition-opacity p-1 rounded hover:bg-[var(--hover)] shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
