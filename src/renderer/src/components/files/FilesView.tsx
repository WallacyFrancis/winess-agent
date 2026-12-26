import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  FolderOpen,
  HardDrive,
  LayoutGrid,
  List,
  Loader2,
  Search,
  Upload,
  X
} from 'lucide-react'
import {
  ChatSession,
  LibraryDiskUsage,
  LibraryFileCategory,
  LibraryFileItem,
  LibraryUpdatePayload,
  Project
} from '../../types'
import { ToastVariant } from '../Toast'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { useShortcut, useShortcutsConfig } from '../shortcuts/useShortcut'
import {
  formatAcceleratorText,
  resolveEffectiveAccelerator
} from '../shortcuts/shortcutsUtils'
import { FileCard } from './FileCard'
import { FileDetailPanel } from './FileDetailPanel'
import {
  CATEGORY_LABELS,
  FilesOriginFilter,
  FilesSidebarFilter,
  FilesSortBy,
  FilesViewMode,
  LIBRARY_CATEGORIES,
  filterAndSortFiles,
  formatFileSize,
  getItemSessionIds,
  groupFilesByDate
} from './fileUtils'

const VIEW_MODE_STORAGE_KEY = 'winess:files-view-mode'

const SORT_OPTIONS: InlineSelectOption[] = [
  { value: 'recent', label: 'Mais recentes' },
  { value: 'name', label: 'Nome' },
  { value: 'size', label: 'Tamanho' }
]

