// Módulo puro (sem Node/DOM): tipos, limites, validadores IPC e agregação de mudanças do Kanban.

export type KanbanFileChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed'
export type KanbanChangesTrackMode = 'git' | 'fs'

export interface KanbanChangedFileEntry {
  path: string
  oldPath?: string
  status: KanbanFileChangeStatus
  additions?: number
  deletions?: number
  binary?: boolean
}

export interface KanbanCardChangesSummary {
  projectId: string
  cardId: string
  mode: KanbanChangesTrackMode
  baseCommit?: string
  lastCommit?: string
  capturedAt: string
  runCount: number
  scanTruncated?: boolean
  notice?: string
  files: KanbanChangedFileEntry[]
}

export type KanbanFileDiffKind = 'diff' | 'binary' | 'deleted' | 'too_large' | 'unavailable'

export interface KanbanFileDiffResult {
  ok: boolean
  kind: KanbanFileDiffKind
  relativePath: string
  diff?: string
  truncated?: boolean
  message?: string
}

export interface KanbanCardRef {
  projectId: string
  cardId: string
}

export interface KanbanFileActionPayload {
  projectId: string
  cardId: string
  relativePath: string
}

export interface KanbanChangesShowFolderResult {
  ok: boolean
  error?: string
}

export const KANBAN_CHANGES_MAX_SCAN_FILES = 5000
export const KANBAN_CHANGES_MAX_HASH_BYTES = 5 * 1024 * 1024 // 5 MB
export const KANBAN_CHANGES_MAX_LINE_COUNT_BYTES = 1024 * 1024 // 1 MB
export const KANBAN_CHANGES_MAX_RAM_SNAPSHOT_BYTES = 128 * 1024 // 128 KB por arquivo
export const KANBAN_CHANGES_MAX_RAM_TOTAL_BYTES = 2 * 1024 * 1024 // 2 MB totais
export const KANBAN_CHANGES_MAX_DIFF_BYTES = 256 * 1024 // 256 KB
export const KANBAN_CHANGES_MAX_DIFF_LINES = 400
export const KANBAN_CHANGES_MAX_FILES_PER_CARD = 500
export const KANBAN_CHANGES_GIT_TIMEOUT_MS = 5000

const MAX_ID_LENGTH = 200
const MAX_REL_PATH_LENGTH = 1000

export function normalizeRelativePath(input: string): string {
  let normalized = input.replace(/\\/g, '/').trim()
  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2)
  }
  while (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }
  return normalized
}

export function isIgnoredRelativePath(targetPath: string): boolean {
  if (!targetPath) return false
  const segments = normalizeRelativePath(targetPath).split('/')
  return segments.some((segment) => segment === '.git' || segment === 'node_modules')
}

function assertPlainObjectWithKeys(raw: unknown, allowedKeys: readonly string[], label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${label} inválido.`)
  }
  const obj = raw as Record<string, unknown>
  const keys = Object.keys(obj)
  for (const key of keys) {
    if (!allowedKeys.includes(key)) {
      throw new Error(`${label} contém campos não permitidos.`)
    }
  }
  return obj
}

function assertValidId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${fieldName} inválido.`)
  }
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_ID_LENGTH || trimmed.includes('\0')) {
    throw new Error(`${fieldName} inválido.`)
  }
  return trimmed
}

export function validateSafeRelativePath(rawPath: unknown): string {
  if (typeof rawPath !== 'string') {
    throw new Error('Caminho relativo inválido.')
  }
  if (!rawPath || rawPath.length > MAX_REL_PATH_LENGTH || rawPath.includes('\0')) {
    throw new Error('Caminho relativo inválido.')
  }
  const slashNormalized = rawPath.replace(/\\/g, '/').trim()
  if (
    !slashNormalized ||
    slashNormalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(slashNormalized)
  ) {
    throw new Error('Caminho absoluto não é permitido.')
  }
  const segments = slashNormalized.split('/')
  if (segments.some((seg) => seg === '..')) {
    throw new Error('Traversal de diretório ("..") não é permitido.')
  }
  const normalized = normalizeRelativePath(slashNormalized)
  if (!normalized || normalized === '.') {
    throw new Error('Caminho relativo inválido.')
  }
  if (isIgnoredRelativePath(normalized)) {
    throw new Error('Caminho ignorado (.git ou node_modules) não é permitido.')
  }
  return normalized
}

export function validateKanbanCardRef(raw: unknown): KanbanCardRef {
  const obj = assertPlainObjectWithKeys(raw, ['projectId', 'cardId'], 'Referência de cartão')
  return {
    projectId: assertValidId(obj.projectId, 'projectId'),
    cardId: assertValidId(obj.cardId, 'cardId')
  }
}

export function validateKanbanFileAction(raw: unknown): KanbanFileActionPayload {
  const obj = assertPlainObjectWithKeys(
    raw,
    ['projectId', 'cardId', 'relativePath'],
    'Ação de arquivo do cartão'
  )
  return {
    projectId: assertValidId(obj.projectId, 'projectId'),
    cardId: assertValidId(obj.cardId, 'cardId'),
    relativePath: validateSafeRelativePath(obj.relativePath)
  }
}

/**
 * Mescla alterações acumuladas de rodadas anteriores com as alterações da rodada atual.
 * - added + modified => added
 * - added + deleted => removido da lista (não existia no baseline)
 * - deleted + added => modified
 * - renamed + modified => renamed (preserva oldPath)
 * - renamed + deleted => deleted em oldPath
 */
