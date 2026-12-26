import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import {
  LibraryDiskUsage,
  LibraryFileCategory,
  LibraryFileItem,
  LibraryFileVersion,
  LibraryPreviewResult,
  LibrarySourceStatus,
  LibraryUploadMeta
} from '../../renderer/src/types'
import { isBinaryFile, resolveSafePath } from '../fs'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'

export const LIBRARY_INDEX_PATH = path.join(WINESS_DIR, 'library.json')
export const LIBRARY_DIR = path.join(WINESS_DIR, 'library')
export const LIBRARY_FILES_DIR = path.join(LIBRARY_DIR, 'files')
export const MAX_LIBRARY_FILE_BYTES = 50 * 1024 * 1024 // 50 MB
export const MAX_PREVIEW_TEXT_BYTES = 256 * 1024 // 256 KB
const MAX_CSV_PREVIEW_ROWS = 200

export interface LibraryStoreFile {
  version: 1
  updatedAt: string
  items: LibraryFileItem[]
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
  '.editorconfig',
  '.npmrc',
  '.nvmrc',
  '.env',
  '.env.local',
  '.env.example'
])

const MIME_BY_EXTENSION: Record<string, string> = {
  // Images
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',

  // Audio
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.weba': 'audio/webm',

  // Spreadsheets
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',

  // Documents
  '.pdf': 'application/pdf',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.rtf': 'application/rtf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.odt': 'application/vnd.oasis.opendocument.text',

  // Code
  '.ts': 'text/typescript',
  '.tsx': 'text/tsx',
  '.js': 'text/javascript',
  '.jsx': 'text/jsx',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.json': 'application/json',
  '.jsonc': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.xml': 'application/xml',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.toml': 'application/toml',
  '.sql': 'application/sql',
  '.sh': 'application/x-sh',
  '.py': 'text/x-python'
}

function formatSizeMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1)
}

function assertWithinSizeLimit(sizeBytes: number, fileName: string): void {
  if (sizeBytes > MAX_LIBRARY_FILE_BYTES) {
    throw new Error(
      `O arquivo "${fileName}" (${formatSizeMb(sizeBytes)} MB) excede o limite máximo permitido de 50 MB.`
    )
  }
}

export function sanitizeItemId(id: string): string {
  const trimmed = (id || '').trim()
  if (
    !trimmed ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0')
  ) {
    throw new Error(`ID de arquivo inválido na biblioteca: "${id}"`)
  }
  const base = path.basename(trimmed)
  if (!base || base === '.' || base === '..') {
    throw new Error(`ID de arquivo inválido na biblioteca: "${id}"`)
  }
  return base
}

export function sanitizeFileName(rawName: string): string {
  const base = path.basename((rawName || '').replace(/\\/g, '/')).trim()
  // Replace disallowed filesystem/control characters
  const cleaned = base
    .replace(/[\0-\x1f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'arquivo'
  }

  if (cleaned.length <= 180) {
    return cleaned
  }

  const ext = path.extname(cleaned)
  const stem = cleaned.slice(0, Math.max(1, 180 - ext.length))
  return `${stem}${ext}`
}

export function classifyFile(fileName: string): {
  extension: string
  category: LibraryFileCategory
  mimeType: string
} {
  const baseLower = path.basename(fileName || '').toLowerCase()
  const ext = path.extname(baseLower)

  let category: LibraryFileCategory = 'other'
  if (IMAGE_EXTENSIONS.has(ext)) {
    category = 'image'
  } else if (AUDIO_EXTENSIONS.has(ext)) {
    category = 'audio'
  } else if (SPREADSHEET_EXTENSIONS.has(ext)) {
    category = 'spreadsheet'
  } else if (DOCUMENT_EXTENSIONS.has(ext)) {
    category = 'document'
  } else if (CODE_EXTENSIONS.has(ext) || CODE_BASENAMES.has(baseLower)) {
    category = 'code'
  }

  const mimeType =
    MIME_BY_EXTENSION[ext] ||
    (category === 'code' || category === 'document' ? 'text/plain' : 'application/octet-stream')

  return {
    extension: ext,
    category,
    mimeType
  }
}

function sanitizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(filePath, 'r')
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024)
    let bytesRead = 0
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex')
}

function computeBufferSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function getLatestVersion(item: LibraryFileItem): LibraryFileVersion | null {
  if (!Array.isArray(item.versions) || item.versions.length === 0) return null
  return item.versions.reduce((latest, current) =>
    current.version > latest.version ? current : latest
  )
}

