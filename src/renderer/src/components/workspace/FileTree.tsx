import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Loader2
} from 'lucide-react'
import { FileEntry, FsChangeEvent } from '../../types'

interface FileTreeProps {
  activeProjectId?: string
  isProjectMissing?: boolean
  selectedFilePath: string | null
  onSelectFile: (relativePath: string) => void
}

interface TreeItemData extends FileEntry {
  depth: number
  isExpanded?: boolean
  isLoading?: boolean
  parentDir: string
  changeStatus?: 'modified' | 'added' | 'deleted'
  isFlashing?: boolean
}

export const FileTree: React.FC<FileTreeProps> = ({
  activeProjectId,
  isProjectMissing = false,
  selectedFilePath,
  onSelectFile
}) => {
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())
  const [childrenCache, setChildrenCache] = useState<Record<string, FileEntry[]>>({})
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(new Set())
  const [rootMissingError, setRootMissingError] = useState<boolean>(false)
  const [sessionChanges, setSessionChanges] = useState<Map<string, 'modified' | 'added' | 'deleted'>>(
    new Map()
  )
  const [flashingPaths, setFlashingPaths] = useState<Set<string>>(new Set())
  const [focusedPath, setFocusedPath] = useState<string | null>(null)

  const treeContainerRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  // Reset state when project changes
  useEffect(() => {
    setExpandedDirs(new Set())
    setChildrenCache({})
    setLoadingDirs(new Set())
    setRootMissingError(false)
    setSessionChanges(new Map())
    setFlashingPaths(new Set())
    setFocusedPath(null)
  }, [activeProjectId])

  const loadDirectory = useCallback(async (dirRelativePath: string): Promise<FileEntry[]> => {
    setLoadingDirs((prev) => new Set(prev).add(dirRelativePath))
    try {
      const entries = await window.winessAPI.fsListDir(dirRelativePath)
      if (dirRelativePath === '') {
        setRootMissingError(false)
      }
      setChildrenCache((prev) => ({
        ...prev,
        [dirRelativePath]: entries
      }))
      return entries
    } catch (err) {
      console.error(`[FileTree] Failed to list dir "${dirRelativePath}":`, err)
      if (dirRelativePath === '') {
        setRootMissingError(true)
      }
      return []
    } finally {
      setLoadingDirs((prev) => {
        const next = new Set(prev)
        next.delete(dirRelativePath)
        return next
      })
    }
  }, [])

  // Load root directory on initial mount or project switch (or when missing state resolves)
  useEffect(() => {
    if (isProjectMissing) {
      setRootMissingError(true)
      return
    }
    loadDirectory('')
  }, [activeProjectId, isProjectMissing, loadDirectory])

  // Start watching active project and listen for fs changes
  useEffect(() => {
    if (isProjectMissing) return

    window.winessAPI.fsWatchStart().catch((err) => {
      console.error('[FileTree] Error starting watch:', err)
    })

    const unsub = window.winessAPI.onFsChanged((changeEvent: FsChangeEvent) => {
      const { event, relativePath } = changeEvent
      if (!relativePath) return

      const normalized = relativePath.replace(/\\/g, '/')
      const parts = normalized.split('/')
      const parentDir = parts.length > 1 ? parts.slice(0, -1).join('/') : ''

      setSessionChanges((prev) => {
        const next = new Map(prev)
        if (event === 'unlink' || event === 'unlinkDir') {
          next.set(relativePath, 'deleted')
        } else if (event === 'add' || event === 'addDir') {
          next.set(relativePath, 'added')
        } else if (event === 'change') {
          if (!next.has(relativePath) || next.get(relativePath) !== 'added') {
            next.set(relativePath, 'modified')
          }
        }
        return next
      })

      setFlashingPaths((prev) => new Set(prev).add(relativePath))
      setTimeout(() => {
        setFlashingPaths((prev) => {
          const next = new Set(prev)
          next.delete(relativePath)
          return next
        })
      }, 1000)

      setExpandedDirs((currentExpanded) => {
        if (parentDir === '' || currentExpanded.has(parentDir)) {
          loadDirectory(parentDir)
        }
        return currentExpanded
      })
    })

    return () => {
      unsub()
    }
  }, [activeProjectId, isProjectMissing, loadDirectory])

  const toggleDirectory = useCallback(
    async (dirRelativePath: string) => {
      setExpandedDirs((prev) => {
        const next = new Set(prev)
        if (next.has(dirRelativePath)) {
          next.delete(dirRelativePath)
        } else {
          next.add(dirRelativePath)
          if (!childrenCache[dirRelativePath]) {
            loadDirectory(dirRelativePath)
          }
        }
        return next
      })
    },
    [childrenCache, loadDirectory]
  )

  const visibleItems = useMemo<TreeItemData[]>(() => {
    const result: TreeItemData[] = []

    const traverse = (dirRelativePath: string, depth: number): void => {
      const diskEntries = childrenCache[dirRelativePath] || []
      const entriesMap = new Map<string, FileEntry>()

      for (const entry of diskEntries) {
        entriesMap.set(entry.relativePath, entry)
      }

      sessionChanges.forEach((status, changedPath) => {
        if (status === 'deleted' && !entriesMap.has(changedPath)) {
          const normalized = changedPath.replace(/\\/g, '/')
          const parts = normalized.split('/')
          const entryParent = parts.length > 1 ? parts.slice(0, -1).join('/') : ''
          if (entryParent === dirRelativePath) {
            const fileName = parts[parts.length - 1]
            entriesMap.set(changedPath, {
              name: fileName,
              relativePath: changedPath,
              isDirectory: false
            })
          }
        }
      })

      const combinedEntries = Array.from(entriesMap.values())

      combinedEntries.sort((a, b) => {
        if (a.isDirectory && !b.isDirectory) return -1
        if (!a.isDirectory && b.isDirectory) return 1
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })

      for (const entry of combinedEntries) {
        const isExpanded = expandedDirs.has(entry.relativePath)
        const isLoading = loadingDirs.has(entry.relativePath)
        const changeStatus = sessionChanges.get(entry.relativePath)
        const isFlashing = flashingPaths.has(entry.relativePath)

        result.push({
          ...entry,
          depth,
          isExpanded,
          isLoading,
          parentDir: dirRelativePath,
          changeStatus,
          isFlashing
        })

        if (entry.isDirectory && isExpanded) {
          traverse(entry.relativePath, depth + 1)
        }
      }
    }

    traverse('', 0)
    return result
  }, [childrenCache, expandedDirs, loadingDirs, sessionChanges, flashingPaths])

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (visibleItems.length === 0) return

    const currentIndex = visibleItems.findIndex((item) => item.relativePath === focusedPath)

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const nextIndex = currentIndex < visibleItems.length - 1 ? currentIndex + 1 : 0
      const nextItem = visibleItems[nextIndex]
      setFocusedPath(nextItem.relativePath)
      itemRefs.current.get(nextItem.relativePath)?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : visibleItems.length - 1
      const prevItem = visibleItems[prevIndex]
      setFocusedPath(prevItem.relativePath)
      itemRefs.current.get(prevItem.relativePath)?.focus()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (currentIndex >= 0) {
        const item = visibleItems[currentIndex]
        if (item.isDirectory) {
          if (!item.isExpanded) {
            toggleDirectory(item.relativePath)
          } else if (currentIndex < visibleItems.length - 1) {
            const nextItem = visibleItems[currentIndex + 1]
            if (nextItem.parentDir === item.relativePath) {
              setFocusedPath(nextItem.relativePath)
              itemRefs.current.get(nextItem.relativePath)?.focus()
            }
          }
        }
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      if (currentIndex >= 0) {
        const item = visibleItems[currentIndex]
        if (item.isDirectory && item.isExpanded) {
          toggleDirectory(item.relativePath)
        } else if (item.parentDir !== '') {
          setFocusedPath(item.parentDir)
          itemRefs.current.get(item.parentDir)?.focus()
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (currentIndex >= 0) {
        const item = visibleItems[currentIndex]
        if (item.isDirectory) {
          toggleDirectory(item.relativePath)
        } else if (item.changeStatus !== 'deleted') {
          onSelectFile(item.relativePath)
        }
      }
    }
  }

  const handleItemClick = (item: TreeItemData): void => {
    setFocusedPath(item.relativePath)
    if (item.isDirectory) {
      toggleDirectory(item.relativePath)
    } else if (item.changeStatus !== 'deleted') {
      onSelectFile(item.relativePath)
    }
  }

  const showFolderNotFound = isProjectMissing || rootMissingError

  return (
    <div
      ref={treeContainerRef}
      role="tree"
      aria-label="Árvore de arquivos do projeto"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex-1 overflow-y-auto overflow-x-hidden px-[8px] py-[10px] select-none focus-visible:outline-none"
    >
      {showFolderNotFound ? (
        <div className="mx-2 my-2 px-3 py-2.5 rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] flex items-center gap-2 text-xs text-[var(--amber-text)] font-medium">
          <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
          <span>Pasta não encontrada</span>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--faint)] font-mono">
          {loadingDirs.has('') ? 'Carregando arquivos...' : 'Pasta vazia'}
        </div>
      ) : (
        <div className="flex flex-col gap-[var(--row-gap)]">
          {visibleItems.map((item) => {
            const isSelected = selectedFilePath === item.relativePath
            const isFocused = focusedPath === item.relativePath
            const isDeleted = item.changeStatus === 'deleted'
            const childCount = item.isDirectory
              ? childrenCache[item.relativePath]?.length
              : undefined

            return (
              <div
                key={item.relativePath}
                ref={(el) => {
                  if (el) itemRefs.current.set(item.relativePath, el)
                  else itemRefs.current.delete(item.relativePath)
                }}
                role="treeitem"
                tabIndex={isFocused || (focusedPath === null && item === visibleItems[0]) ? 0 : -1}
                aria-selected={isSelected}
                aria-expanded={item.isDirectory ? item.isExpanded : undefined}
                title={
                  isDeleted
                    ? `${item.name} (removido na sessão)`
                    : item.changeStatus === 'modified'
                      ? `${item.name} (modificado na sessão)`
                      : item.changeStatus === 'added'
                        ? `${item.name} (novo na sessão)`
                        : item.relativePath
                }
                onClick={() => handleItemClick(item)}
                style={{ paddingLeft: `${item.depth * 12 + 10}px`, paddingRight: '10px' }}
                className={`group flex items-center gap-[9px] h-[var(--row-h)] text-[13px] rounded-[7px] cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                  item.isFlashing ? 'bg-[var(--accent-soft)] duration-1000' : ''
                } ${
                  isSelected
                    ? 'bg-[var(--sel)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]'
                } ${isDeleted ? 'opacity-60 cursor-not-allowed' : ''}`}
              >
              {/* Chevron for folders or spacer for files */}
              <div className="w-[13px] h-[13px] flex items-center justify-center shrink-0">
                {item.isDirectory ? (
                  item.isLoading ? (
                    <Loader2 className="w-3 h-3 text-[var(--accent)] animate-spin" />
                  ) : item.isExpanded ? (
                    <ChevronDown className="w-[13px] h-[13px] text-[var(--faint)]" />
                  ) : (
                    <ChevronRight className="w-[13px] h-[13px] text-[var(--faint)]" />
                  )
                ) : null}
              </div>

              {/* Name */}
              <span
                className={`truncate flex-1 min-w-0 ${
                  isDeleted ? 'line-through text-[var(--faint)]' : ''
                }`}
              >
                {item.name}
                {item.isDirectory ? '/' : ''}
              </span>

              {/* Child count meta if known */}
              {item.isDirectory && childCount !== undefined && !item.changeStatus && (
                <span className="ml-auto text-[11.5px] text-[var(--faint)]">
                  {childCount}
                </span>
              )}

              {/* Status Dot: amber modified, emerald new, rose removed */}
              {item.changeStatus && (
                <div className="ml-auto shrink-0 flex items-center justify-center">
                  {item.changeStatus === 'modified' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-amber-400"
                      title="Modificado na sessão"
                    />
                  )}
                  {item.changeStatus === 'added' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-emerald-400"
                      title="Novo arquivo na sessão"
                    />
                  )}
                  {item.changeStatus === 'deleted' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-rose-400"
                      title="Removido na sessão"
                    />
                  )}
                </div>
              )}
            </div>
          )
        })}
        </div>
      )}
    </div>
  )
}
