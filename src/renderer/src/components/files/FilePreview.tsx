import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ExternalLink,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pause,
  Play
} from 'lucide-react'
import { LibraryFileItem, LibraryPreviewResult } from '../../types'
import { formatFileSize, getFileExtensionBadge, getLatestVersion } from './fileUtils'

const MAX_CACHE_ENTRIES = 160
const previewCache = new Map<string, LibraryPreviewResult>()

export function invalidateFilePreviewCache(id?: string): void {
  if (!id) {
    previewCache.clear()
    return
  }
  const prefix = `${id}:`
  for (const key of previewCache.keys()) {
    if (key.startsWith(prefix)) {
      previewCache.delete(key)
    }
  }
}

function setCachedPreview(key: string, value: LibraryPreviewResult): void {
  if (previewCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = previewCache.keys().next().value
    if (oldestKey) previewCache.delete(oldestKey)
  }
  previewCache.set(key, value)
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const totalSec = Math.floor(seconds)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

const CustomAudioPlayer: React.FC<{
  src: string
  compact?: boolean
}> = ({ src, compact = false }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    setIsPlaying(false)
    setCurrentTime(0)
    setDuration(0)
  }, [src])

  const handleTogglePlay = (e: React.MouseEvent): void => {
    e.stopPropagation()
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
    } else {
      void audio.play().catch(() => {
        setIsPlaying(false)
      })
    }
  }

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>): void => {
    e.stopPropagation()
    const nextTime = Number(e.target.value)
    const audio = audioRef.current
    if (!audio || !Number.isFinite(nextTime)) return
    audio.currentTime = nextTime
    setCurrentTime(nextTime)
  }

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  return (
    <div
      className={`w-full flex items-center ${compact ? 'gap-2' : 'gap-3'}`}
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration
          if (Number.isFinite(dur) && dur > 0) setDuration(dur)
        }}
        onDurationChange={(e) => {
          const dur = e.currentTarget.duration
          if (Number.isFinite(dur) && dur > 0) setDuration(dur)
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false)
          setCurrentTime(0)
        }}
      />

      <button
        type="button"
        onClick={handleTogglePlay}
        aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
        className={`${
          compact ? 'w-7 h-7' : 'w-8 h-8'
        } rounded-full bg-[var(--accent)] text-white grid place-items-center shrink-0 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer`}
      >
        {isPlaying ? (
          <Pause className={compact ? 'w-3 h-3 fill-current' : 'w-3.5 h-3.5 fill-current'} />
        ) : (
          <Play
            className={`${
              compact ? 'w-3 h-3' : 'w-3.5 h-3.5'
            } fill-current translate-x-[0.5px]`}
          />
        )}
      </button>

      <div className="relative flex-1 min-w-0 h-5 flex items-center">
        <div className="w-full h-1.5 rounded-full bg-[var(--raise)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 0}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          disabled={duration <= 0}
          onChange={handleSeek}
          onClick={(e) => e.stopPropagation()}
          aria-label="Progresso do áudio"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
        />
      </div>

      <span
        className={`mono ${
          compact ? 'text-[10px]' : 'text-[11px]'
        } text-[var(--muted)] tabular-nums shrink-0`}
      >
        {formatAudioTime(currentTime)}
        {!compact && ` / ${formatAudioTime(duration)}`}
      </span>
    </div>
  )
}

export interface FilePreviewProps {
  item: LibraryFileItem
  version?: number
  mode: 'card' | 'detail'
  onOpenExternal?: (item: LibraryFileItem, version?: number) => void
}

