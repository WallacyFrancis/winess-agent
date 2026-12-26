import {
  ChatSession,
  LibraryFileCategory,
  LibraryFileItem,
  LibraryFileVersion,
  LibraryOrigin,
  Project
} from '../../types'

export const MAX_LIBRARY_FILE_BYTES = 50 * 1024 * 1024 // 50 MB

export type FilesSidebarFilter =
  | { kind: 'all' | 'uploaded' | 'ai' | 'favorites' }
  | { kind: 'project'; projectId: string }

export type FilesOriginFilter = 'all' | 'uploaded' | 'ai'
export type FilesSortBy = 'recent' | 'name' | 'size'
export type FilesViewMode = 'grid' | 'list'

export const LIBRARY_CATEGORIES: LibraryFileCategory[] = [
  'image',
  'code',
  'document',
  'spreadsheet',
  'audio',
  'other'
]

export const CATEGORY_LABELS: Record<LibraryFileCategory, string> = {
  image: 'Imagens',
  code: 'Código',
  document: 'Documentos',
  spreadsheet: 'Planilhas',
  audio: 'Áudio',
  other: 'Outros'
}

export const CATEGORY_SINGULAR_LABELS: Record<LibraryFileCategory, string> = {
  image: 'Imagem',
  code: 'Código',
  document: 'Documento',
  spreadsheet: 'Planilha',
  audio: 'Áudio',
  other: 'Outro'
}

export const ORIGIN_LABELS: Record<LibraryOrigin, string> = {
  uploaded: 'Enviado',
  ai: 'Gerado por IA'
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  if (unitIndex === 0) return `${Math.round(value)} B`
  const formatted = value >= 100 ? value.toFixed(0) : value.toFixed(1)
  return `${formatted.replace('.', ',')} ${units[unitIndex]}`
}

export function getCategoryLabel(category: LibraryFileCategory): string {
  return CATEGORY_LABELS[category] ?? 'Outros'
}

export function getCategorySingularLabel(category: LibraryFileCategory): string {
  return CATEGORY_SINGULAR_LABELS[category] ?? 'Outro'
}

export function getOriginLabel(origin: LibraryOrigin): string {
  return ORIGIN_LABELS[origin] ?? origin
}

export function formatFileModelDisplay(
  model?: string,
  cli?: string,
  origin?: LibraryOrigin
): string | null {
  const trimmedModel = model?.trim()
  const isDefaultModel =
    !trimmedModel ||
    trimmedModel.toLowerCase() === 'default' ||
    trimmedModel === 'Default (CLI)' ||
    trimmedModel === 'Padrão da CLI'

  if (!isDefaultModel) {
    return cli ? `${cli} · ${trimmedModel}` : trimmedModel
  }
  if (cli || origin === 'ai') {
    return 'Padrão da CLI'
  }
  return null
}

export function getItemSessionIds(item: LibraryFileItem): string[] {
  const refs: string[] = []
  if (item.sessionId) refs.push(item.sessionId)
  if (Array.isArray(item.sessionIds)) {
    for (const sid of item.sessionIds) {
      if (sid && !refs.includes(sid)) refs.push(sid)
    }
  }
  return refs
}

export function getLatestVersion(item: LibraryFileItem): LibraryFileVersion | undefined {
  if (!item.versions || item.versions.length === 0) return undefined
  return item.versions.reduce((latest, current) =>
    current.version > latest.version ? current : latest
  )
}

export function getFileExtensionBadge(item: LibraryFileItem): string {
  const ext = (item.extension || '').replace(/^\./, '').trim()
  if (ext) return ext.toUpperCase().slice(0, 6)
  return getCategorySingularLabel(item.category)
}

function getLocalDayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatDateGroupLabel(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return 'Sem data'

  const todayKey = getLocalDayKey(now)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const yesterdayKey = getLocalDayKey(yesterday)
  const targetKey = getLocalDayKey(date)

  if (targetKey === todayKey) return 'Hoje'
  if (targetKey === yesterdayKey) return 'Ontem'

  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' })
  }).format(date)
}

export function formatDateTime(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

export function formatShortDate(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return '—'
  const todayKey = getLocalDayKey(now)
  const targetKey = getLocalDayKey(date)
  if (targetKey === todayKey) {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit'
    }).format(date)
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short'
  }).format(date)
}

