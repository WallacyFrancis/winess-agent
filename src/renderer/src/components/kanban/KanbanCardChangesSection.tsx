import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, FolderOpen, GitBranch, RefreshCw } from 'lucide-react'
import type {
  KanbanCard,
  KanbanCardChangesSummary,
  KanbanChangedFileEntry,
  KanbanFileChangeStatus,
  KanbanFileDiffResult,
  Project
} from '../../types'

interface KanbanCardChangesSectionProps {
  project: Project
  card: KanbanCard
}

const STATUS_BADGE: Record<
  KanbanFileChangeStatus,
  { letter: string; label: string; className: string }
> = {
  added: {
    letter: 'A',
    label: 'Adicionado',
    className: 'bg-[var(--green-soft)] text-[var(--green-text)] border-[var(--green-line)]'
  },
  modified: {
    letter: 'M',
    label: 'Modificado',
    className: 'bg-[var(--amber-soft)] text-[var(--amber-text)] border-[var(--amber-line)]'
  },
  deleted: {
    letter: 'D',
    label: 'Removido',
    className: 'bg-[var(--red-soft)] text-[var(--red-text)] border-[var(--red-line)]'
  },
  renamed: {
    letter: 'R',
    label: 'Renomeado',
    className: 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent-line)]'
  }
}

function splitFilePath(relPath: string): { fileName: string; dirName: string } {
  const idx = relPath.lastIndexOf('/')
  if (idx === -1) {
    return { fileName: relPath, dirName: '' }
  }
  return {
    fileName: relPath.slice(idx + 1),
    dirName: relPath.slice(0, idx)
  }
}

function renderDiffLines(diffText: string): React.ReactNode {
  const lines = diffText.split('\n')
  return lines.map((line, idx) => {
    let lineClass = 'text-[var(--muted)]'
    if (line.startsWith('@@')) {
      lineClass = 'bg-[var(--accent-tint)] text-[var(--accent-text)]'
    } else if (line.startsWith('+') && !line.startsWith('+++')) {
      lineClass = 'bg-[var(--green-soft)] text-[var(--green-text)]'
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      lineClass = 'bg-[var(--red-soft)] text-[var(--red-text)]'
    }
    return (
      <div key={idx} className={`px-[10px] py-[1px] whitespace-pre leading-[1.45] ${lineClass}`}>
        {line || ' '}
      </div>
    )
  })
}

