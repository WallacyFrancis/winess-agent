import React, { useEffect, useRef, useState } from 'react'
import { useShortcut } from '../shortcuts/useShortcut'
import { BrowserTab } from './BrowserTab'
import { FilesTab } from './FilesTab'
import { TerminalTab } from './TerminalTab'

export interface WorkspaceTabConfig {
  id: string
  label: string
}

export const WORKSPACE_TABS: WorkspaceTabConfig[] = [
  {
    id: 'browser',
    label: 'Navegador'
  },
  {
    id: 'files',
    label: 'Arquivos'
  },
  {
    id: 'terminal',
    label: 'Terminal'
  }
]

interface RightPanelProps {
  isOpen: boolean
  panelWidth: number
  activeTab: string
  splitRatio: number
  activeProjectId?: string
  activeProjectName?: string
  activeProjectPath?: string
  isProjectMissing?: boolean
  browserUrl?: string
  onClose: () => void
  onUpdateWidth: (width: number) => void
  onUpdateActiveTab: (tabId: string) => void
  onUpdateSplitRatio: (ratio: number) => void
  onUpdateBrowserUrl?: (url: string) => void
}

export const RightPanel: React.FC<RightPanelProps> = ({
  isOpen,
  panelWidth,
  activeTab,
  splitRatio,
  activeProjectId,
  activeProjectName,
  activeProjectPath,
  isProjectMissing = false,
  browserUrl,
  onClose,
  onUpdateWidth,
  onUpdateActiveTab,
  onUpdateSplitRatio,
  onUpdateBrowserUrl
}) => {
  const [isDraggingResize, setIsDraggingResize] = useState<boolean>(false)
  const [containerWidth, setContainerWidth] = useState<number>(window.innerWidth)
  const panelRef = useRef<HTMLElement>(null)
  const tabButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

  // Measure workspace container (parent of chat + panel) via ResizeObserver
  useEffect(() => {
    const container = panelRef.current?.parentElement
    if (!container) return

    setContainerWidth(container.clientWidth)

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width)
      }
    })

    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const available = containerWidth - panelWidth
  const isDrawer = available < 480

  // In drawer mode, Esc or a click outside closes the panel
  useEffect(() => {
    if (!isOpen || !isDrawer) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }

    const handleMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node | null
      if (!target || !panelRef.current) return
      if (panelRef.current.contains(target)) return

      // Ignore clicks on explicit panel toggle buttons so their own onClick handles the toggle
      if (
        target instanceof Element &&
        target.closest('[aria-label="Fechar painel lateral"], [aria-label="Abrir painel lateral"]')
      ) {
        return
      }

      onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleMouseDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleMouseDown)
    }
  }, [isOpen, isDrawer, onClose])

  // Keyboard navigation for tabs: configurable range shortcut (default Ctrl+1..4)
  useShortcut(
    'workspace.switchPanelTab',
    (e, { rangeDigit }) => {
      if (!rangeDigit) return
      const tabIndex = rangeDigit - 1
      if (tabIndex >= 0 && tabIndex < WORKSPACE_TABS.length) {
        e.preventDefault()
        onUpdateActiveTab(WORKSPACE_TABS[tabIndex].id)
      }
    },
    { enabled: isOpen }
  )

  const handleTabListKeyDown = (e: React.KeyboardEvent): void => {
    const currentIndex = WORKSPACE_TABS.findIndex((t) => t.id === activeTab)
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      const nextIndex = (currentIndex + 1) % WORKSPACE_TABS.length
      onUpdateActiveTab(WORKSPACE_TABS[nextIndex].id)
      tabButtonRefs.current.get(WORKSPACE_TABS[nextIndex].id)?.focus()
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      const prevIndex = (currentIndex - 1 + WORKSPACE_TABS.length) % WORKSPACE_TABS.length
      onUpdateActiveTab(WORKSPACE_TABS[prevIndex].id)
      tabButtonRefs.current.get(WORKSPACE_TABS[prevIndex].id)?.focus()
    }
  }

  // Left-edge resize dragging
  const handleResizeMouseDown = (e: React.MouseEvent): void => {
    e.preventDefault()
    setIsDraggingResize(true)

    const startX = e.clientX
    const startWidth = panelWidth
    const startedAsDrawer = isDrawer

    const computeClampedWidth = (clientX: number): number => {
      const delta = startX - clientX
      const currentContainerWidth =
        panelRef.current?.parentElement?.clientWidth || containerWidth
      const maxWidth = startedAsDrawer
        ? Math.max(320, Math.min(Math.floor(window.innerWidth * 0.6), currentContainerWidth - 48))
        : Math.max(320, Math.min(Math.floor(window.innerWidth * 0.6), currentContainerWidth - 480))
      return Math.max(320, Math.min(maxWidth, startWidth + delta))
    }

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      onUpdateWidth(computeClampedWidth(moveEvent.clientX))
    }

    const handleMouseUp = (upEvent: MouseEvent): void => {
      setIsDraggingResize(false)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      onUpdateWidth(computeClampedWidth(upEvent.clientX))
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  const effectiveWidth = isOpen ? panelWidth : 0
  const resolvedActiveTab = WORKSPACE_TABS.some((t) => t.id === activeTab) ? activeTab : 'files'

  const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set([resolvedActiveTab]))

  useEffect(() => {
    setMountedTabs(new Set([resolvedActiveTab]))
  }, [activeProjectId])

  useEffect(() => {
    setMountedTabs((prev) => {
      if (prev.has(resolvedActiveTab)) return prev
      const next = new Set(prev)
      next.add(resolvedActiveTab)
      return next
    })
  }, [resolvedActiveTab])

  return (
    <aside
      ref={panelRef}
      aria-label="Painel lateral do workspace"
      style={{ width: `${effectiveWidth}px` }}
      className={`bg-[var(--panel)] border-l border-[var(--line)] flex flex-col select-none overflow-hidden min-h-0 ${
        isDraggingResize ? 'transition-none select-none' : 'transition-[width] duration-200 ease-in-out'
      } ${
        isDrawer && isOpen
          ? 'absolute right-0 top-0 bottom-0 z-30 shadow-winess-panel-drawer'
          : 'relative shrink-0'
      } ${!isOpen ? 'pointer-events-none border-l-0' : ''}`}
    >
      {/* 4px Resize Handle on Left Edge */}
      {isOpen && (
        <div
          onMouseDown={handleResizeMouseDown}
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar largura do painel lateral"
          className={`absolute left-0 top-0 bottom-0 w-1 cursor-col-resize z-50 transition-colors duration-150 ${
            isDraggingResize ? 'bg-[var(--accent)]' : 'bg-transparent hover:bg-[var(--accent)]'
          }`}
        />
      )}

      {/* Tab Bar: 42px height, text tabs with indigo underline on active */}
      <div
        role="tablist"
        aria-label="Abas do painel"
        onKeyDown={handleTabListKeyDown}
        className="flex items-end gap-[20px] px-[16px] h-[42px] min-h-[42px] border-b border-[var(--line)] shrink-0"
      >
        {WORKSPACE_TABS.map((tab) => {
          const isActive = resolvedActiveTab === tab.id

          return (
            <button
              key={tab.id}
              ref={(el) => {
                if (el) tabButtonRefs.current.set(tab.id, el)
                else tabButtonRefs.current.delete(tab.id)
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onUpdateActiveTab(tab.id)}
              className={`pb-[11px] text-[13px] border-b-[1.5px] -mb-[1px] transition-colors focus-visible:outline-none ${
                isActive
                  ? 'text-[var(--text)] border-[var(--accent)]'
                  : 'text-[var(--faint)] border-transparent hover:text-[var(--muted)]'
              }`}
            >
              {tab.label}
            </button>
          )
        })}

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel"
          title="Fechar painel (Ctrl+B)"
          className="ml-auto self-center text-[var(--faint)] hover:text-[var(--text)] p-1 rounded-[5px] hover:bg-[var(--hover)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
        >
          <svg
            className="w-[14px] h-[14px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {mountedTabs.has('browser') && (
          <div
            className={
              resolvedActiveTab === 'browser'
                ? 'flex-1 flex flex-col min-h-0 overflow-hidden'
                : 'hidden'
            }
          >
            <BrowserTab
              activeProjectId={activeProjectId}
              initialUrl={browserUrl}
              onPersistUrl={(url) => onUpdateBrowserUrl?.(url)}
            />
          </div>
        )}

        {mountedTabs.has('files') && (
          <div
            className={
              resolvedActiveTab === 'files'
                ? 'flex-1 flex flex-col min-h-0 overflow-hidden'
                : 'hidden'
            }
          >
            <FilesTab
              activeProjectId={activeProjectId}
              activeProjectName={activeProjectName}
              isProjectMissing={isProjectMissing}
              panelWidth={panelWidth}
              splitRatio={splitRatio}
              onUpdateSplitRatio={onUpdateSplitRatio}
            />
          </div>
        )}

        {mountedTabs.has('terminal') && (
          <div
            className={
              resolvedActiveTab === 'terminal'
                ? 'flex-1 flex flex-col min-h-0 overflow-hidden'
                : 'hidden'
            }
          >
            <TerminalTab
              activeProjectId={activeProjectId}
              activeProjectPath={activeProjectPath}
              isProjectMissing={isProjectMissing}
            />
          </div>
        )}
      </div>
    </aside>
  )
}
