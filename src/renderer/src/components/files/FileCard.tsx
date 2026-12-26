import React from 'react'
import {
  AlertTriangle,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Star
} from 'lucide-react'
import { LibraryFileCategory, LibraryFileItem } from '../../types'
import { FilePreview } from './FilePreview'
import {
  FilesViewMode,
  formatFileSize,
  formatShortDate,
  getCategorySingularLabel,
  getFileExtensionBadge,
  getLatestVersion,
  getOriginLabel
} from './fileUtils'

function getCategoryIcon(category: LibraryFileCategory): React.ReactNode {
  switch (category) {
    case 'image':
      return <FileImage className="w-4 h-4 text-[var(--muted)] shrink-0" />
    case 'code':
      return <FileCode2 className="w-4 h-4 text-[var(--muted)] shrink-0" />
    case 'document':
      return <FileText className="w-4 h-4 text-[var(--muted)] shrink-0" />
    case 'spreadsheet':
      return <FileSpreadsheet className="w-4 h-4 text-[var(--muted)] shrink-0" />
    case 'audio':
      return <FileAudio className="w-4 h-4 text-[var(--muted)] shrink-0" />
    default:
      return <File className="w-4 h-4 text-[var(--muted)] shrink-0" />
  }
}

export interface FileCardProps {
  item: LibraryFileItem
  viewMode: FilesViewMode
  isSelected?: boolean
  sessionTitle?: string
  projectName?: string
  onSelect: (item: LibraryFileItem) => void
  onToggleFavorite: (item: LibraryFileItem) => void
  onOpenExternal?: (item: LibraryFileItem, version?: number) => void
}