export interface FilesViewProps {
  items: LibraryFileItem[]
  diskUsage?: LibraryDiskUsage | null
  sessions: ChatSession[]
  projects: Project[]
  sidebarFilter?: FilesSidebarFilter
  selectedFileId?: string | null
  onSelectFile?: (fileId: string | null) => void
  onChangeSidebarFilter?: (filter: FilesSidebarFilter) => void
  onRefresh?: () => Promise<void> | void
  onUpdateItem?: (payload: LibraryUpdatePayload) => Promise<LibraryFileItem>
  onRemoveItem?: (id: string) => Promise<void>
  onAttachInNewChat?: (item: LibraryFileItem, version?: number) => void
  onGoToSession?: (sessionId: string) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const FilesView: React.FC<FilesViewProps> = ({
  items,
  diskUsage = null,
  sessions,
  projects,
  sidebarFilter = { kind: 'all' },
  selectedFileId: controlledSelectedFileId,
  onSelectFile,
  onChangeSidebarFilter,
  onRefresh,
  onUpdateItem,
  onRemoveItem,
  onAttachInNewChat,
  onGoToSession,
  onToast
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [internalSelectedFileId, setInternalSelectedFileId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [originFilter, setOriginFilter] = useState<FilesOriginFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<LibraryFileCategory | 'all'>('all')
  const [sessionFilter, setSessionFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<FilesSortBy>('recent')
  const [isUploading, setIsUploading] = useState(false)
  const [viewMode, setViewMode] = useState<FilesViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)
      return saved === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })

  const selectedFileId =
    controlledSelectedFileId !== undefined ? controlledSelectedFileId : internalSelectedFileId

  const setSelectedFileId = (id: string | null): void => {
    if (onSelectFile) {
      onSelectFile(id)
    } else {
      setInternalSelectedFileId(id)
    }
  }

  // Live sourceStatus recalculation ("alterado" / "não encontrado"):
  // refresh when opening the Files screen, when focusing the window,
  // and whenever a file's detail panel is opened.
  const hasMountedRef = useRef(false)
  useEffect(() => {
    void onRefresh?.()
    hasMountedRef.current = true
  }, [onRefresh])

  useEffect(() => {
    if (!hasMountedRef.current) return
    if (selectedFileId) {
      void onRefresh?.()
    }
  }, [selectedFileId, onRefresh])

  useEffect(() => {
    const handleFocus = (): void => {
      void onRefresh?.()
    }
    const handleVisibilityChange = (): void => {
      if (!document.hidden) {
        void onRefresh?.()
      }
    }
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [onRefresh])

  // Keep originFilter aligned when sidebar switches directly between all/uploaded/ai
  useEffect(() => {
    if (sidebarFilter.kind === 'uploaded') {
      setOriginFilter('uploaded')
    } else if (sidebarFilter.kind === 'ai') {
      setOriginFilter('ai')
    } else if (sidebarFilter.kind === 'all') {
      setOriginFilter('all')
    }
  }, [sidebarFilter.kind])

  // Shortcut to focus & select search input (default Ctrl+K)
  const { settings: shortcutsSettings } = useShortcutsConfig()
  const searchShortcutText = useMemo(() => {
    const effective = resolveEffectiveAccelerator('chat.searchFiles', shortcutsSettings)
    return effective ? formatAcceleratorText(effective).replace(/\+/g, ' ') : null
  }, [shortcutsSettings])

  useShortcut('chat.searchFiles', (e) => {
    e.preventDefault()
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  })

  const sessionsById = useMemo(() => {
    const map = new Map<string, ChatSession>()
    for (const s of sessions) map.set(s.id, s)
    return map
  }, [sessions])

  const projectsById = useMemo(() => {
    const map = new Map<string, Project>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  // Sessions referenced by at least one library item
  const linkedSessions = useMemo(() => {
    const ids = new Set<string>()
    for (const item of items) {
      for (const sid of getItemSessionIds(item)) {
        ids.add(sid)
      }
    }
    return Array.from(ids)
      .map((id) => {
        const s = sessionsById.get(id)
        return {
          id,
          title: s?.title || `Conversa ${id.slice(0, 8)}`,
          updatedAt: s?.updatedAt || ''
        }
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  }, [items, sessionsById])

  const filteredItems = useMemo(() => {
    return filterAndSortFiles(items, {
      sidebarFilter,
      originFilter,
      categoryFilter,
      sessionId: sessionFilter,
      searchQuery,
      sortBy,
      sessionsById,
      projectsById
    })
  }, [
    items,
    sidebarFilter,
    originFilter,
    categoryFilter,
    sessionFilter,
    searchQuery,
    sortBy,
    sessionsById,
    projectsById
  ])

  const groupedSections = useMemo(() => {
    if (sortBy === 'recent') {
      return groupFilesByDate(filteredItems)
    }
    return [
      {
        key: sortBy,
        label: sortBy === 'name' ? 'Ordenados por nome' : 'Ordenados por tamanho',
        items: filteredItems
      }
    ]
  }, [filteredItems, sortBy])

  const selectedItem = useMemo(() => {
    if (!selectedFileId) return null
    return items.find((item) => item.id === selectedFileId) || null
  }, [items, selectedFileId])

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    originFilter !== 'all' ||
    categoryFilter !== 'all' ||
    sessionFilter !== 'all' ||
    sidebarFilter.kind !== 'all'

  const handleChangeViewMode = (mode: FilesViewMode): void => {
    setViewMode(mode)
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    } catch {
      // ignore
    }
  }

  const handleOriginPillClick = (next: FilesOriginFilter): void => {
    setOriginFilter(next)
    if (
      onChangeSidebarFilter &&
      (sidebarFilter.kind === 'all' ||
        sidebarFilter.kind === 'uploaded' ||
        sidebarFilter.kind === 'ai')
    ) {
      onChangeSidebarFilter({ kind: next })
    }
  }

  const handleClearFilters = (): void => {
    setSearchQuery('')
    setOriginFilter('all')
    setCategoryFilter('all')
    setSessionFilter('all')
    if (onChangeSidebarFilter && sidebarFilter.kind !== 'all') {
      onChangeSidebarFilter({ kind: 'all' })
    }
  }

  const handleUpdateItem = async (payload: LibraryUpdatePayload): Promise<LibraryFileItem> => {
    if (onUpdateItem) {
      return onUpdateItem(payload)
    }
    const updated = await window.winessAPI.libraryUpdate(payload)
    await onRefresh?.()
    return updated
  }

  const handleRemoveItem = async (id: string): Promise<void> => {
    if (onRemoveItem) {
      await onRemoveItem(id)
      return
    }
    await window.winessAPI.libraryRemove(id)
    await onRefresh?.()
  }

  const handleToggleFavorite = (item: LibraryFileItem): void => {
    void handleUpdateItem({ id: item.id, favorite: !item.favorite }).catch((err) => {
      onToast?.(
        err instanceof Error ? err.message : 'Erro ao atualizar favorito.',
        'error'
      )
    })
  }

  const handleOpenExternal = (item: LibraryFileItem, version?: number): void => {
    void window.winessAPI.libraryOpenExternal({ id: item.id, version }).then((res) => {
      if (!res.ok) {
        onToast?.(res.error || 'Não foi possível abrir o arquivo externamente.', 'error')
      }
    })
  }

  const handleUploadFiles = async (): Promise<void> => {
    if (isUploading) return
    try {
      setIsUploading(true)
      const projectMeta =
        sidebarFilter.kind === 'project' ? { projectId: sidebarFilter.projectId } : undefined
      const res = await window.winessAPI.libraryPickAndUpload(projectMeta)
      if (!res) return

      for (const errMsg of res.errors) {
        onToast?.(errMsg, 'error')
      }

      if (res.oversized.length > 0) {
        onToast?.(
          `Arquivo acima do limite de 50 MB: ${res.oversized.join(', ')}.`,
          'error'
        )
      }

      const uploadedCount = res.uploaded.length
      if (uploadedCount > 0) {
        await onRefresh?.()
        if (uploadedCount === 1) {
          setSelectedFileId(res.uploaded[0].id)
        }
        onToast?.(
          uploadedCount === 1
            ? '1 arquivo enviado para a biblioteca'
            : `${uploadedCount} arquivos enviados para a biblioteca`,
          'info'
        )
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Não foi possível selecionar arquivos.',
        'error'
      )
    } finally {
      setIsUploading(false)
    }
  }

  const activeScopeBadge = useMemo(() => {
    if (sidebarFilter.kind === 'favorites') return 'Favoritos'
    if (sidebarFilter.kind === 'project') {
      const proj = projectsById.get(sidebarFilter.projectId)
      return proj ? `Projeto: ${proj.name}` : 'Projeto'
    }
    return null
  }, [sidebarFilter, projectsById])

  const totalBytesUsed = useMemo(() => {
    if (diskUsage) return diskUsage.totalBytes
    return items.reduce((acc, item) => acc + (item.size || 0), 0)
  }, [diskUsage, items])

  return (
    <div className="flex-1 flex min-w-0 min-h-0 h-full bg-[var(--bg)]">
      {/* Main column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Header + Controls */}
        <div className="px-6 pt-5 pb-3.5 border-b border-[var(--line)] shrink-0 flex flex-col gap-3.5">
          {/* Top row: Title + Search + View toggle + Upload button */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--text)]">
                  Files
                </h1>
                {activeScopeBadge && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11.5px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 text-[var(--accent-text)]">
                    <span>{activeScopeBadge}</span>
                    {onChangeSidebarFilter && (
                      <button
                        type="button"
                        onClick={() => onChangeSidebarFilter({ kind: 'all' })}
                        aria-label="Limpar filtro da sidebar"
                        className="hover:opacity-80"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                )}
              </div>
              <p className="text-[12.5px] text-[var(--muted)] mt-0.5">
                Tudo que entrou ou saiu das suas conversas
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Search with Ctrl+K */}
              <div className="relative flex items-center w-[220px] sm:w-[250px]">
                <Search className="w-3.5 h-3.5 text-[var(--faint)] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar arquivos..."
                  aria-label="Buscar arquivos"
                  className="w-full h-[32px] pl-8 pr-14 rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)] transition-colors"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="absolute right-2 text-[var(--faint)] hover:text-[var(--text)] p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : searchShortcutText ? (
                  <kbd className="mono text-[10px] text-[var(--faint)] bg-[var(--raise)] border border-[var(--line)] px-1.5 py-0.5 rounded-[4px] absolute right-2 pointer-events-none">
                    {searchShortcutText}
                  </kbd>
                ) : null}
              </div>

              {/* Grid / List toggle */}
              <div
                role="group"
                aria-label="Modo de visualização"
                className="flex items-center p-0.5 rounded-[7px] bg-[var(--field)] border border-[var(--line)]"
              >
                <button
                  type="button"
                  onClick={() => handleChangeViewMode('grid')}
                  title="Visualização em grade"
                  aria-label="Visualização em grade"
                  aria-pressed={viewMode === 'grid'}
                  className={`w-[28px] h-[26px] rounded-[5px] grid place-items-center transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-[var(--sel)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeViewMode('list')}
                  title="Visualização em lista"
                  aria-label="Visualização em lista"
                  aria-pressed={viewMode === 'list'}
                  className={`w-[28px] h-[26px] rounded-[5px] grid place-items-center transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[var(--sel)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Upload button */}
              <button
                type="button"
                disabled={isUploading}
                onClick={() => void handleUploadFiles()}
                className="h-[32px] inline-flex items-center gap-1.5 px-3 rounded-[7px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-90 transition-opacity disabled:opacity-60 shrink-0"
              >
                {isUploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Enviar arquivo</span>
              </button>
            </div>
          </div>

          {/* Filter row: Origin pills, Category pills, Session select, Sort select */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {/* Origin filter */}
              <div
                role="group"
                aria-label="Filtrar por origem"
                className="flex items-center p-0.5 rounded-[7px] bg-[var(--field)] border border-[var(--line)]"
              >
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'uploaded', label: 'Enviados' },
                    { id: 'ai', label: 'Gerados por IA' }
                  ] as Array<{ id: FilesOriginFilter; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleOriginPillClick(opt.id)}
                    aria-pressed={originFilter === opt.id}
                    className={`px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium transition-colors ${
                      originFilter === opt.id
                        ? 'bg-[var(--sel)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Category pills */}
              <div
                role="group"
                aria-label="Filtrar por tipo"
                className="flex flex-wrap items-center gap-1"
              >
                {LIBRARY_CATEGORIES.map((cat) => {
                  const active = categoryFilter === cat
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(active ? 'all' : cat)}
                      aria-pressed={active}
                      className={`px-2 py-1 rounded-[6px] text-[11.5px] border transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 text-[var(--accent-text)]'
                          : 'bg-transparent border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Selects: Conversa & Ordenar */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--faint)]">
                <span>Conversa</span>
                <InlineSelect
                  value={sessionFilter}
                  options={[
                    { value: 'all', label: 'Todas' },
                    ...linkedSessions.map((s) => ({ value: s.id, label: s.title }))
                  ]}
                  onChange={setSessionFilter}
                  ariaLabel="Filtrar por conversa"
                  align="right"
                  className="max-w-[180px]"
                />
              </div>

              <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--faint)]">
                <span>Ordenar</span>
                <InlineSelect
                  value={sortBy}
                  options={SORT_OPTIONS}
                  onChange={(next) => setSortBy(next as FilesSortBy)}
                  ariaLabel="Ordenar arquivos"
                  align="right"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          {items.length === 0 ? (
            <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center px-4">
              <div className="w-12 h-12 rounded-[12px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center text-[var(--muted)] mb-3.5">
                <FolderOpen className="w-5 h-5" />
              </div>
              <h2 className="text-[15px] font-medium text-[var(--text)]">
                Nenhum arquivo ainda
              </h2>
              <p className="text-[12.5px] text-[var(--muted)] mt-1 max-w-[360px]">
                Arquivos enviados nas conversas e gerados pela IA aparecem aqui automaticamente.
              </p>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => void handleUploadFiles()}
                className="mt-4 h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-[7px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {isUploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Enviar arquivo</span>
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-[13.5px] font-medium text-[var(--text)]">
                Nenhum arquivo encontrado com os filtros atuais
              </p>
              <p className="text-[12px] text-[var(--muted)] mt-1">
                Tente ajustar a busca ou limpar os filtros selecionados.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="mt-3.5 px-3 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {groupedSections.map((group) => (
                <section key={group.key} className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11.5px] font-medium text-[var(--faint)] uppercase tracking-wider">
                      {group.label}
                    </h2>
                    <span className="mono text-[11px] text-[var(--faint)]">
                      {group.items.length}
                    </span>
                  </div>

                  {viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {group.items.map((item) => (
                        <FileCard
                          key={item.id}
                          item={item}
                          viewMode="grid"
                          isSelected={selectedItem?.id === item.id}
                          sessionTitle={
                            item.sessionId ? sessionsById.get(item.sessionId)?.title : undefined
                          }
                          projectName={
                            item.projectId ? projectsById.get(item.projectId)?.name : undefined
                          }
                          onSelect={(it) => setSelectedFileId(it.id)}
                          onToggleFavorite={handleToggleFavorite}
                          onOpenExternal={handleOpenExternal}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-[8px] border border-[var(--line)] bg-[var(--panel)] overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--line)] text-[11px] font-medium text-[var(--faint)]">
                            <th className="py-2 pl-3 pr-3 font-medium">Nome</th>
                            <th className="py-2 px-3 font-medium">Origem</th>
                            <th className="py-2 px-3 font-medium">Fonte</th>
                            <th className="py-2 px-3 font-medium">Tipo</th>
                            <th className="py-2 px-3 font-medium text-right">Tamanho</th>
                            <th className="py-2 px-3 font-medium text-right">Data</th>
                            <th className="py-2 pl-1 pr-2.5 w-[38px]" aria-label="Favorito" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]">
                          {group.items.map((item) => (
                            <FileCard
                              key={item.id}
                              item={item}
                              viewMode="list"
                              isSelected={selectedItem?.id === item.id}
                              sessionTitle={
                                item.sessionId
                                  ? sessionsById.get(item.sessionId)?.title
                                  : undefined
                              }
                              projectName={
                                item.projectId
                                  ? projectsById.get(item.projectId)?.name
                                  : undefined
                              }
                              onSelect={(it) => setSelectedFileId(it.id)}
                              onToggleFavorite={handleToggleFavorite}
                              onOpenExternal={handleOpenExternal}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Disk Usage Footer */}
        <footer className="px-6 py-2.5 border-t border-[var(--line)] bg-[var(--panel)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--faint)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              <span className="mono text-[var(--muted)]">{formatFileSize(totalBytesUsed)}</span>{' '}
              usados · Biblioteca local <span className="mono">~/.winess/library</span>
            </span>
          </div>
          <span className="mono text-[11px] shrink-0">
            {items.length} {items.length === 1 ? 'arquivo' : 'arquivos'}
          </span>
        </footer>
      </div>

      {/* Right Detail Panel */}
      {selectedItem && (
        <FileDetailPanel
          item={selectedItem}
          session={selectedItem.sessionId ? sessionsById.get(selectedItem.sessionId) || null : null}
          sessionsById={sessionsById}
          onClose={() => setSelectedFileId(null)}
          onUpdateItem={handleUpdateItem}
          onRemoveItem={handleRemoveItem}
          onAttachInNewChat={onAttachInNewChat}
          onGoToSession={onGoToSession}
          onToast={onToast}
        />
      )}
    </div>
  )
}
