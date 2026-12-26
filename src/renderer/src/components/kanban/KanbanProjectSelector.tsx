import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { Project } from '../../types'

interface KanbanProjectSelectorProps {
  projects: Project[]
  selectedProjectId?: string | null
  allProjectsMode: boolean
  onSelectAll: () => void
  onSelectProject: (projectId: string) => void
}

export const KanbanProjectSelector: React.FC<KanbanProjectSelectorProps> = ({
  projects,
  selectedProjectId,
  allProjectsMode,
  onSelectAll,
  onSelectProject
}) => {
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const measureAllRef = useRef<HTMLSpanElement>(null)
  const measureChipRef = useRef<HTMLSpanElement>(null)
  const measureProjectRefs = useRef<Array<HTMLSpanElement | null>>([])

  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])

  const [visibleCount, setVisibleCount] = useState<number>(projects.length)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState<number>(-1)
  const [menuPos, setMenuPos] = useState<{
    top: number
    left: number
    minWidth: number
    ready: boolean
  }>({ top: 0, left: 0, minWidth: 180, ready: false })

  const recomputeVisibleCount = useCallback((): void => {
    const container = containerRef.current
    const allEl = measureAllRef.current
    if (!container || !allEl) return

    const availableWidth = container.clientWidth
    if (availableWidth <= 0) {
      setVisibleCount(projects.length)
      return
    }

    const TRACK_PADDING_X = 4 // p-[2px] on both sides
    const ITEM_GAP = 2 // gap-[2px]
    const allWidth = Math.ceil(allEl.getBoundingClientRect().width)
    const chipWidth = Math.ceil(measureChipRef.current?.getBoundingClientRect().width || 36)
    const projectWidths = projects.map((_, idx) => {
      const el = measureProjectRefs.current[idx]
      return el ? Math.ceil(el.getBoundingClientRect().width) : 0
    })

    const totalAllFit =
      TRACK_PADDING_X +
      allWidth +
      projectWidths.reduce((sum, w) => sum + ITEM_GAP + w, 0)

    if (totalAllFit <= availableWidth) {
      setVisibleCount(projects.length)
      return
    }

    let used = TRACK_PADDING_X + allWidth + ITEM_GAP + chipWidth
    let count = 0
    for (let i = 0; i < projectWidths.length; i++) {
      const nextWidth = ITEM_GAP + projectWidths[i]
      if (used + nextWidth <= availableWidth) {
        used += nextWidth
        count++
      } else {
        break
      }
    }
    setVisibleCount(count)
  }, [projects])

  useLayoutEffect(() => {
    recomputeVisibleCount()

    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      recomputeVisibleCount()
    })
    observer.observe(container)

    let cancelled = false
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) recomputeVisibleCount()
      })
    }

    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [recomputeVisibleCount])

  const visibleProjects = useMemo(
    () => projects.slice(0, visibleCount),
    [projects, visibleCount]
  )
  const overflowProjects = useMemo(
    () => projects.slice(visibleCount),
    [projects, visibleCount]
  )

  const hasSelectedInOverflow = useMemo(
    () => !allProjectsMode && overflowProjects.some((p) => p.id === selectedProjectId),
    [allProjectsMode, overflowProjects, selectedProjectId]
  )

  const closeMenu = useCallback((returnFocus = false): void => {
    setOpen(false)
    setActiveIndex(-1)
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus()
      })
    }
  }, [])

  useEffect(() => {
    if (overflowProjects.length === 0 && open) {
      closeMenu(false)
    }
  }, [overflowProjects.length, open, closeMenu])

  const openMenu = useCallback(
    (initialIdx?: number): void => {
      if (overflowProjects.length === 0) return
      const selectedIdx = overflowProjects.findIndex((p) => p.id === selectedProjectId)
      const nextIdx =
        initialIdx !== undefined ? initialIdx : selectedIdx !== -1 ? selectedIdx : 0
      setOpen(true)
      setActiveIndex(nextIdx)
    },
    [overflowProjects, selectedProjectId]
  )

  const commitOverflowProject = useCallback(
    (idx: number): void => {
      const proj = overflowProjects[idx]
      if (!proj) return
      onSelectProject(proj.id)
      closeMenu(true)
    },
    [overflowProjects, onSelectProject, closeMenu]
  )

  const moveActive = useCallback(
    (direction: 1 | -1): void => {
      if (overflowProjects.length === 0) return
      if (activeIndex < 0) {
        setActiveIndex(direction === 1 ? 0 : overflowProjects.length - 1)
        return
      }
      setActiveIndex((activeIndex + direction + overflowProjects.length) % overflowProjects.length)
    },
    [overflowProjects.length, activeIndex]
  )

  // Compute portal menu position relative to +N chip and viewport (A3 style)
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return

    const updatePosition = (): void => {
      const triggerEl = triggerRef.current
      if (!triggerEl) return
      const rect = triggerEl.getBoundingClientRect()
      const menuEl = menuRef.current
      const minWidth = 180
      const measuredWidth = menuEl ? Math.max(menuEl.offsetWidth, minWidth) : minWidth
      const measuredHeight = menuEl ? Math.min(menuEl.scrollHeight + 8, 268) : 220

      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8
      const openUpward = spaceBelow < measuredHeight && spaceAbove > spaceBelow

      let top = openUpward ? rect.top - measuredHeight - 4 : rect.bottom + 4
      top = Math.max(8, Math.min(top, window.innerHeight - measuredHeight - 8))

      let left = rect.right - measuredWidth
      if (left + measuredWidth > window.innerWidth - 8) {
        left = window.innerWidth - measuredWidth - 8
      }
      left = Math.max(8, left)

      setMenuPos({ top, left, minWidth, ready: true })
    }

    updatePosition()
    const rafId = requestAnimationFrame(updatePosition)
    return () => cancelAnimationFrame(rafId)
  }, [open, overflowProjects.length])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  useEffect(() => {
    if (!open) return

    const handleMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      closeMenu(false)
    }

    const handleCaptureKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeMenu(true)
      }
    }

    const handleResize = (): void => {
      closeMenu(false)
    }

    const handleScroll = (e: Event): void => {
      const target = e.target as Node | null
      if (target && menuRef.current?.contains(target)) {
        return
      }
      closeMenu(false)
    }

    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleCaptureKeyDown, true)
    window.addEventListener('resize', handleResize)
    window.addEventListener('scroll', handleScroll, true)

    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleCaptureKeyDown, true)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [open, closeMenu])

  const handleChipKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (!open) {
          openMenu(0)
        } else {
          moveActive(1)
        }
        break
      case 'ArrowUp':
        e.preventDefault()
        if (!open) {
          openMenu(overflowProjects.length - 1)
        } else {
          moveActive(-1)
        }
        break
      case 'Home':
        if (open && overflowProjects.length > 0) {
          e.preventDefault()
          setActiveIndex(0)
        }
        break
      case 'End':
        if (open && overflowProjects.length > 0) {
          e.preventDefault()
          setActiveIndex(overflowProjects.length - 1)
        }
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (!open) {
          openMenu()
        } else if (activeIndex >= 0) {
          commitOverflowProject(activeIndex)
        }
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          closeMenu(true)
        }
        break
      case 'Tab':
        if (open) {
          closeMenu(false)
        }
        break
    }
  }

  const activeOptionId = open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined

  return (
    <div ref={containerRef} className="flex-1 min-w-0 flex justify-end">
      {/* Hidden offscreen strip used solely to measure natural item widths */}
      <div
        aria-hidden="true"
        className="fixed top-[-9999px] left-[-9999px] invisible pointer-events-none flex items-center gap-[2px] p-[2px]"
      >
        <span
          ref={measureAllRef}
          className="text-[12px] px-[10px] py-[4px] whitespace-nowrap font-medium"
        >
          Todos os projetos
        </span>
        {projects.map((proj, idx) => (
          <span
            key={proj.id}
            ref={(el) => {
              measureProjectRefs.current[idx] = el
            }}
            className="text-[12px] px-[10px] py-[4px] whitespace-nowrap font-medium max-w-[140px] truncate"
          >
            {proj.name}
          </span>
        ))}
        <span
          ref={measureChipRef}
          className="text-[12px] px-[8px] py-[4px] whitespace-nowrap font-medium"
        >
          +{Math.max(1, projects.length)}
        </span>
      </div>

      {/* Segmented Project Selector */}
      <div
        role="tablist"
        aria-label="Seletor de projeto do Kanban"
        className="flex items-center gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)] relative max-w-full"
      >
        <button
          type="button"
          role="tab"
          aria-selected={allProjectsMode}
          onClick={onSelectAll}
          className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            allProjectsMode
              ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)] font-medium'
              : 'text-[var(--muted)] hover:text-[var(--text)]'
          }`}
        >
          Todos os projetos
        </button>

        {visibleProjects.map((proj) => {
          const isSelected = !allProjectsMode && selectedProjectId === proj.id
          return (
            <button
              key={proj.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              title={proj.name}
              onClick={() => onSelectProject(proj.id)}
              className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer max-w-[140px] truncate ${
                isSelected
                  ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)] font-medium'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {proj.name}
            </button>
          )
        })}

        {overflowProjects.length > 0 && (
          <button
            ref={triggerRef}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            aria-activedescendant={activeOptionId}
            aria-label={`Mais ${overflowProjects.length} ${
              overflowProjects.length === 1 ? 'projeto' : 'projetos'
            }`}
            onClick={() => {
              if (open) {
                closeMenu(false)
              } else {
                openMenu()
              }
            }}
            onKeyDown={handleChipKeyDown}
            className={`text-[12px] px-[8px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              open
                ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                : hasSelectedInOverflow
                  ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)] font-medium'
                  : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--raise)]/60'
            }`}
          >
            +{overflowProjects.length}
          </button>
        )}
      </div>

      {open &&
        overflowProjects.length > 0 &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label="Outros projetos"
            style={{
              top: menuPos.top,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
              visibility: menuPos.ready ? 'visible' : 'hidden'
            }}
            className="fixed z-[120] max-w-[280px] max-h-[260px] overflow-y-auto p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-winess-menu select-none text-[var(--text)] flex flex-col gap-[1px]"
          >
            {overflowProjects.map((proj, idx) => {
              const isSelected = !allProjectsMode && selectedProjectId === proj.id
              const isActive = idx === activeIndex
              return (
                <div
                  key={proj.id}
                  ref={(el) => {
                    optionRefs.current[idx] = el
                  }}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault()
                  }}
                  onClick={() => commitOverflowProject(idx)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-[5px] rounded-[6px] text-[12.5px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--sel)] text-[var(--text)]'
                      : isSelected
                        ? 'bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'text-[var(--text)] hover:bg-[var(--hover)]'
                  }`}
                >
                  <span className="truncate min-w-0 flex-1">{proj.name}</span>
                  {isSelected && (
                    <Check className="w-[13px] h-[13px] text-[var(--accent-text)] shrink-0" />
                  )}
                </div>
              )
            })}
          </div>,
          document.body
        )}
    </div>
  )
}