export function mergeCardFileChanges(
  previous: readonly KanbanChangedFileEntry[],
  incoming: readonly KanbanChangedFileEntry[]
): KanbanChangedFileEntry[] {
  const map = new Map<string, KanbanChangedFileEntry>()
  for (const item of previous) {
    const pathKey = normalizeRelativePath(item.path)
    if (!pathKey) continue
    map.set(pathKey, {
      ...item,
      path: pathKey,
      oldPath: item.oldPath ? normalizeRelativePath(item.oldPath) : undefined
    })
  }

  for (const rawNext of incoming) {
    const nextPath = normalizeRelativePath(rawNext.path)
    if (!nextPath) continue
    const nextOldPath = rawNext.oldPath ? normalizeRelativePath(rawNext.oldPath) : undefined

    if (rawNext.status === 'renamed' && nextOldPath) {
      const prevAtOld = map.get(nextOldPath)
      if (prevAtOld) {
        map.delete(nextOldPath)
        if (prevAtOld.status === 'added') {
          map.set(nextPath, {
            ...rawNext,
            path: nextPath,
            oldPath: undefined,
            status: 'added'
          })
          continue
        }
        const originOld = prevAtOld.oldPath || nextOldPath
        if (originOld === nextPath) {
          map.set(nextPath, {
            ...rawNext,
            path: nextPath,
            oldPath: undefined,
            status: 'modified'
          })
        } else {
          map.set(nextPath, {
            ...rawNext,
            path: nextPath,
            oldPath: originOld,
            status: 'renamed'
          })
        }
        continue
      }
      map.set(nextPath, { ...rawNext, path: nextPath, oldPath: nextOldPath })
      continue
    }

    const prev = map.get(nextPath)
    if (!prev) {
      map.set(nextPath, { ...rawNext, path: nextPath, oldPath: nextOldPath })
      continue
    }

    if (prev.status === 'added') {
      if (rawNext.status === 'deleted') {
        map.delete(nextPath)
      } else {
        map.set(nextPath, {
          ...rawNext,
          path: nextPath,
          oldPath: undefined,
          status: 'added',
          deletions: 0
        })
      }
      continue
    }

    if (prev.status === 'deleted') {
      if (rawNext.status === 'added' || rawNext.status === 'modified') {
        map.set(nextPath, {
          ...rawNext,
          path: nextPath,
          oldPath: undefined,
          status: 'modified'
        })
      } else {
        map.set(nextPath, { ...rawNext, path: nextPath })
      }
      continue
    }

    if (prev.status === 'renamed') {
      if (rawNext.status === 'deleted') {
        map.delete(nextPath)
        const originPath = prev.oldPath || nextPath
        map.set(originPath, {
          path: originPath,
          status: 'deleted',
          binary: prev.binary
        })
      } else {
        map.set(nextPath, {
          ...rawNext,
          path: nextPath,
          oldPath: prev.oldPath,
          status: 'renamed'
        })
      }
      continue
    }

    // prev.status === 'modified'
    if (rawNext.status === 'deleted') {
      map.set(nextPath, {
        path: nextPath,
        status: 'deleted',
        deletions: rawNext.deletions ?? prev.deletions,
        binary: rawNext.binary ?? prev.binary
      })
    } else {
      map.set(nextPath, {
        ...rawNext,
        path: nextPath,
        oldPath: undefined,
        status: 'modified'
      })
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(0, KANBAN_CHANGES_MAX_FILES_PER_CARD)
}

export function truncateDiffLines(
  diffText: string,
  maxLines = KANBAN_CHANGES_MAX_DIFF_LINES,
  maxBytes = KANBAN_CHANGES_MAX_DIFF_BYTES
): { diff: string; truncated: boolean } {
  let truncated = false
  let text = diffText
  if (text.length > maxBytes) {
    text = text.slice(0, maxBytes)
    truncated = true
  }
  const lines = text.split('\n')
  if (lines.length > maxLines) {
    text = lines.slice(0, maxLines).join('\n')
    truncated = true
  }
  return { diff: text, truncated }
}

export function buildSyntheticAddedDiff(
  relativePath: string,
  content: string
): { diff: string; truncated: boolean } {
  const normalized = content.replace(/\r\n/g, '\n')
  const rawLines = normalized.split('\n')
  if (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop()
  }
  const header = [
    `--- /dev/null`,
    `+++ b/${normalizeRelativePath(relativePath)}`,
    `@@ -0,0 +1,${rawLines.length} @@`
  ]
  const body = rawLines.map((line) => `+${line}`)
  return truncateDiffLines([...header, ...body].join('\n'))
}

export function parseGitNumstatZ(
  output: string
): Map<string, { additions?: number; deletions?: number; binary: boolean }> {
  const result = new Map<string, { additions?: number; deletions?: number; binary: boolean }>()
  if (!output) return result
  const tokens = output.split('\0')
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]
    if (!token) {
      i += 1
      continue
    }
    const parts = token.split('\t')
    if (parts.length < 3) {
      i += 1
      continue
    }
    const [addRaw, delRaw, ...rest] = parts
    const binary = addRaw === '-' || delRaw === '-'
    const additions = binary ? undefined : Number.parseInt(addRaw, 10)
    const deletions = binary ? undefined : Number.parseInt(delRaw, 10)
    const stats = {
      additions: Number.isFinite(additions) ? additions : undefined,
      deletions: Number.isFinite(deletions) ? deletions : undefined,
      binary
    }

    const pathPart = rest.join('\t')
    if (pathPart === '') {
      // Rename com -z: "<add>\t<del>\t\0<oldPath>\0<newPath>\0"
      const newPath = tokens[i + 2]
      if (newPath) {
        result.set(normalizeRelativePath(newPath), stats)
      }
      i += 3
    } else {
      result.set(normalizeRelativePath(pathPart), stats)
      i += 1
    }
  }
  return result
}