function readTextSlice(filePath: string, maxBytes: number): { content: string; truncated: boolean } {
  const stat = fs.statSync(filePath)
  const truncated = stat.size > maxBytes
  const toRead = Math.min(stat.size, maxBytes)
  if (toRead === 0) {
    return { content: '', truncated: false }
  }
  const fd = fs.openSync(filePath, 'r')
  try {
    const buffer = Buffer.allocUnsafe(toRead)
    const bytesRead = fs.readSync(fd, buffer, 0, toRead, 0)
    return {
      content: buffer.subarray(0, bytesRead).toString('utf-8'),
      truncated
    }
  } finally {
    fs.closeSync(fd)
  }
}

function detectCsvDelimiter(sample: string, isTsv: boolean): string {
  if (isTsv) return '\t'
  const firstLine = sample.split(/\r?\n/, 1)[0] || ''
  let commaCount = 0
  let semicolonCount = 0
  let tabCount = 0
  let inQuotes = false
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i]
    if (ch === '"') {
      inQuotes = !inQuotes
    } else if (!inQuotes) {
      if (ch === ',') commaCount++
      else if (ch === ';') semicolonCount++
      else if (ch === '\t') tabCount++
    }
  }
  if (tabCount > commaCount && tabCount > semicolonCount) return '\t'
  if (semicolonCount > commaCount) return ';'
  return ','
}

function parseCsvRows(text: string, isTsv: boolean, maxRows = MAX_CSV_PREVIEW_ROWS): string[][] {
  const delimiter = detectCsvDelimiter(text, isTsv)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\r' && next === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i++
      if (rows.length >= maxRows) break
    } else if (ch === '\n' || ch === '\r') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      if (rows.length >= maxRows) break
    } else {
      field += ch
    }
  }

  if (rows.length < maxRows && (field.length > 0 || row.length > 0)) {
    row.push(field)
    rows.push(row)
  }

  return rows
}

function sumDirectoryBytesRecursive(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0
  let total = 0
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return 0
  }

  for (const entry of entries) {
    const full = path.join(dirPath, entry.name)
    try {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        total += sumDirectoryBytesRecursive(full)
      } else if (entry.isFile()) {
        total += fs.statSync(full).size
      }
    } catch {
      // Skip unreadable entries
    }
  }
  return total
}

function toNodeBuffer(data: Uint8Array | Buffer | ArrayBuffer | number[]): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (Array.isArray(data)) return Buffer.from(data)
  throw new Error('Formato de buffer inválido para upload de arquivo.')
}