export const KanbanCardChangesSection: React.FC<KanbanCardChangesSectionProps> = ({
  project,
  card
}) => {
  const [summary, setSummary] = useState<KanbanCardChangesSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [expandedPath, setExpandedPath] = useState<string | null>(null)
  const [diffByPath, setDiffByPath] = useState<Record<string, KanbanFileDiffResult>>({})
  const [loadingDiffPath, setLoadingDiffPath] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const loadSummary = useCallback(async () => {
    setLoading(true)
    setActionError(null)
    try {
      const res = await window.winessAPI.kanbanChanges.get({
        projectId: project.id,
        cardId: card.id
      })
      setSummary(res)
    } catch {
      // Falha silenciosa ao recarregar resumo
    } finally {
      setLoading(false)
    }
  }, [project.id, card.id])

  useEffect(() => {
    setExpandedPath(null)
    setDiffByPath({})
    setActionError(null)
    void loadSummary()
  }, [loadSummary])

  useEffect(() => {
    const unsubscribe = window.winessAPI.kanbanChanges.onUpdated((updated) => {
      if (updated.projectId === project.id && updated.cardId === card.id) {
        setSummary(updated)
        setDiffByPath({})
      }
    })
    return unsubscribe
  }, [project.id, card.id])

  const totals = useMemo(() => {
    if (!summary || summary.files.length === 0) return { additions: 0, deletions: 0, hasStats: false }
    let additions = 0
    let deletions = 0
    let hasStats = false
    for (const file of summary.files) {
      if (typeof file.additions === 'number') {
        additions += file.additions
        hasStats = true
      }
      if (typeof file.deletions === 'number') {
        deletions += file.deletions
        hasStats = true
      }
    }
    return { additions, deletions, hasStats }
  }, [summary])

  const handleToggleFile = async (entry: KanbanChangedFileEntry): Promise<void> => {
    const nextPath = expandedPath === entry.path ? null : entry.path
    setExpandedPath(nextPath)
    setActionError(null)
    if (!nextPath || diffByPath[nextPath]) return

    setLoadingDiffPath(nextPath)
    try {
      const res = await window.winessAPI.kanbanChanges.getDiff({
        projectId: project.id,
        cardId: card.id,
        relativePath: nextPath
      })
      setDiffByPath((prev) => ({ ...prev, [nextPath]: res }))
    } catch (err) {
      setDiffByPath((prev) => ({
        ...prev,
        [nextPath]: {
          ok: false,
          kind: 'unavailable',
          relativePath: nextPath,
          message: err instanceof Error ? err.message : 'Não foi possível carregar o diff.'
        }
      }))
    } finally {
      setLoadingDiffPath((curr) => (curr === nextPath ? null : curr))
    }
  }

  const handleOpenEditor = async (
    e: React.MouseEvent,
    entry: KanbanChangedFileEntry
  ): Promise<void> => {
    e.stopPropagation()
    setActionError(null)
    try {
      const res = await window.winessAPI.kanbanChanges.openEditor({
        projectId: project.id,
        cardId: card.id,
        relativePath: entry.path
      })
      if (!res.ok) {
        setActionError(res.error || 'Não foi possível abrir o arquivo no editor.')
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao abrir no editor.')
    }
  }

  const handleShowInFolder = async (
    e: React.MouseEvent,
    entry: KanbanChangedFileEntry
  ): Promise<void> => {
    e.stopPropagation()
    setActionError(null)
    try {
      const res = await window.winessAPI.kanbanChanges.showInFolder({
        projectId: project.id,
        cardId: card.id,
        relativePath: entry.path
      })
      if (!res.ok) {
        setActionError(res.error || 'Não foi possível abrir a pasta do arquivo.')
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao mostrar na pasta.')
    }
  }

  const files = summary?.files || []
  const isRunning = card.agentStatus === 'running'
  const fileCountLabel = files.length === 1 ? '1 arquivo' : `${files.length} arquivos`

  return (
    <div className="border-t border-[var(--line)] pt-[11px] pb-[9px]">
      <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[7px]">
        <span>Mudanças</span>
        {files.length > 0 && (
          <span className="text-[11px] text-[var(--muted)] font-normal">{fileCountLabel}</span>
        )}
        {totals.hasStats && (
          <span className="inline-flex items-center gap-[5px] font-mono text-[11px] font-normal">
            <span className="text-[var(--green-text)]">+{totals.additions}</span>
            <span className="text-[var(--red-text)]">-{totals.deletions}</span>
          </span>
        )}
        {summary?.mode === 'fs' && (
          <span
            className="text-[10.5px] px-[7px] py-[1px] rounded-full border border-[var(--line)] text-[var(--faint)] font-normal"
            title="Sem Git · comparação de arquivos"
          >
            sem Git
          </span>
        )}
        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          title="Recarregar alterações"
          className="ml-auto p-[3px] rounded-[5px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-[12px] h-[12px] ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {isRunning && (
        <div className="mb-[8px] px-[10px] py-[8px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] flex items-center gap-[8px] text-[12px] text-[var(--muted)]">
          <span className="kanban-live-dot shrink-0" />
          <span>Rastreando alterações desta execução…</span>
        </div>
      )}

      {actionError && (
        <div className="mb-[7px] text-[11.5px] text-[var(--red-text)]">{actionError}</div>
      )}

      {summary?.notice && (
        <div className="mb-[7px] text-[11.5px] text-[var(--amber-text)]">{summary.notice}</div>
      )}

      {files.length === 0 ? (
        !isRunning && (
          <div className="flex items-center gap-[10px] p-[12px] rounded-[8px] border border-dashed border-[var(--fieldline)] text-[var(--faint)] text-[12px]">
            <GitBranch className="w-[15px] h-[15px] shrink-0" />
            <span>
              {project.missing
                ? 'Pasta do projeto não encontrada.'
                : summary
                  ? 'Nenhum arquivo alterado pelo agente nesta execução.'
                  : 'Execute a tarefa com um agente para listar os arquivos alterados.'}
            </span>
          </div>
        )
      ) : (
        <div className="rounded-[8px] border border-[var(--line)] bg-[var(--raise)] divide-y divide-[var(--line)] overflow-hidden">
          {files.map((entry) => {
            const badge = STATUS_BADGE[entry.status]
            const { fileName, dirName } = splitFilePath(entry.path)
            const isExpanded = expandedPath === entry.path
            const diffRes = diffByPath[entry.path]
            const isLoadingDiff = loadingDiffPath === entry.path
            const disableEditor =
              entry.status === 'deleted' || Boolean(entry.binary) || Boolean(project.missing)

            return (
              <div key={entry.path}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleToggleFile(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      void handleToggleFile(entry)
                    }
                  }}
                  className="flex items-center gap-[8px] px-[10px] py-[7px] hover:bg-[var(--hover)] transition-colors cursor-pointer select-none"
                >
                  <span className="text-[var(--faint)] shrink-0">
                    {isExpanded ? (
                      <ChevronDown className="w-[13px] h-[13px]" />
                    ) : (
                      <ChevronRight className="w-[13px] h-[13px]" />
                    )}
                  </span>

                  <span
                    title={badge.label}
                    className={`inline-flex items-center justify-center w-[18px] h-[18px] rounded-[4px] border font-mono text-[10.5px] font-semibold shrink-0 ${badge.className}`}
                  >
                    {badge.letter}
                  </span>

                  <div className="min-w-0 flex-1 flex items-baseline gap-[6px] overflow-hidden">
                    <span className="text-[12.5px] text-[var(--text)] font-medium truncate">
                      {fileName}
                    </span>
                    {dirName && (
                      <span className="text-[11px] text-[var(--faint)] truncate">{dirName}</span>
                    )}
                    {entry.status === 'renamed' && entry.oldPath && (
                      <span className="text-[11px] text-[var(--faint)] truncate">
                        ← {entry.oldPath}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-[6px] shrink-0">
                    {entry.binary ? (
                      <span className="text-[11px] text-[var(--faint)] font-mono">binário</span>
                    ) : (
                      (typeof entry.additions === 'number' ||
                        typeof entry.deletions === 'number') && (
                        <span className="inline-flex items-center gap-[4px] font-mono text-[11px]">
                          {typeof entry.additions === 'number' && (
                            <span className="text-[var(--green-text)]">+{entry.additions}</span>
                          )}
                          {typeof entry.deletions === 'number' && (
                            <span className="text-[var(--red-text)]">-{entry.deletions}</span>
                          )}
                        </span>
                      )
                    )}

                    <button
                      type="button"
                      onClick={(e) => void handleOpenEditor(e, entry)}
                      disabled={disableEditor}
                      title="Abrir no editor"
                      className="p-[4px] rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover-strong)] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <ExternalLink className="w-[12.5px] h-[12.5px]" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => void handleShowInFolder(e, entry)}
                      disabled={Boolean(project.missing)}
                      title="Mostrar na pasta"
                      className="p-[4px] rounded-[5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover-strong)] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <FolderOpen className="w-[12.5px] h-[12.5px]" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-[var(--line)] bg-[var(--code)] font-mono text-[11.5px] max-h-[240px] overflow-auto">
                    {isLoadingDiff ? (
                      <div className="px-[10px] py-[9px] text-[var(--faint)] font-sans text-[12px]">
                        Carregando diff…
                      </div>
                    ) : diffRes?.ok && diffRes.diff ? (
                      <div className="py-[4px]">
                        {renderDiffLines(diffRes.diff)}
                        {diffRes.truncated && (
                          <div className="px-[10px] py-[6px] text-[11px] font-sans text-[var(--faint)] border-t border-[var(--line)]">
                            Diff truncado (máx. 400 linhas / 256 KB).
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="px-[10px] py-[9px] text-[var(--muted)] font-sans text-[12px]">
                        {diffRes?.message || 'Visualização de diff indisponível.'}
                      </div>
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