export const FilePreview: React.FC<FilePreviewProps> = ({
  item,
  version,
  mode,
  onOpenExternal
}) => {
  const effectiveVersion = version ?? getLatestVersion(item)?.version
  const cacheKey = `${item.id}:${effectiveVersion ?? 'latest'}`

  const [preview, setPreview] = useState<LibraryPreviewResult | null>(() => {
    return previewCache.get(cacheKey) ?? null
  })
  const [loading, setLoading] = useState<boolean>(() => !previewCache.has(cacheKey))
  const [error, setError] = useState<string | null>(null)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
    const cached = previewCache.get(cacheKey)
    if (cached) {
      setPreview(cached)
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    window.winessAPI
      .libraryReadPreview({ id: item.id, version: effectiveVersion })
      .then((res) => {
        if (cancelled) return
        setCachedPreview(cacheKey, res)
        setPreview(res)
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setPreview(null)
        setLoading(false)
        setError(err instanceof Error ? err.message : 'Não foi possível carregar a prévia.')
      })

    return () => {
      cancelled = true
    }
  }, [cacheKey, item.id, effectiveVersion])

  const cardCodeLines = useMemo(() => {
    if (!preview?.content) return ''
    return preview.content.split(/\r?\n/).slice(0, 8).join('\n')
  }, [preview?.content])

  const handleOpenExternalClick = (e: React.MouseEvent): void => {
    e.stopPropagation()
    if (onOpenExternal) {
      onOpenExternal(item, effectiveVersion)
    } else {
      void window.winessAPI.libraryOpenExternal({ id: item.id, version: effectiveVersion })
    }
  }

  const extBadge = getFileExtensionBadge(item)

  if (loading) {
    return (
      <div
        className={`w-full flex items-center justify-center bg-[var(--code)] text-[var(--faint)] ${
          mode === 'card' ? 'h-full' : 'h-[200px] rounded-[8px] border border-[var(--line)]'
        }`}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
      </div>
    )
  }

  if (error || !preview) {
    return (
      <div
        className={`w-full flex flex-col items-center justify-center gap-2 bg-[var(--code)] text-[var(--muted)] px-3 text-center ${
          mode === 'card' ? 'h-full' : 'h-[200px] rounded-[8px] border border-[var(--line)]'
        }`}
      >
        <File className="w-5 h-5 text-[var(--faint)]" />
        <span className="text-[11.5px] text-[var(--faint)] line-clamp-2">
          {error || 'Prévia indisponível'}
        </span>
        {mode === 'detail' && (
          <button
            type="button"
            onClick={handleOpenExternalClick}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir externamente</span>
          </button>
        )}
      </div>
    )
  }

  // Image preview
  if (preview.kind === 'image' && preview.mediaUrl && !imgFailed) {
    return (
      <div
        className={`w-full overflow-hidden bg-[var(--code)] flex items-center justify-center ${
          mode === 'card'
            ? 'h-full'
            : 'max-h-[340px] min-h-[160px] rounded-[8px] border border-[var(--line)]'
        }`}
      >
        <img
          src={preview.mediaUrl}
          alt={item.name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={
            mode === 'card'
              ? 'w-full h-full object-cover'
              : 'max-w-full max-h-[338px] object-contain'
          }
        />
      </div>
    )
  }

  // Code / text preview (never render binary content)
  if (preview.kind === 'code' && !preview.isBinary) {
    const textContent = mode === 'card' ? cardCodeLines : preview.content || ''
    if (mode === 'card') {
      return (
        <div className="w-full h-full bg-[var(--code)] p-2.5 overflow-hidden relative">
          <pre className="mono text-[10.5px] leading-[1.45] text-[var(--muted)] whitespace-pre-wrap break-all m-0 select-none">
            {textContent || 'Arquivo vazio'}
          </pre>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-[var(--code)] to-transparent"
          />
        </div>
      )
    }

    return (
      <div className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--code)] overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--line)] text-[11px] text-[var(--faint)]">
          <span className="inline-flex items-center gap-1.5">
            <FileCode2 className="w-3.5 h-3.5" />
            <span className="mono">{extBadge}</span>
          </span>
          {preview.truncated && (
            <span className="text-[var(--amber)]">Prévia limitada a 256 KB</span>
          )}
        </div>
        <pre
          className="mono leading-[1.55] text-[var(--text)] p-3 max-h-[340px] overflow-auto whitespace-pre m-0"
          style={{ fontSize: 'var(--code-font-size)' }}
        >
          {textContent || 'Arquivo vazio'}
        </pre>
      </div>
    )
  }

  // CSV preview
  if (preview.kind === 'csv' && Array.isArray(preview.csvRows) && preview.csvRows.length > 0) {
    const maxRows = mode === 'card' ? 5 : 50
    const maxCols = mode === 'card' ? 4 : undefined
    const rows = preview.csvRows.slice(0, maxRows)
    const headerRow = rows[0] || []
    const bodyRows = rows.slice(1)
    const visibleHeader = maxCols ? headerRow.slice(0, maxCols) : headerRow
    const hasMoreRows = preview.csvRows.length > maxRows

    if (mode === 'card') {
      return (
        <div className="w-full h-full bg-[var(--code)] p-2 overflow-hidden relative">
          <table className="w-full border-collapse mono text-[9.5px] leading-[1.35]">
            <thead>
              <tr className="border-b border-[var(--line)] text-[var(--text)]">
                {visibleHeader.map((cell, ci) => (
                  <th
                    key={ci}
                    className="text-left font-medium px-1.5 py-0.5 truncate max-w-[70px]"
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="border-b border-[var(--line)]/50 text-[var(--muted)]">
                  {(maxCols ? row.slice(0, maxCols) : row).map((cell, ci) => (
                    <td key={ci} className="px-1.5 py-0.5 truncate max-w-[70px]">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[var(--code)] to-transparent"
          />
        </div>
      )
    }

    return (
      <div className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--code)] overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--line)] text-[11px] text-[var(--faint)]">
          <span className="inline-flex items-center gap-1.5">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>
              CSV · {preview.csvRows.length} {preview.csvRows.length === 1 ? 'linha' : 'linhas'}
            </span>
          </span>
          {hasMoreRows && <span>Mostrando primeiras {maxRows} linhas</span>}
        </div>
        <div className="max-h-[340px] overflow-auto">
          <table className="w-full border-collapse mono text-[11px]">
            <thead className="sticky top-0 bg-[var(--raise)]">
              <tr className="border-b border-[var(--line)] text-[var(--text)]">
                {visibleHeader.map((cell, ci) => (
                  <th
                    key={ci}
                    className="text-left font-medium px-2.5 py-1.5 whitespace-nowrap"
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b border-[var(--line)]/50 text-[var(--muted)] hover:bg-[var(--hover)]"
                >
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1 whitespace-nowrap max-w-[220px] truncate">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  // PDF preview
  if (preview.kind === 'pdf') {
    if (mode === 'card') {
      return (
        <div className="w-full h-full bg-[var(--code)] flex flex-col items-center justify-center gap-1.5 px-3">
          <div className="w-10 h-11 rounded-[7px] bg-[var(--raise)] border border-[var(--line)] flex flex-col items-center justify-center gap-0.5">
            <FileText className="w-4 h-4 text-rose-400" />
            <span className="mono text-[9px] font-semibold text-[var(--muted)]">PDF</span>
          </div>
          <span className="mono text-[10.5px] text-[var(--faint)]">
            {formatFileSize(preview.size || item.size)}
          </span>
        </div>
      )
    }

    return (
      <div className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--code)] overflow-hidden">
        {preview.mediaUrl ? (
          <embed
            src={preview.mediaUrl}
            type="application/pdf"
            className="w-full h-[340px] bg-[var(--bg)]"
          />
        ) : (
          <div className="h-[180px] flex flex-col items-center justify-center gap-2 text-[var(--muted)]">
            <FileText className="w-6 h-6 text-rose-400" />
            <span className="text-[12px]">Documento PDF</span>
          </div>
        )}
        <div className="flex items-center justify-between px-3 py-2 border-t border-[var(--line)] bg-[var(--panel)]">
          <span className="text-[11.5px] text-[var(--muted)]">
            PDF · {formatFileSize(preview.size || item.size)}
          </span>
          <button
            type="button"
            onClick={handleOpenExternalClick}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[12px] bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir externamente</span>
          </button>
        </div>
      </div>
    )
  }

  // Audio preview
  if (preview.kind === 'audio' && preview.mediaUrl) {
    if (mode === 'card') {
      return (
        <div
          className="w-full h-full bg-[var(--code)] flex flex-col items-center justify-center gap-2.5 px-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5 text-[var(--muted)]">
            <FileAudio className="w-4 h-4 text-[var(--accent-text)]" />
            <span className="mono text-[10.5px]">{extBadge}</span>
          </div>
          <div className="w-full max-w-[220px]">
            <CustomAudioPlayer src={preview.mediaUrl} compact />
          </div>
        </div>
      )
    }

    return (
      <div className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--code)] p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2.5 text-[var(--text)]">
          <div className="w-9 h-9 rounded-[8px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center shrink-0">
            <FileAudio className="w-4 h-4 text-[var(--accent-text)]" />
          </div>
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium truncate">{item.name}</div>
            <div className="mono text-[11px] text-[var(--faint)]">
              {extBadge} · {formatFileSize(preview.size || item.size)}
            </div>
          </div>
        </div>
        <CustomAudioPlayer src={preview.mediaUrl} />
      </div>
    )
  }

  // Fallback for binary / other files (never render binary in text viewer)
  const FallbackIcon =
    item.category === 'image'
      ? FileImage
      : item.category === 'spreadsheet'
        ? FileSpreadsheet
        : item.category === 'audio'
          ? FileAudio
          : item.category === 'document'
            ? FileText
            : File

  return (
    <div
      className={`w-full bg-[var(--code)] flex flex-col items-center justify-center gap-2 px-3 text-center ${
        mode === 'card'
          ? 'h-full'
          : 'h-[190px] rounded-[8px] border border-[var(--line)]'
      }`}
    >
      <div className="w-10 h-10 rounded-[8px] bg-[var(--raise)] border border-[var(--line)] grid place-items-center text-[var(--muted)]">
        <FallbackIcon className="w-5 h-5" />
      </div>
      <div className="flex flex-col items-center gap-0.5">
        <span className="mono text-[10.5px] text-[var(--muted)]">{extBadge}</span>
        {mode === 'detail' && (
          <span className="text-[11.5px] text-[var(--faint)]">
            Prévia não suportada para este tipo de arquivo
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={handleOpenExternalClick}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-[11.5px] bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
      >
        <ExternalLink className="w-3 h-3" />
        <span>Abrir externamente</span>
      </button>
    </div>
  )
}
