import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  FolderOpen,
  History,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Star,
  Tag,
  Trash2,
  X
} from 'lucide-react'
import {
  ChatSession,
  LibraryFileItem,
  LibraryUpdatePayload
} from '../../types'
import { ToastVariant } from '../Toast'
import { FilePreview, invalidateFilePreviewCache } from './FilePreview'
import {
  formatDateTime,
  formatFileModelDisplay,
  formatFileSize,
  formatShortDate,
  getCategorySingularLabel,
  getItemSessionIds,
  getLatestVersion,
  getOriginLabel
} from './fileUtils'

export interface FileDetailPanelProps {
  item: LibraryFileItem
  session?: ChatSession | null
  sessionsById?: Map<string, ChatSession>
  onClose: () => void
  onUpdateItem: (payload: LibraryUpdatePayload) => Promise<LibraryFileItem>
  onRemoveItem: (id: string) => Promise<void>
  onAttachInNewChat?: (item: LibraryFileItem, version?: number) => void
  onGoToSession?: (sessionId: string) => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const FileDetailPanel: React.FC<FileDetailPanelProps> = ({
  item,
  session,
  sessionsById,
  onClose,
  onUpdateItem,
  onRemoveItem,
  onAttachInNewChat,
  onGoToSession,
  onToast
}) => {
  const latestVersion = useMemo(() => getLatestVersion(item), [item])
  const [selectedVersionNumber, setSelectedVersionNumber] = useState<number | undefined>(
    latestVersion?.version
  )
  const [tagInput, setTagInput] = useState('')
  const [isSavingTag, setIsSavingTag] = useState(false)
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)

  // Reset selected version and modal state when switching items
  useEffect(() => {
    setSelectedVersionNumber(latestVersion?.version)
    setTagInput('')
    setConfirmRemoveOpen(false)
  }, [item.id, latestVersion?.version])

  const sortedVersions = useMemo(() => {
    return [...(item.versions || [])].sort((a, b) => b.version - a.version)
  }, [item.versions])

  const activeVersion = useMemo(() => {
    if (selectedVersionNumber !== undefined) {
      const found = item.versions?.find((v) => v.version === selectedVersionNumber)
      if (found) return found
    }
    return latestVersion
  }, [item.versions, selectedVersionNumber, latestVersion])

  const isViewingOlderVersion =
    latestVersion !== undefined &&
    activeVersion !== undefined &&
    activeVersion.version !== latestVersion.version

  const statusWarning =
    item.sourceStatus === 'modified'
      ? 'Arquivo alterado desde a geração'
      : item.sourceStatus === 'missing'
        ? 'Arquivo não encontrado'
        : null

  const displayPath = item.originalPath || activeVersion?.storedPath || '—'
  const effectiveCli = activeVersion?.cli || item.cli
  const effectiveModel = activeVersion?.model || item.model
  const modelDisplay = formatFileModelDisplay(effectiveModel, effectiveCli, item.origin) || '—'

  const typeDisplay = item.extension
    ? `${getCategorySingularLabel(item.category)} (${item.extension})`
    : `${getCategorySingularLabel(item.category)} (${item.mimeType || 'desconhecido'})`

