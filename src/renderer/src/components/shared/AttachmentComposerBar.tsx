import React from 'react'
import {
  File as FileIcon,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  X
} from 'lucide-react'
import { LibraryFileCategory } from '../../types'

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024 // 50 MB

export interface PendingAttachment {
  id: string
  name: string
  size: number
  category: LibraryFileCategory
  mimeType: string
  pickToken?: string
  buffer?: Uint8Array
  existingLibraryItemId?: string
  existingStoredPath?: string
}

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.bmp',
  '.ico',
  '.avif',
  '.tif',
  '.tiff'
])

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.flac',
  '.aac',
  '.opus',
  '.weba'
])

const SPREADSHEET_EXTENSIONS = new Set(['.csv', '.tsv', '.xlsx', '.xls', '.ods', '.numbers'])

const DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.md',
  '.markdown',
  '.txt',
  '.rtf',
  '.doc',
  '.docx',
  '.odt',
  '.pages',
  '.tex',
  '.log',
  '.rst',
  '.adoc',
  '.org'
])

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.jsonc',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.kts',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.cc',
  '.cs',
  '.php',
  '.swift',
  '.scala',
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.ps1',
  '.sql',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.dockerfile',
  '.makefile',
  '.vue',
  '.svelte',
  '.astro',
  '.graphql',
  '.gql',
  '.prisma',
  '.proto',
  '.lua',
  '.r',
  '.dart',
  '.ex',
  '.exs',
  '.erl',
  '.hs',
  '.ml',
  '.clj',
  '.zig',
  '.nim',
  '.tf',
  '.hcl'
])

const CODE_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'gemfile',
  'rakefile',
  'procfile',
  '.gitignore',
  '.gitattributes',
  '.editorconfig'
])

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.json': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.jsx': 'text/javascript',
  '.ts': 'text/typescript',
  '.tsx': 'text/typescript',
  '.xml': 'application/xml',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.weba': 'audio/webm'
}

const IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/tiff': 'tiff'
}

function getExtension(name: string): string {
  const trimmed = name.trim().toLowerCase()
  const lastDot = trimmed.lastIndexOf('.')
  if (lastDot <= 0) return ''
  return trimmed.slice(lastDot)
}

function createAttachmentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export function inferAttachmentCategory(name: string, mimeType?: string): LibraryFileCategory {
  const mime = (mimeType || '').toLowerCase()
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'document'
  if (mime === 'text/csv' || mime === 'text/tab-separated-values') return 'spreadsheet'

  const ext = getExtension(name)
  const base = name.trim().toLowerCase()
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio'
  if (SPREADSHEET_EXTENSIONS.has(ext)) return 'spreadsheet'
  if (DOCUMENT_EXTENSIONS.has(ext)) return 'document'
  if (CODE_EXTENSIONS.has(ext) || CODE_BASENAMES.has(base)) return 'code'
  return 'other'
}