export const FileCard: React.FC<FileCardProps> = ({
  item,
  viewMode,
  isSelected = false,
  sessionTitle,
  projectName,
  onSelect,
  onToggleFavorite,
  onOpenExternal
}) => {
  const latestVersion = getLatestVersion(item)
  const versionCount = item.versions?.length || 1
  const extBadge = getFileExtensionBadge(item)
  const originLabel = getOriginLabel(item.origin)
  const statusWarning =
    item.sourceStatus === 'modified'
      ? 'Arquivo alterado desde a geração'
      : item.sourceStatus === 'missing'
        ? 'Arquivo não encontrado'
        : null

  const handleFavoriteClick = (e: React.MouseEvent): void => {
    e.stopPropagation()
    onToggleFavorite(item)
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(item)
    }
  }

  if (viewMode === 'list') {
    const sourceLabel = [projectName, sessionTitle].filter(Boolean).join(' · ') || '—'
    const rowBgClass = isSelected
      ? 'bg-[var(--sel)]'
      : statusWarning
        ? 'bg-amber-500/[0.08] hover:bg-amber-500/[0.12]'
        : 'hover:bg-[var(--hover)]'

    return (
      <tr
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item)}
        onKeyDown={handleKeyDown}
        aria-selected={isSelected}
        className={`group transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${rowBgClass}`}
      >
        {/* Nome */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 pl-3 pr-3 max-w-[320px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-[6px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center shrink-0">
              {getCategoryIcon(item.category)}
            </div>
            <div className="min-w-0 flex items-center gap-2 flex-1">
              <span
                className="text-[13px] font-medium text-[var(--text)] truncate"
                title={item.name}
              >
                {item.name}
              </span>
              {versionCount > 1 && latestVersion && (
                <span className="mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)] shrink-0">
                  v{latestVersion.version}
                </span>
              )}
              {statusWarning && (
                <span
                  title={statusWarning}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-[10.5px] text-[var(--amber)] shrink-0"
                >
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span className="hidden xl:inline truncate max-w-[160px]">
                    {item.sourceStatus === 'modified' ? 'Alterado' : 'Não encontrado'}
                  </span>
                </span>
              )}
            </div>
          </div>
        </td>

        {/* Origem */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 px-3 whitespace-nowrap">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[11px] bg-[var(--raise)] ${
              item.origin === 'ai' ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
            }`}
          >
            {item.origin === 'ai' && (
              <span aria-hidden="true" className="leading-none">
                ✦
              </span>
            )}
            <span>{originLabel}</span>
          </span>
        </td>

        {/* Fonte */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 px-3 max-w-[220px]">
          <span
            className="block text-[12px] text-[var(--muted)] truncate"
            title={sourceLabel !== '—' ? sourceLabel : undefined}
          >
            {sourceLabel}
          </span>
        </td>

        {/* Tipo */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 px-3 whitespace-nowrap">
          <span className="mono text-[11px] text-[var(--faint)]">{extBadge}</span>
        </td>

        {/* Tamanho */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 px-3 whitespace-nowrap text-right">
          <span className="mono text-[11.5px] text-[var(--muted)]">
            {formatFileSize(item.size)}
          </span>
        </td>

        {/* Data */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 px-3 whitespace-nowrap text-right">
          <span className="text-[11.5px] text-[var(--faint)]">
            {formatShortDate(item.updatedAt || item.createdAt)}
          </span>
        </td>

        {/* Favorito */}
        <td className="py-2.5 [[data-density=compact]_&]:py-1.5 pl-1 pr-2.5 w-[38px] text-right">
          <button
            type="button"
            onClick={handleFavoriteClick}
            title={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-label={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-pressed={item.favorite}
            className={`w-7 h-7 rounded-[6px] inline-grid place-items-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              item.favorite
                ? 'text-[var(--amber)] hover:bg-[var(--hover)]'
                : 'text-[var(--faint)] opacity-60 group-hover:opacity-100 hover:text-[var(--text)] hover:bg-[var(--hover)]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${item.favorite ? 'fill-current' : ''}`} />
          </button>
        </td>
      </tr>
    )
  }

  // Grid mode
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={handleKeyDown}
      aria-selected={isSelected}
      className={`group flex flex-col rounded-[10px] border overflow-hidden transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        isSelected
          ? 'bg-[var(--sel)] border-[var(--accent)]/70'
          : 'bg-[var(--panel)] border-[var(--line)] hover:border-[var(--fieldline)] hover:bg-[var(--raise)]/60'
      }`}
    >
      {/* Preview area */}
      <div className="relative h-[132px] w-full border-b border-[var(--line)] overflow-hidden">
        <FilePreview item={item} mode="card" onOpenExternal={onOpenExternal} />

        {/* Favorite star button */}
        <button
          type="button"
          onClick={handleFavoriteClick}
          title={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
          aria-label={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
          aria-pressed={item.favorite}
          className={`absolute top-2 right-2 w-7 h-7 rounded-[6px] grid place-items-center border transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
            item.favorite
              ? 'bg-[var(--bg)]/90 border-[var(--line)] text-[var(--amber)] opacity-100'
              : 'bg-[var(--bg)]/85 border-[var(--line)] text-[var(--muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--text)]'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${item.favorite ? 'fill-current' : ''}`} />
        </button>

        {/* Version badge */}
        {versionCount > 1 && latestVersion && (
          <span className="absolute bottom-2 right-2 mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg)]/90 border border-[var(--line)] text-[var(--muted)]">
            v{latestVersion.version}
          </span>
        )}
      </div>

      {/* Metadata */}
      <div className="p-2.5 flex flex-col gap-1.5 flex-1">
        <div className="flex items-start justify-between gap-1.5 min-w-0">
          <span
            className="text-[12.5px] font-medium text-[var(--text)] truncate"
            title={item.name}
          >
            {item.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] flex-wrap">
          <span className="mono text-[10.5px] px-1.5 py-0.25 rounded bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)]">
            {extBadge}
          </span>
          <span className="text-[var(--faint)]">·</span>
          <span className="truncate">{getCategorySingularLabel(item.category)}</span>
          <span className="ml-auto mono text-[11px] text-[var(--faint)] shrink-0">
            {formatFileSize(item.size)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] bg-[var(--raise)] ${
              item.origin === 'ai' ? 'text-[var(--accent-text)]' : 'text-[var(--muted)]'
            }`}
          >
            {item.origin === 'ai' && (
              <span aria-hidden="true" className="leading-none">
                ✦
              </span>
            )}
            <span>{originLabel}</span>
          </span>

          <span className="text-[10.5px] text-[var(--faint)] shrink-0">
            {formatShortDate(item.updatedAt || item.createdAt)}
          </span>
        </div>

        {statusWarning && (
          <div className="mt-0.5 flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-amber-500/10 border border-amber-500/25 text-[11px] text-[var(--amber)]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate" title={statusWarning}>
              {statusWarning}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