  const handleToggleFavorite = async (): Promise<void> => {
    try {
      await onUpdateItem({ id: item.id, favorite: !item.favorite })
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Erro ao atualizar favorito.',
        'error'
      )
    }
  }

  const handleAddTag = async (): Promise<void> => {
    const clean = tagInput.trim()
    if (!clean || isSavingTag) return
    const existing = item.tags || []
    if (existing.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTagInput('')
      return
    }
    setIsSavingTag(true)
    try {
      await onUpdateItem({ id: item.id, tags: [...existing, clean] })
      setTagInput('')
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Erro ao adicionar tag.',
        'error'
      )
    } finally {
      setIsSavingTag(false)
    }
  }

  const handleRemoveTag = async (tagToRemove: string): Promise<void> => {
    const nextTags = (item.tags || []).filter((t) => t !== tagToRemove)
    try {
      await onUpdateItem({ id: item.id, tags: nextTags })
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Erro ao remover tag.',
        'error'
      )
    }
  }

  const handleOpenExternal = async (versionNum?: number): Promise<void> => {
    const res = await window.winessAPI.libraryOpenExternal({
      id: item.id,
      version: versionNum ?? activeVersion?.version
    })
    if (!res.ok) {
      onToast?.(res.error || 'Não foi possível abrir o arquivo externamente.', 'error')
    }
  }

  const handleShowInFolder = async (): Promise<void> => {
    const res = await window.winessAPI.libraryShowInFolder({
      id: item.id,
      version: activeVersion?.version
    })
    if (!res.ok) {
      onToast?.(res.error || 'Não foi possível mostrar o arquivo na pasta.', 'error')
    }
  }

  const handleCopyPath = async (): Promise<void> => {
    const pathToCopy = item.originalPath || activeVersion?.storedPath
    if (!pathToCopy) {
      onToast?.('Caminho indisponível para este arquivo.', 'warning')
      return
    }
    try {
      await navigator.clipboard.writeText(pathToCopy)
      onToast?.('Caminho copiado para a área de transferência', 'info')
    } catch {
      onToast?.('Não foi possível copiar o caminho.', 'error')
    }
  }

  const handleSelectVersionPreview = (versionNum: number, notifyRestore = false): void => {
    setSelectedVersionNumber(versionNum)
    if (notifyRestore) {
      onToast?.(
        `Prévia restaurada para v${versionNum} (nenhum arquivo do projeto foi alterado)`,
        'info'
      )
    }
  }

  const handleConfirmRemove = async (): Promise<void> => {
    if (isRemoving) return
    setIsRemoving(true)
    try {
      invalidateFilePreviewCache(item.id)
      await onRemoveItem(item.id)
      setConfirmRemoveOpen(false)
      onToast?.(`"${item.name}" removido da biblioteca`, 'info')
      onClose()
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Erro ao remover arquivo da biblioteca.',
        'error'
      )
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <>
      <aside
        aria-label="Detalhes do arquivo"
        className="w-[370px] xl:w-[410px] shrink-0 h-full min-h-0 border-l border-[var(--line)] bg-[var(--panel)] flex flex-col"
      >
        {/* Top bar */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--line)] shrink-0">
          <div className="min-w-0 flex-1">
            <h2
              className="text-[13.5px] font-semibold text-[var(--text)] truncate"
              title={item.name}
            >
              {item.name}
            </h2>
            <p className="text-[11px] text-[var(--faint)] truncate">
              {getOriginLabel(item.origin)}
              {activeVersion ? ` · v${activeVersion.version}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleFavorite()}
            title={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-label={item.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-pressed={item.favorite}
            className={`w-7 h-7 rounded-[7px] grid place-items-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
              item.favorite
                ? 'text-[var(--amber)] bg-[var(--raise)]'
                : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
            }`}
          >
            <Star className={`w-4 h-4 ${item.favorite ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Fechar painel"
            aria-label="Fechar painel"
            className="w-7 h-7 rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 flex flex-col gap-4">
          {/* Amber sourceStatus warning */}
          {statusWarning && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[12px] text-[var(--amber)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-medium">{statusWarning}</div>
                <div className="text-[11px] text-[var(--amber-text)] opacity-80 mt-0.5">
                  A prévia abaixo exibe o snapshot salvo na biblioteca local.
                </div>
              </div>
            </div>
          )}

          {/* Older version banner */}
          {isViewingOlderVersion && activeVersion && latestVersion && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--accent)]/25 text-[11.5px] text-[var(--accent-text)]">
              <span>Prévia da versão v{activeVersion.version}</span>
              <button
                type="button"
                onClick={() => handleSelectVersionPreview(latestVersion.version)}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:opacity-80"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Voltar à v{latestVersion.version}</span>
              </button>
            </div>
          )}

          {/* Preview */}
          <FilePreview
            item={item}
            version={activeVersion?.version}
            mode="detail"
            onOpenExternal={(_it, ver) => void handleOpenExternal(ver)}
          />

          {/* Actions */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void handleOpenExternal()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--accent)] text-white hover:opacity-90 transition-opacity"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Abrir</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShowInFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[var(--muted)]" />
              <span>Mostrar na pasta</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPath()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
            >
              <Copy className="w-3.5 h-3.5 text-[var(--muted)]" />
              <span>Copiar caminho</span>
            </button>

            {onAttachInNewChat && (
              <button
                type="button"
                onClick={() => onAttachInNewChat(item, activeVersion?.version)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
              >
                <Paperclip className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Anexar em novo chat</span>
              </button>
            )}

            {item.sessionId && onGoToSession && (
              <button
                type="button"
                onClick={() => onGoToSession(item.sessionId!)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Ir para a conversa</span>
              </button>
            )}
          </div>

          {/* Properties */}
          <section className="flex flex-col gap-2 pt-1 border-t border-[var(--line)]">
            <h3 className="text-[11px] font-medium uppercase tracking-wider text-[var(--faint)]">
              Propriedades
            </h3>

            <dl className="grid grid-cols-[88px_1fr] gap-y-2 gap-x-2 text-[12px]">
              <dt className="text-[var(--faint)]">Nome</dt>
              <dd className="text-[var(--text)] break-words min-w-0">{item.name}</dd>

              <dt className="text-[var(--faint)]">Tipo</dt>
              <dd className="text-[var(--text)] min-w-0">{typeDisplay}</dd>

              <dt className="text-[var(--faint)]">Tamanho</dt>
              <dd className="mono text-[var(--text)]">
                {formatFileSize(activeVersion?.size ?? item.size)}
              </dd>

              <dt className="text-[var(--faint)]">Data</dt>
              <dd className="text-[var(--text)]">
                {formatDateTime(activeVersion?.createdAt ?? item.updatedAt ?? item.createdAt)}
              </dd>

              <dt className="text-[var(--faint)]">Origem</dt>
              <dd className="text-[var(--text)]">{getOriginLabel(item.origin)}</dd>

              <dt className="text-[var(--faint)]">
                {getItemSessionIds(item).length > 1 ? 'Conversas' : 'Conversa'}
              </dt>
              <dd className="min-w-0 flex flex-col gap-0.5">
                {(() => {
                  const sids = getItemSessionIds(item)
                  if (sids.length === 0) {
                    return <span className="text-[var(--muted)]">{session?.title || '—'}</span>
                  }
                  return sids.map((sid) => {
                    const resolved =
                      sessionsById?.get(sid) || (session?.id === sid ? session : undefined)
                    const label = resolved?.title || 'Abrir conversa'
                    if (onGoToSession) {
                      return (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => onGoToSession(sid)}
                          className="text-left text-[var(--accent-text)] hover:underline truncate max-w-full block"
                          title={resolved?.title || sid}
                        >
                          {label}
                        </button>
                      )
                    }
                    return (
                      <span key={sid} className="text-[var(--muted)] truncate">
                        {resolved?.title || sid}
                      </span>
                    )
                  })
                })()}
              </dd>

              <dt className="text-[var(--faint)]">Modelo</dt>
              <dd className="mono text-[11.5px] text-[var(--text)] break-words min-w-0">
                {modelDisplay}
              </dd>

              <dt className="text-[var(--faint)]">Caminho</dt>
              <dd
                className="mono text-[11px] text-[var(--muted)] break-all min-w-0 select-all"
                title={displayPath}
              >
                {displayPath}
              </dd>
            </dl>
          </section>

          {/* Tags */}
          <section className="flex flex-col gap-2 pt-3 border-t border-[var(--line)]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--faint)]">
              <Tag className="w-3 h-3" />
              <span>Tags</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(item.tags || []).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11.5px] bg-[var(--raise)] border border-[var(--line)] text-[var(--text)]"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveTag(tag)}
                    aria-label={`Remover tag ${tag}`}
                    className="text-[var(--faint)] hover:text-[var(--text)] transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}

              <input
                type="text"
                value={tagInput}
                disabled={isSavingTag}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleAddTag()
                  }
                }}
                placeholder="Adicionar tag (Enter)..."
                aria-label="Adicionar tag"
                className="min-w-[130px] flex-1 bg-[var(--field)] border border-[var(--fieldline)] rounded-[6px] px-2 py-1 text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </section>

          {/* Versions */}
          <section className="flex flex-col gap-2 pt-3 border-t border-[var(--line)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--faint)]">
                <History className="w-3 h-3" />
                <span>Versões ({sortedVersions.length})</span>
              </div>
              <span className="text-[10.5px] text-[var(--faint)]">Somente prévia</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {sortedVersions.map((ver) => {
                const isSelectedVer = activeVersion?.version === ver.version
                const isLatestVer = latestVersion?.version === ver.version
                const verModel = formatFileModelDisplay(ver.model, ver.cli, item.origin)

                return (
                  <div
                    key={ver.version}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectVersionPreview(ver.version)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSelectVersionPreview(ver.version)
                      }
                    }}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-[7px] border transition-colors cursor-pointer ${
                      isSelectedVer
                        ? 'bg-[var(--sel)] border-[var(--accent)]/60'
                        : 'bg-[var(--bg)]/50 border-[var(--line)] hover:bg-[var(--hover)]'
                    }`}
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="mono text-[12px] font-medium text-[var(--text)]">
                          v{ver.version}
                        </span>
                        {isLatestVer && (
                          <span className="text-[10px] px-1.5 py-0.25 rounded bg-[var(--raise)] border border-[var(--line)] text-[var(--muted)]">
                            Mais recente
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--faint)] flex items-center gap-1.5 flex-wrap">
                        <span>{formatShortDate(ver.createdAt)}</span>
                        <span>·</span>
                        <span className="mono">{formatFileSize(ver.size)}</span>
                        {verModel && (
                          <>
                            <span>·</span>
                            <span className="mono truncate max-w-[140px]" title={verModel}>
                              {verModel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSelectVersionPreview(ver.version, !isSelectedVer)
                      }}
                      className={`px-2 py-1 rounded-[6px] text-[11px] border shrink-0 transition-colors ${
                        isSelectedVer
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/30 text-[var(--accent-text)]'
                          : 'bg-[var(--raise)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      Ver prévia
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        </div>

        {/* Danger Footer */}
        <div className="px-4 py-3 border-t border-[var(--line)] shrink-0">
          <button
            type="button"
            onClick={() => setConfirmRemoveOpen(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[7px] text-[12px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red)]/25 hover:bg-[var(--red)]/20 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remover da biblioteca</span>
          </button>
        </div>
      </aside>

      {/* Confirmation modal */}
      {confirmRemoveOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-library-item-title"
          className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4"
          onClick={() => !isRemoving && setConfirmRemoveOpen(false)}
        >
          <div
            className="w-full max-w-[400px] rounded-[10px] bg-[var(--panel)] border border-[var(--line)] p-5 flex flex-col gap-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <h3
                id="remove-library-item-title"
                className="text-[14px] font-semibold text-[var(--text)]"
              >
                Remover da biblioteca?
              </h3>
              <button
                type="button"
                disabled={isRemoving}
                onClick={() => setConfirmRemoveOpen(false)}
                aria-label="Fechar"
                className="w-6 h-6 rounded-[5px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-[12.5px] text-[var(--muted)] leading-relaxed flex flex-col gap-1.5">
              <p>
                O registro e os snapshots de{' '}
                <span className="text-[var(--text)] font-medium break-all">{item.name}</span> serão
                removidos da biblioteca local.
              </p>
              <p className="text-[var(--text)] font-medium">
                O arquivo original do projeto não é apagado.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isRemoving}
                onClick={() => setConfirmRemoveOpen(false)}
                className="px-3 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isRemoving}
                onClick={() => void handleConfirmRemove()}
                className="px-3 py-1.5 rounded-[7px] text-[12px] font-medium bg-[var(--red)] text-white hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {isRemoving ? 'Removendo...' : 'Remover da biblioteca'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