export function inferMimeType(name: string, fallback?: string): string {
  if (fallback && fallback.trim()) return fallback.trim()
  const ext = getExtension(name)
  return MIME_BY_EXTENSION[ext] || 'application/octet-stream'
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(2)} GB`
}

export function hasClipboardImage(clipboardData: DataTransfer | null): boolean {
  if (!clipboardData) return false
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i]
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        return true
      }
    }
  }
  if (clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      if (clipboardData.files[i].type.startsWith('image/')) {
        return true
      }
    }
  }
  return false
}

export async function pickPendingAttachments(
  onError?: (msg: string) => void
): Promise<PendingAttachment[]> {
  try {
    const picked = await window.winessAPI.libraryPickFiles()
    if (!picked || picked.length === 0) return []

    const results: PendingAttachment[] = []
    for (const file of picked) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        onError?.(`O arquivo "${file.name}" excede o limite de 50 MB.`)
        continue
      }
      const mimeType = inferMimeType(file.name)
      results.push({
        id: createAttachmentId(),
        name: file.name,
        size: file.size,
        category: inferAttachmentCategory(file.name, mimeType),
        mimeType,
        pickToken: file.token
      })
    }
    return results
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível selecionar os arquivos.'
    onError?.(msg)
    return []
  }
}

export async function extractDroppedAttachments(
  dataTransfer: DataTransfer | null,
  onError?: (msg: string) => void
): Promise<PendingAttachment[]> {
  if (!dataTransfer || !dataTransfer.files || dataTransfer.files.length === 0) {
    return []
  }

  const files = Array.from(dataTransfer.files)
  const results: PendingAttachment[] = []

  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      onError?.(`O arquivo "${file.name}" excede o limite de 50 MB.`)
      continue
    }

    const mimeType = inferMimeType(file.name, file.type)
    const category = inferAttachmentCategory(file.name, mimeType)

    try {
      const arrayBuffer = await file.arrayBuffer()
      const buffer = new Uint8Array(arrayBuffer)
      if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
        onError?.(`O arquivo "${file.name}" excede o limite de 50 MB.`)
        continue
      }
      results.push({
        id: createAttachmentId(),
        name: file.name,
        size: buffer.byteLength,
        category,
        mimeType,
        buffer
      })
    } catch {
      onError?.(`Não foi possível ler o arquivo "${file.name}".`)
    }
  }

  return results
}

export async function extractPastedImageAttachments(
  clipboardData: DataTransfer | null,
  onError?: (msg: string) => void
): Promise<PendingAttachment[]> {
  if (!clipboardData) return []

  const imageFiles: File[] = []
  if (clipboardData.items && clipboardData.items.length > 0) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i]
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) imageFiles.push(file)
      }
    }
  } else if (clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const file = clipboardData.files[i]
      if (file.type.startsWith('image/')) {
        imageFiles.push(file)
      }
    }
  }

  if (imageFiles.length === 0) return []

  const baseTimestamp = Date.now()
  const results: PendingAttachment[] = []

  for (let index = 0; index < imageFiles.length; index += 1) {
    const file = imageFiles[index]
    const mimeType = file.type || 'image/png'
    const ext = IMAGE_MIME_TO_EXT[mimeType.toLowerCase()] || 'png'
    const suffix = imageFiles.length > 1 ? `-${index + 1}` : ''
    const generatedName = `imagem-colada-${baseTimestamp}${suffix}.${ext}`

    if (file.size > MAX_ATTACHMENT_BYTES) {
      onError?.(`O arquivo "${generatedName}" excede o limite de 50 MB.`)
      continue
    }

    try {
      const arrayBuffer = await file.arrayBuffer()
      const buffer = new Uint8Array(arrayBuffer)
      if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
        onError?.(`O arquivo "${generatedName}" excede o limite de 50 MB.`)
        continue
      }
      results.push({
        id: createAttachmentId(),
        name: generatedName,
        size: buffer.byteLength,
        category: 'image',
        mimeType,
        buffer
      })
    } catch {
      onError?.(`Não foi possível ler a imagem colada "${generatedName}".`)
    }
  }

  return results
}

export const AttachmentCategoryIcon: React.FC<{
  category: LibraryFileCategory
  className?: string
}> = ({ category, className = 'w-3.5 h-3.5 shrink-0' }) => {
  switch (category) {
    case 'image':
      return <ImageIcon className={className} />
    case 'code':
      return <FileCode2 className={className} />
    case 'document':
      return <FileText className={className} />
    case 'spreadsheet':
      return <FileSpreadsheet className={className} />
    case 'audio':
      return <FileAudio className={className} />
    default:
      return <FileIcon className={className} />
  }
}

export interface AttachmentComposerBarProps {
  attachments: PendingAttachment[]
  onRemove: (id: string) => void
  disabled?: boolean
}

export const AttachmentComposerBar: React.FC<AttachmentComposerBarProps> = ({
  attachments,
  onRemove,
  disabled = false
}) => {
  if (attachments.length === 0) return null

  return (
    <div
      className="flex flex-wrap items-center gap-[6px] mb-[8px]"
      aria-label="Anexos selecionados"
    >
      {attachments.map((attachment) => (
        <div
          key={attachment.id}
          className="inline-flex items-center gap-[6px] max-w-[260px] h-[26px] pl-[8px] pr-[4px] rounded-[8px] bg-[var(--raise)] border border-[var(--line)] text-[12px] text-[var(--text)]"
        >
          <AttachmentCategoryIcon
            category={attachment.category}
            className="w-[13px] h-[13px] text-[var(--muted)] shrink-0"
          />
          <span className="truncate min-w-0" title={attachment.name}>
            {attachment.name}
          </span>
          <span className="text-[11px] text-[var(--faint)] font-mono shrink-0">
            {formatAttachmentSize(attachment.size)}
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRemove(attachment.id)}
            title={`Remover ${attachment.name}`}
            aria-label={`Remover anexo ${attachment.name}`}
            className="w-[18px] h-[18px] rounded-[5px] grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          >
            <X className="w-[12px] h-[12px]" />
          </button>
        </div>
      ))}
    </div>
  )
}