export interface FileDateGroup {
  key: string
  label: string
  items: LibraryFileItem[]
}

export function groupFilesByDate(items: LibraryFileItem[], now: Date = new Date()): FileDateGroup[] {
  const groups = new Map<string, FileDateGroup>()

  for (const item of items) {
    const refIso = item.updatedAt || item.createdAt
    const date = new Date(refIso)
    const key = Number.isNaN(date.getTime()) ? 'unknown' : getLocalDayKey(date)
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        label: formatDateGroupLabel(refIso, now),
        items: []
      }
      groups.set(key, group)
    }
    group.items.push(item)
  }

  return Array.from(groups.values())
}

export interface FilterFilesOptions {
  sidebarFilter?: FilesSidebarFilter
  originFilter?: FilesOriginFilter
  categoryFilter?: LibraryFileCategory | 'all'
  sessionId?: string | 'all'
  searchQuery?: string
  sortBy?: FilesSortBy
  sessionsById?: Map<string, ChatSession>
  projectsById?: Map<string, Project>
}

export function filterAndSortFiles(
  items: LibraryFileItem[],
  options: FilterFilesOptions = {}
): LibraryFileItem[] {
  const {
    sidebarFilter = { kind: 'all' },
    originFilter = 'all',
    categoryFilter = 'all',
    sessionId = 'all',
    searchQuery = '',
    sortBy = 'recent',
    sessionsById,
    projectsById
  } = options

  const query = searchQuery.trim().toLowerCase()

  const filtered = items.filter((item) => {
    if (sidebarFilter.kind === 'uploaded' && item.origin !== 'uploaded') return false
    if (sidebarFilter.kind === 'ai' && item.origin !== 'ai') return false
    if (sidebarFilter.kind === 'favorites' && !item.favorite) return false
    if (sidebarFilter.kind === 'project' && item.projectId !== sidebarFilter.projectId) {
      return false
    }

    if (originFilter !== 'all' && item.origin !== originFilter) return false
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
    if (sessionId !== 'all' && !getItemSessionIds(item).includes(sessionId)) return false

    if (query) {
      const sessionTitles = getItemSessionIds(item)
        .map((sid) => sessionsById?.get(sid)?.title || '')
        .filter(Boolean)
        .join(' ')
      const projectName = item.projectId ? projectsById?.get(item.projectId)?.name || '' : ''
      const haystack = [
        item.name,
        item.extension,
        item.mimeType,
        getCategoryLabel(item.category),
        getOriginLabel(item.origin),
        item.originalPath || '',
        item.model || '',
        item.cli || '',
        sessionTitles,
        projectName,
        ...(item.tags || [])
      ]
        .join(' ')
        .toLowerCase()

      if (!haystack.includes(query)) return false
    }

    return true
  })

  return [...filtered].sort((a, b) => {
    if (sortBy === 'name') {
      return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
    }
    if (sortBy === 'size') {
      if (b.size !== a.size) return b.size - a.size
      return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
    }
    const timeA = new Date(a.updatedAt || a.createdAt).getTime() || 0
    const timeB = new Date(b.updatedAt || b.createdAt).getTime() || 0
    return timeB - timeA
  })
}

export interface LibrarySidebarCounts {
  all: number
  uploaded: number
  ai: number
  favorites: number
  byProject: Record<string, number>
}

export function getLibrarySidebarCounts(items: LibraryFileItem[]): LibrarySidebarCounts {
  const counts: LibrarySidebarCounts = {
    all: items.length,
    uploaded: 0,
    ai: 0,
    favorites: 0,
    byProject: {}
  }

  for (const item of items) {
    if (item.origin === 'uploaded') counts.uploaded += 1
    if (item.origin === 'ai') counts.ai += 1
    if (item.favorite) counts.favorites += 1
    if (item.projectId) {
      counts.byProject[item.projectId] = (counts.byProject[item.projectId] || 0) + 1
    }
  }

  return counts
}

export function isSameFilesSidebarFilter(
  a?: FilesSidebarFilter,
  b?: FilesSidebarFilter
): boolean {
  if (!a || !b) return false
  if (a.kind !== b.kind) return false
  if (a.kind === 'project' && b.kind === 'project') {
    return a.projectId === b.projectId
  }
  return true
}