function generateLibraryItemId(): string {
  return `lib-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
}

export class LibraryStorage {
  private onChangedCallback: (() => void) | null = null

  setOnChanged(cb: (() => void) | null): void {
    this.onChangedCallback = cb
  }

  private emitChanged(): void {
    if (!this.onChangedCallback) return
    try {
      this.onChangedCallback()
    } catch (err) {
      console.error('[LibraryStorage] Error in onChanged callback:', err)
    }
  }

  /** Apaga as cópias da biblioteca. Arquivos originais fora de ~/.winess não são tocados. */
  clearAll(): void {
    storageManager.ensureDir()
    // rmSync não segue symlinks: links (inclusive o próprio diretório) são apenas desvinculados.
    fs.rmSync(LIBRARY_DIR, { recursive: true, force: true })
    writeJsonAtomic(LIBRARY_INDEX_PATH, {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: []
    })
    this.emitChanged()
  }

  ensureDirs(): void {
    storageManager.ensureDir()
    if (!fs.existsSync(LIBRARY_DIR)) {
      fs.mkdirSync(LIBRARY_DIR, { recursive: true })
    }
    if (!fs.existsSync(LIBRARY_FILES_DIR)) {
      fs.mkdirSync(LIBRARY_FILES_DIR, { recursive: true })
    }
  }

  private readStore(): LibraryStoreFile {
    this.ensureDirs()
    const now = new Date().toISOString()
    if (!fs.existsSync(LIBRARY_INDEX_PATH)) {
      return { version: 1, updatedAt: now, items: [] }
    }

    try {
      const raw = fs.readFileSync(LIBRARY_INDEX_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as LibraryStoreFile
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        throw new Error('Malformed library.json structure')
      }
      return {
        version: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now,
        items: parsed.items
      }
    } catch (err) {
      console.error('[LibraryStorage] Failed to read library.json, archiving corrupt file:', err)
      try {
        const corruptPath = `${LIBRARY_INDEX_PATH}.corrupt-${Date.now()}`
        fs.renameSync(LIBRARY_INDEX_PATH, corruptPath)
      } catch (renameErr) {
        console.error('[LibraryStorage] Failed to archive corrupt library.json:', renameErr)
      }
      return { version: 1, updatedAt: now, items: [] }
    }
  }

  private writeStore(store: LibraryStoreFile): void {
    this.ensureDirs()
    const sanitizedItems = store.items.map((item) => {
      const copy = { ...item }
      delete copy.sourceStatus
      return copy
    })
    const payload: LibraryStoreFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: sanitizedItems
    }
    writeJsonAtomic(LIBRARY_INDEX_PATH, payload)
  }

  private computeSourceStatus(item: LibraryFileItem): LibrarySourceStatus | undefined {
    if (item.origin !== 'ai' || !item.originalPath) {
      return undefined
    }
    try {
      if (!fs.existsSync(item.originalPath)) {
        return 'missing'
      }
      const stat = fs.statSync(item.originalPath)
      if (!stat.isFile()) {
        return 'missing'
      }
      const latest = getLatestVersion(item)
      if (!latest) {
        return 'modified'
      }
      if (stat.size !== latest.size) {
        return 'modified'
      }
      const currentHash = computeFileSha256(item.originalPath)
      return currentHash === latest.sha256 ? 'synced' : 'modified'
    } catch {
      return 'missing'
    }
  }

  private hydrateItem(item: LibraryFileItem): LibraryFileItem {
    const sourceStatus = this.computeSourceStatus(item)
    return sourceStatus ? { ...item, sourceStatus } : { ...item }
  }

  listItems(): LibraryFileItem[] {
    const store = this.readStore()
    return store.items
      .map((item) => this.hydrateItem(item))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }

  getItem(id: string): LibraryFileItem | null {
    const safeId = sanitizeItemId(id)
    const store = this.readStore()
    const found = store.items.find((item) => item.id === safeId)
    return found ? this.hydrateItem(found) : null
  }

  getDiskUsage(): LibraryDiskUsage {
    this.ensureDirs()
    const store = this.readStore()
    const totalBytes = sumDirectoryBytesRecursive(LIBRARY_DIR)
    return {
      totalBytes,
      fileCount: store.items.length,
      libraryPath: LIBRARY_DIR
    }
  }

  private findUploadedDuplicateBySha256(
    items: LibraryFileItem[],
    sha256: string
  ): LibraryFileItem | undefined {
    if (!sha256) return undefined
    return items.find((item) => {
      if (item.origin !== 'uploaded') return false
      const latest = getLatestVersion(item)
      if (!latest || latest.sha256 !== sha256) return false
      try {
        return fs.existsSync(latest.storedPath) && fs.statSync(latest.storedPath).isFile()
      } catch {
        return false
      }
    })
  }

  private reuseExistingUploadedItem(
    store: LibraryStoreFile,
    existing: LibraryFileItem,
    meta?: LibraryUploadMeta
  ): LibraryFileItem {
    const refs: string[] = []
    if (existing.sessionId) refs.push(existing.sessionId)
    if (Array.isArray(existing.sessionIds)) {
      for (const sid of existing.sessionIds) {
        if (sid && !refs.includes(sid)) refs.push(sid)
      }
    }
    const hadNewSession = Boolean(meta?.sessionId && !refs.includes(meta.sessionId))
    if (meta?.sessionId && !refs.includes(meta.sessionId)) {
      refs.push(meta.sessionId)
    }

    const mergedTags = sanitizeTags([...(existing.tags || []), ...(meta?.tags || [])])
    const tagsChanged = mergedTags.length !== (existing.tags || []).length
    const projectAdded = Boolean(!existing.projectId && meta?.projectId)

    if (!hadNewSession && !tagsChanged && !projectAdded) {
      return this.hydrateItem(existing)
    }

    const now = new Date().toISOString()
    const updatedItem: LibraryFileItem = {
      ...existing,
      sessionId: existing.sessionId || meta?.sessionId,
      sessionIds: refs.length > 0 ? refs : existing.sessionIds,
      projectId: existing.projectId || meta?.projectId,
      tags: mergedTags,
      updatedAt: now
    }

    store.items = store.items.map((item) => (item.id === existing.id ? updatedItem : item))
    this.writeStore(store)
    this.emitChanged()
    return this.hydrateItem(updatedItem)
  }

  addUploadedFileFromPath(sourcePath: string, meta?: LibraryUploadMeta): LibraryFileItem {
    if (!sourcePath || typeof sourcePath !== 'string') {
      throw new Error('Caminho de arquivo inválido.')
    }
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Arquivo não encontrado: ${sourcePath}`)
    }
    const realSource = fs.realpathSync(sourcePath)
    const stat = fs.statSync(realSource)
    if (!stat.isFile()) {
      throw new Error('Apenas arquivos regulares podem ser adicionados à biblioteca.')
    }

    const originalName = path.basename(realSource)
    assertWithinSizeLimit(stat.size, originalName)

    const sha256 = computeFileSha256(realSource)
    const store = this.readStore()
    const existing = this.findUploadedDuplicateBySha256(store.items, sha256)
    if (existing) {
      return this.reuseExistingUploadedItem(store, existing, meta)
    }

    this.ensureDirs()
    const id = generateLibraryItemId()
    const sanitizedName = sanitizeFileName(originalName)
    const versionDir = path.join(LIBRARY_FILES_DIR, id, 'v1')
    fs.mkdirSync(versionDir, { recursive: true })
    const destPath = path.join(versionDir, sanitizedName)
    fs.copyFileSync(realSource, destPath)

    const { extension, category, mimeType } = classifyFile(sanitizedName)
    const now = new Date().toISOString()

    const versionEntry: LibraryFileVersion = {
      version: 1,
      storedPath: destPath,
      size: stat.size,
      sha256,
      createdAt: now,
      sessionId: meta?.sessionId,
      model: meta?.model,
      cli: meta?.cli
    }

    const item: LibraryFileItem = {
      id,
      name: sanitizedName,
      extension,
      mimeType,
      category,
      size: stat.size,
      origin: 'uploaded',
      sessionId: meta?.sessionId,
      sessionIds: meta?.sessionId ? [meta.sessionId] : undefined,
      projectId: meta?.projectId,
      model: meta?.model,
      cli: meta?.cli,
      versions: [versionEntry],
      favorite: false,
      tags: sanitizeTags(meta?.tags),
      createdAt: now,
      updatedAt: now
    }

    store.items = [item, ...store.items]
    this.writeStore(store)
    this.emitChanged()
    return item
  }

  addUploadedFileFromBuffer(
    name: string,
    data: Uint8Array | Buffer | ArrayBuffer | number[],
    meta?: LibraryUploadMeta,
    explicitMimeType?: string
  ): LibraryFileItem {
    const buffer = toNodeBuffer(data)
    const sanitizedName = sanitizeFileName(name || 'arquivo')
    assertWithinSizeLimit(buffer.byteLength, sanitizedName)

    const sha256 = computeBufferSha256(buffer)
    const store = this.readStore()
    const existing = this.findUploadedDuplicateBySha256(store.items, sha256)
    if (existing) {
      return this.reuseExistingUploadedItem(store, existing, meta)
    }

    this.ensureDirs()
    const id = generateLibraryItemId()
    const versionDir = path.join(LIBRARY_FILES_DIR, id, 'v1')
    fs.mkdirSync(versionDir, { recursive: true })
    const destPath = path.join(versionDir, sanitizedName)
    fs.writeFileSync(destPath, buffer)

    const classified = classifyFile(sanitizedName)
    const cleanedExplicitMime = explicitMimeType?.trim() || ''
    const mimeType =
      cleanedExplicitMime && cleanedExplicitMime !== 'application/octet-stream'
        ? cleanedExplicitMime
        : classified.mimeType
    let category = classified.category
    if (category === 'other' && mimeType) {
      const lowerMime = mimeType.toLowerCase()
      if (lowerMime.startsWith('image/')) category = 'image'
      else if (lowerMime.startsWith('audio/')) category = 'audio'
      else if (lowerMime === 'application/pdf') category = 'document'
      else if (lowerMime === 'text/csv' || lowerMime === 'text/tab-separated-values') {
        category = 'spreadsheet'
      }
    }
    const { extension } = classified
    const now = new Date().toISOString()

    const versionEntry: LibraryFileVersion = {
      version: 1,
      storedPath: destPath,
      size: buffer.byteLength,
      sha256,
      createdAt: now,
      sessionId: meta?.sessionId,
      model: meta?.model,
      cli: meta?.cli
    }

    const item: LibraryFileItem = {
      id,
      name: sanitizedName,
      extension,
      mimeType,
      category,
      size: buffer.byteLength,
      origin: 'uploaded',
      sessionId: meta?.sessionId,
      sessionIds: meta?.sessionId ? [meta.sessionId] : undefined,
      projectId: meta?.projectId,
      model: meta?.model,
      cli: meta?.cli,
      versions: [versionEntry],
      favorite: false,
      tags: sanitizeTags(meta?.tags),
      createdAt: now,
      updatedAt: now
    }

    store.items = [item, ...store.items]
    this.writeStore(store)
    this.emitChanged()
    return item
  }

  recordAiGeneratedFile(
    cwd: string,
    absolutePath: string,
    meta?: LibraryUploadMeta
  ): LibraryFileItem | null {
    if (!cwd || !absolutePath) return null
    const relPath = path.relative(path.resolve(cwd), path.resolve(absolutePath))
    const safeAbsPath = resolveSafePath(cwd, relPath)

    if (!fs.existsSync(safeAbsPath)) {
      return null
    }
    const stat = fs.statSync(safeAbsPath)
    if (!stat.isFile()) {
      return null
    }

    const originalName = path.basename(safeAbsPath)
    assertWithinSizeLimit(stat.size, originalName)

    this.ensureDirs()
    const sha256 = computeFileSha256(safeAbsPath)
    const sanitizedName = sanitizeFileName(originalName)
    const { extension, category, mimeType } = classifyFile(sanitizedName)
    const now = new Date().toISOString()

    const store = this.readStore()
    const existingIndex = store.items.findIndex(
      (item) => item.origin === 'ai' && item.originalPath === safeAbsPath
    )

    if (existingIndex >= 0) {
      const existing = store.items[existingIndex]
      const latest = getLatestVersion(existing)
      if (latest && latest.sha256 === sha256) {
        return this.hydrateItem(existing)
      }

      const nextVersion = latest ? latest.version + 1 : 1
      const versionDir = path.join(LIBRARY_FILES_DIR, existing.id, `v${nextVersion}`)
      fs.mkdirSync(versionDir, { recursive: true })
      const destPath = path.join(versionDir, sanitizedName)
      fs.copyFileSync(safeAbsPath, destPath)

      const newVersion: LibraryFileVersion = {
        version: nextVersion,
        storedPath: destPath,
        size: stat.size,
        sha256,
        createdAt: now,
        sessionId: meta?.sessionId,
        model: meta?.model,
        cli: meta?.cli
      }

      const updatedItem: LibraryFileItem = {
        ...existing,
        name: sanitizedName,
        extension,
        mimeType,
        category,
        size: stat.size,
        sessionId: meta?.sessionId ?? existing.sessionId,
        projectId: meta?.projectId ?? existing.projectId,
        model: meta?.model ?? existing.model,
        cli: meta?.cli ?? existing.cli,
        versions: [...existing.versions, newVersion],
        updatedAt: now
      }

      store.items[existingIndex] = updatedItem
      this.writeStore(store)
      this.emitChanged()
      return { ...updatedItem, sourceStatus: 'synced' }
    }

    const id = generateLibraryItemId()
    const versionDir = path.join(LIBRARY_FILES_DIR, id, 'v1')
    fs.mkdirSync(versionDir, { recursive: true })
    const destPath = path.join(versionDir, sanitizedName)
    fs.copyFileSync(safeAbsPath, destPath)

    const versionEntry: LibraryFileVersion = {
      version: 1,
      storedPath: destPath,
      size: stat.size,
      sha256,
      createdAt: now,
      sessionId: meta?.sessionId,
      model: meta?.model,
      cli: meta?.cli
    }

    const newItem: LibraryFileItem = {
      id,
      name: sanitizedName,
      extension,
      mimeType,
      category,
      size: stat.size,
      origin: 'ai',
      sessionId: meta?.sessionId,
      projectId: meta?.projectId,
      model: meta?.model,
      cli: meta?.cli,
      originalPath: safeAbsPath,
      versions: [versionEntry],
      favorite: false,
      tags: sanitizeTags(meta?.tags),
      createdAt: now,
      updatedAt: now
    }

    store.items = [newItem, ...store.items]
    this.writeStore(store)
    this.emitChanged()
    return { ...newItem, sourceStatus: 'synced' }
  }

  updateItem(id: string, patch: { favorite?: boolean; tags?: string[] }): LibraryFileItem {
    const safeId = sanitizeItemId(id)
    const store = this.readStore()
    const index = store.items.findIndex((item) => item.id === safeId)
    if (index < 0) {
      throw new Error(`Arquivo não encontrado na biblioteca: ${id}`)
    }

    const existing = store.items[index]
    const updated: LibraryFileItem = {
      ...existing,
      favorite: typeof patch.favorite === 'boolean' ? patch.favorite : existing.favorite,
      tags: patch.tags !== undefined ? sanitizeTags(patch.tags) : existing.tags,
      updatedAt: new Date().toISOString()
    }

    store.items[index] = updated
    this.writeStore(store)
    this.emitChanged()
    return this.hydrateItem(updated)
  }

  removeItem(id: string): { ok: boolean } {
    const safeId = sanitizeItemId(id)
    this.ensureDirs()

    const store = this.readStore()
    const nextItems = store.items.filter((item) => item.id !== safeId)
    store.items = nextItems
    this.writeStore(store)

    // Strictly delete ONLY ~/.winess/library/files/<id>/ — never touch original project files.
    const realFilesRoot = fs.realpathSync(LIBRARY_FILES_DIR)
    const safeItemDir = resolveSafePath(LIBRARY_FILES_DIR, safeId)
    if (safeItemDir !== realFilesRoot && fs.existsSync(safeItemDir)) {
      fs.rmSync(safeItemDir, { recursive: true, force: true })
    }

    this.emitChanged()
    return { ok: true }
  }

  resolveSafeVersionPath(
    id: string,
    version?: number
  ): {
    item: LibraryFileItem
    versionEntry: LibraryFileVersion
    safePath: string
  } {
    const safeId = sanitizeItemId(id)
    this.ensureDirs()

    const store = this.readStore()
    const item = store.items.find((entry) => entry.id === safeId)
    if (!item) {
      throw new Error(`Arquivo não encontrado na biblioteca: ${id}`)
    }

    const versionEntry =
      typeof version === 'number'
        ? item.versions.find((v) => v.version === version)
        : getLatestVersion(item)

    if (!versionEntry) {
      throw new Error(`Versão ${version ?? 'mais recente'} não encontrada para "${item.name}".`)
    }

    const realFilesRoot = fs.realpathSync(LIBRARY_FILES_DIR)
    const relPath = path.relative(realFilesRoot, path.resolve(versionEntry.storedPath))
    const safePath = resolveSafePath(LIBRARY_FILES_DIR, relPath)

    if (!fs.existsSync(safePath) || !fs.statSync(safePath).isFile()) {
      throw new Error(`Cópia local do arquivo "${item.name}" não foi encontrada na biblioteca.`)
    }

    return {
      item: this.hydrateItem(item),
      versionEntry,
      safePath
    }
  }

  private buildMediaUrl(safePath: string): string {
    const realFilesRoot = fs.realpathSync(LIBRARY_FILES_DIR)
    const rel = path.relative(realFilesRoot, safePath)
    const segments = rel
      .split(path.sep)
      .filter((seg) => seg.length > 0)
      .map((seg) => encodeURIComponent(seg))
    return `winess-lib://file/${segments.join('/')}`
  }

  readPreview(id: string, version?: number): LibraryPreviewResult {
    const { item, versionEntry, safePath } = this.resolveSafeVersionPath(id, version)
    const size = versionEntry.size
    const mimeType = item.mimeType

    if (item.category === 'image') {
      return {
        kind: 'image',
        mediaUrl: this.buildMediaUrl(safePath),
        mimeType,
        size
      }
    }

    if (item.extension === '.pdf' || mimeType === 'application/pdf') {
      return {
        kind: 'pdf',
        mediaUrl: this.buildMediaUrl(safePath),
        mimeType: 'application/pdf',
        size
      }
    }

    if (item.category === 'audio') {
      return {
        kind: 'audio',
        mediaUrl: this.buildMediaUrl(safePath),
        mimeType,
        size
      }
    }

    if (item.extension === '.csv' || item.extension === '.tsv') {
      const { content, truncated } = readTextSlice(safePath, MAX_PREVIEW_TEXT_BYTES)
      const csvRows = parseCsvRows(content, item.extension === '.tsv')
      return {
        kind: 'csv',
        content,
        csvRows,
        mimeType,
        size,
        truncated
      }
    }

    if (isBinaryFile(safePath)) {
      return {
        kind: 'binary',
        isBinary: true,
        mimeType,
        size
      }
    }

    const { content, truncated } = readTextSlice(safePath, MAX_PREVIEW_TEXT_BYTES)
    return {
      kind: 'code',
      content,
      mimeType,
      size,
      truncated
    }
  }
}

export const libraryStorage = new LibraryStorage()
