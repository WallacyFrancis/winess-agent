import crypto from 'crypto'
import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import {
  buildSyntheticAddedDiff,
  isIgnoredRelativePath,
  KANBAN_CHANGES_GIT_TIMEOUT_MS,
  KANBAN_CHANGES_MAX_DIFF_BYTES,
  KANBAN_CHANGES_MAX_DIFF_LINES,
  KANBAN_CHANGES_MAX_FILES_PER_CARD,
  KANBAN_CHANGES_MAX_HASH_BYTES,
  KANBAN_CHANGES_MAX_LINE_COUNT_BYTES,
  KANBAN_CHANGES_MAX_RAM_SNAPSHOT_BYTES,
  KANBAN_CHANGES_MAX_RAM_TOTAL_BYTES,
  KANBAN_CHANGES_MAX_SCAN_FILES,
  KanbanCardChangesSummary,
  KanbanChangedFileEntry,
  KanbanChangesShowFolderResult,
  KanbanFileChangeStatus,
  KanbanFileDiffResult,
  mergeCardFileChanges,
  normalizeRelativePath,
  parseGitNumstatZ,
  truncateDiffLines,
  validateKanbanCardRef,
  validateKanbanFileAction
} from '../../shared/kanbanChanges'
import type { OpenEditorResult, Project } from '../../renderer/src/types'
import { isBinaryFile, openProjectFileInEditor, resolveSafePath } from '../fs'
import { KANBAN_CHANGES_PATH, storageManager, writeJsonAtomic } from '../storage'
import { maskSecrets, vaultService } from '../vault'

const execFileAsync = promisify(execFile)

const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const FS_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'out',
  'build',
  '.cache',
  '.winess'
])

interface KanbanChangesStoreFile {
  version: 1
  cards: Record<string, KanbanCardChangesSummary>
}

interface FileSignature {
  exists: boolean
  size: number
  mtimeMs: number
  sha256?: string
  textPreview?: string
}

interface GitDirtyEntry {
  relPath: string
  status: KanbanFileChangeStatus
  oldPath?: string
  sig: FileSignature
}

export interface KanbanChangesCaptureSession {
  finish: () => Promise<KanbanCardChangesSummary | null>
  cancel: () => void
}

export interface KanbanChangesServiceDeps {
  storePath?: string
  maxScanFiles?: number
  getProjects?: () => Project[]
  getEditorCommand?: () => string | undefined
  getKnownSecrets?: () => string[]
  openEditor?: (
    projectRoot: string,
    relativePath: string,
    editorCommand?: string
  ) => Promise<OpenEditorResult>
  showItemInFolder?: (fullPath: string) => void
  openPath?: (fullPath: string) => Promise<string>
  onUpdated?: (summary: KanbanCardChangesSummary) => void
}

function makeCardKey(projectId: string, cardId: string): string {
  return `${projectId}::${cardId}`
}

async function runGit(
  cwd: string,
  args: string[]
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync('git', ['--no-optional-locks', ...args], {
      cwd,
      timeout: KANBAN_CHANGES_GIT_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        LC_ALL: 'C'
      }
    })
    return { ok: true, stdout: res.stdout || '', stderr: res.stderr || '' }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string }
    return {
      ok: false,
      stdout: typeof e?.stdout === 'string' ? e.stdout : '',
      stderr: typeof e?.stderr === 'string' ? e.stderr : ''
    }
  }
}

function hashFileSha256(filePath: string, size: number): string | undefined {
  if (size > KANBAN_CHANGES_MAX_HASH_BYTES) return undefined
  try {
    const hash = crypto.createHash('sha256')
    const buf = fs.readFileSync(filePath)
    hash.update(buf)
    return hash.digest('hex')
  } catch {
    return undefined
  }
}

function readTextPreview(
  filePath: string,
  size: number,
  remainingRamBytes: { value: number }
): string | undefined {
  if (size > KANBAN_CHANGES_MAX_RAM_SNAPSHOT_BYTES) return undefined
  if (remainingRamBytes.value < size) return undefined
  if (isBinaryFile(filePath)) return undefined
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    remainingRamBytes.value -= size
    return content
  } catch {
    return undefined
  }
}

function inspectFileSignature(
  fullPath: string,
  remainingRamBytes?: { value: number }
): FileSignature {
  try {
    const stat = fs.lstatSync(fullPath)
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { exists: false, size: 0, mtimeMs: 0 }
    }
    const sha256 = hashFileSha256(fullPath, stat.size)
    const textPreview = remainingRamBytes
      ? readTextPreview(fullPath, stat.size, remainingRamBytes)
      : undefined
    return {
      exists: true,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      sha256,
      textPreview
    }
  } catch {
    return { exists: false, size: 0, mtimeMs: 0 }
  }
}

function signaturesEqual(a: FileSignature, b: FileSignature): boolean {
  if (a.exists !== b.exists) return false
  if (!a.exists && !b.exists) return true
  if (a.size !== b.size) return false
  if (a.sha256 && b.sha256) return a.sha256 === b.sha256
  return a.mtimeMs === b.mtimeMs
}

function countLinesAndBinary(fullPath: string): { lines?: number; binary: boolean } {
  try {
    const stat = fs.lstatSync(fullPath)
    if (!stat.isFile() || stat.isSymbolicLink()) return { binary: false }
    if (isBinaryFile(fullPath)) return { binary: true }
    if (stat.size > KANBAN_CHANGES_MAX_LINE_COUNT_BYTES) return { binary: false }
    const content = fs.readFileSync(fullPath, 'utf-8').replace(/\r\n/g, '\n')
    if (!content) return { lines: 0, binary: false }
    const parts = content.split('\n')
    if (parts.length > 1 && parts[parts.length - 1] === '') {
      parts.pop()
    }
    return { lines: parts.length, binary: false }
  } catch {
    return { binary: false }
  }
}

function computeLineDeltaFromMemory(
  beforeText: string,
  afterText: string
): { additions: number; deletions: number } {
  const beforeLines = beforeText.replace(/\r\n/g, '\n').split('\n')
  const afterLines = afterText.replace(/\r\n/g, '\n').split('\n')
  const beforeCounts = new Map<string, number>()
  for (const line of beforeLines) {
    beforeCounts.set(line, (beforeCounts.get(line) || 0) + 1)
  }
  let common = 0
  for (const line of afterLines) {
    const c = beforeCounts.get(line) || 0
    if (c > 0) {
      common += 1
      beforeCounts.set(line, c - 1)
    }
  }
  return {
    additions: Math.max(0, afterLines.length - common),
    deletions: Math.max(0, beforeLines.length - common)
  }
}

function mapPorcelainStatus(xy: string): KanbanFileChangeStatus {
  const x = xy[0] || ' '
  const y = xy[1] || ' '
  if (x === '?' || y === '?' || x === 'A' || y === 'A') return 'added'
  if (x === 'D' || y === 'D') return 'deleted'
  if (x === 'R' || y === 'R') return 'renamed'
  return 'modified'
}

function parsePorcelainZ(
  output: string,
  toProjectRel: (gitRel: string) => string | null
): Array<{ relPath: string; status: KanbanFileChangeStatus; oldPath?: string }> {
  if (!output) return []
  const tokens = output.split('\0')
  const entries: Array<{ relPath: string; status: KanbanFileChangeStatus; oldPath?: string }> = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]
    if (!token || token.length < 4) {
      i += 1
      continue
    }
    const xy = token.slice(0, 2)
    const rawPath = token.slice(3)
    const status = mapPorcelainStatus(xy)
    let oldPath: string | undefined
    if (xy[0] === 'R' || xy[0] === 'C') {
      const nextToken = tokens[i + 1]
      if (nextToken) {
        oldPath = toProjectRel(nextToken) ?? undefined
      }
      i += 2
    } else {
      i += 1
    }

    const relPath = toProjectRel(rawPath)
    if (!relPath || isIgnoredRelativePath(relPath)) continue
    entries.push({ relPath, status, oldPath })
  }
  return entries
}

function parseNameStatusZ(
  output: string,
  toProjectRel: (gitRel: string) => string | null
): Array<{ relPath: string; status: KanbanFileChangeStatus; oldPath?: string }> {
  if (!output) return []
  const tokens = output.split('\0')
  const entries: Array<{ relPath: string; status: KanbanFileChangeStatus; oldPath?: string }> = []
  let i = 0
  while (i < tokens.length) {
    const code = tokens[i]
    if (!code) {
      i += 1
      continue
    }
    const letter = code[0]
    if (letter === 'R' || letter === 'C') {
      const oldRaw = tokens[i + 1]
      const newRaw = tokens[i + 2]
      i += 3
      const relPath = newRaw ? toProjectRel(newRaw) : null
      const oldPath = oldRaw ? toProjectRel(oldRaw) ?? undefined : undefined
      if (relPath && !isIgnoredRelativePath(relPath)) {
        entries.push({
          relPath,
          status: letter === 'R' ? 'renamed' : 'added',
          oldPath: letter === 'R' ? oldPath : undefined
        })
      }
      continue
    }

    const fileRaw = tokens[i + 1]
    i += 2
    const relPath = fileRaw ? toProjectRel(fileRaw) : null
    if (!relPath || isIgnoredRelativePath(relPath)) continue
    let status: KanbanFileChangeStatus = 'modified'
    if (letter === 'A') status = 'added'
    else if (letter === 'D') status = 'deleted'
    entries.push({ relPath, status })
  }
  return entries
}

export class KanbanChangesService {
  private readonly storePath: string
  private readonly maxScanFiles: number
  private readonly getProjects: () => Project[]
  private readonly getEditorCommand: () => string | undefined
  private readonly getKnownSecrets: () => string[]
  private readonly openEditorFn: (
    projectRoot: string,
    relativePath: string,
    editorCommand?: string
  ) => Promise<OpenEditorResult>
  private showItemInFolderFn?: (fullPath: string) => void
  private openPathFn?: (fullPath: string) => Promise<string>
  private onUpdatedCb?: (summary: KanbanCardChangesSummary) => void

  constructor(deps: KanbanChangesServiceDeps = {}) {
    this.storePath = deps.storePath || KANBAN_CHANGES_PATH
    this.maxScanFiles = deps.maxScanFiles ?? KANBAN_CHANGES_MAX_SCAN_FILES
    this.getProjects = deps.getProjects || (() => storageManager.getProjects())
    this.getEditorCommand =
      deps.getEditorCommand || (() => storageManager.getConfig()?.editorCommand)
    this.getKnownSecrets = deps.getKnownSecrets || (() => vaultService.getKnownSecretValues())
    this.openEditorFn = deps.openEditor || openProjectFileInEditor
    this.showItemInFolderFn = deps.showItemInFolder
    this.openPathFn = deps.openPath
    this.onUpdatedCb = deps.onUpdated
  }

  setOnUpdated(cb: (summary: KanbanCardChangesSummary) => void): void {
    this.onUpdatedCb = cb
  }

  setShellHandlers(handlers: {
    showItemInFolder: (fullPath: string) => void
    openPath: (fullPath: string) => Promise<string>
  }): void {
    this.showItemInFolderFn = handlers.showItemInFolder
    this.openPathFn = handlers.openPath
  }

  private readStore(): KanbanChangesStoreFile {
    try {
      if (!fs.existsSync(this.storePath)) {
        return { version: 1, cards: {} }
      }
      const raw = fs.readFileSync(this.storePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<KanbanChangesStoreFile>
      if (!parsed || typeof parsed !== 'object' || !parsed.cards || typeof parsed.cards !== 'object') {
        return { version: 1, cards: {} }
      }
      return { version: 1, cards: parsed.cards }
    } catch {
      return { version: 1, cards: {} }
    }
  }

  private writeStore(store: KanbanChangesStoreFile): void {
    const dir = path.dirname(this.storePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    writeJsonAtomic(this.storePath, store)
  }

  getCardChanges(rawRef: unknown): KanbanCardChangesSummary | null {
    const ref = validateKanbanCardRef(rawRef)
    const store = this.readStore()
    return store.cards[makeCardKey(ref.projectId, ref.cardId)] || null
  }

  removeProjectChanges(projectId: string): void {
    const store = this.readStore()
    let changed = false
    const nextCards: Record<string, KanbanCardChangesSummary> = {}
    for (const [key, summary] of Object.entries(store.cards)) {
      if (summary.projectId === projectId || key.startsWith(`${projectId}::`)) {
        changed = true
        continue
      }
      nextCards[key] = summary
    }
    if (changed) {
      this.writeStore({ version: 1, cards: nextCards })
    }
  }

  async beginCapture(
    projectId: string,
    cardId: string,
    projectRoot: string
  ): Promise<KanbanChangesCaptureSession | null> {
    try {
      const ref = validateKanbanCardRef({ projectId, cardId })
      const realRoot = resolveSafePath(projectRoot, '')

      const topRes = await runGit(realRoot, ['rev-parse', '--show-toplevel'])
      if (topRes.ok && topRes.stdout.trim()) {
        const realTopLevel = fs.realpathSync(topRes.stdout.trim())
        const relFromTop = path.relative(realTopLevel, realRoot).replace(/\\/g, '/')
        const subPrefix = relFromTop && relFromTop !== '.' ? `${relFromTop}/` : ''

        const toProjectRel = (gitRel: string): string | null => {
          const norm = normalizeRelativePath(gitRel)
          if (!subPrefix) return norm
          if (!norm.startsWith(subPrefix)) return null
          return norm.slice(subPrefix.length) || null
        }

        const headRes = await runGit(realRoot, ['rev-parse', '--verify', 'HEAD'])
        const headSha = headRes.ok ? headRes.stdout.trim() : null

        const statusRes = await runGit(realRoot, [
          'status',
          '--porcelain=v1',
          '-z',
          '--untracked-files=all',
          '--',
          '.'
        ])

        const remainingRam = { value: KANBAN_CHANGES_MAX_RAM_TOTAL_BYTES }
        const beforeDirty = new Map<string, GitDirtyEntry>()
        if (statusRes.ok) {
          for (const item of parsePorcelainZ(statusRes.stdout, toProjectRel)) {
            const fullPath = path.join(realRoot, item.relPath)
            beforeDirty.set(item.relPath, {
              ...item,
              sig: inspectFileSignature(fullPath, remainingRam)
            })
          }
        }

        let cancelled = false
        return {
          cancel: () => {
            cancelled = true
          },
          finish: async () => {
            if (cancelled) return null
            try {
              const afterHeadRes = await runGit(realRoot, ['rev-parse', '--verify', 'HEAD'])
              const afterHeadSha = afterHeadRes.ok ? afterHeadRes.stdout.trim() : null

              const afterStatusRes = await runGit(realRoot, [
                'status',
                '--porcelain=v1',
                '-z',
                '--untracked-files=all',
                '--',
                '.'
              ])

              const incomingMap = new Map<string, KanbanChangedFileEntry>()

              // 1. Mudanças comitadas pelo agente durante a execução
              if (afterHeadSha && headSha !== afterHeadSha) {
                const baseTree = headSha || EMPTY_TREE_SHA
                const commitDiffNames = await runGit(realRoot, [
                  'diff',
                  '--name-status',
                  '-z',
                  '--no-ext-diff',
                  '--no-textconv',
                  baseTree,
                  afterHeadSha,
                  '--',
                  '.'
                ])
                const commitNumstat = await runGit(realRoot, [
                  'diff',
                  '--numstat',
                  '-z',
                  '--no-ext-diff',
                  '--no-textconv',
                  baseTree,
                  afterHeadSha,
                  '--',
                  '.'
                ])
                const numstatMap = parseGitNumstatZ(commitNumstat.stdout)
                for (const item of parseNameStatusZ(commitDiffNames.stdout, toProjectRel)) {
                  const rawStat =
                    numstatMap.get(
                      subPrefix ? `${subPrefix}${item.relPath}` : item.relPath
                    ) || numstatMap.get(item.relPath)
                  incomingMap.set(item.relPath, {
                    path: item.relPath,
                    oldPath: item.oldPath,
                    status: item.status,
                    additions: rawStat?.additions,
                    deletions: rawStat?.deletions,
                    binary: rawStat?.binary
                  })
                }
              }

              // 2. Mudanças no working tree / index ao final da execução
              const workingNumstat = afterHeadSha
                ? await runGit(realRoot, [
                    'diff',
                    '--numstat',
                    '-z',
                    '--no-ext-diff',
                    '--no-textconv',
                    afterHeadSha,
                    '--',
                    '.'
                  ])
                : { ok: false, stdout: '', stderr: '' }
              const workingStats = parseGitNumstatZ(workingNumstat.stdout)

              const afterEntries = afterStatusRes.ok
                ? parsePorcelainZ(afterStatusRes.stdout, toProjectRel)
                : []

              for (const item of afterEntries) {
                const fullPath = path.join(realRoot, item.relPath)
                const beforeEntry = beforeDirty.get(item.relPath)
                if (beforeEntry) {
                  const afterSig = inspectFileSignature(fullPath)
                  if (signaturesEqual(beforeEntry.sig, afterSig)) {
                    // Arquivo já estava sujo antes e não foi tocado pelo agente
                    continue
                  }
                  if (
                    beforeEntry.sig.textPreview !== undefined &&
                    afterSig.exists &&
                    afterSig.size <= KANBAN_CHANGES_MAX_RAM_SNAPSHOT_BYTES &&
                    !isBinaryFile(fullPath)
                  ) {
                    const afterText = fs.readFileSync(fullPath, 'utf-8')
                    const delta = computeLineDeltaFromMemory(beforeEntry.sig.textPreview, afterText)
                    incomingMap.set(item.relPath, {
                      path: item.relPath,
                      oldPath: item.oldPath,
                      status: item.status,
                      additions: delta.additions,
                      deletions: delta.deletions,
                      binary: false
                    })
                    continue
                  }
                }

                const stat =
                  workingStats.get(
                    subPrefix ? `${subPrefix}${item.relPath}` : item.relPath
                  ) || workingStats.get(item.relPath)

                if (!stat && item.status === 'added') {
                  const info = countLinesAndBinary(fullPath)
                  incomingMap.set(item.relPath, {
                    path: item.relPath,
                    status: 'added',
                    additions: info.lines,
                    deletions: info.binary ? undefined : 0,
                    binary: info.binary
                  })
                } else {
                  incomingMap.set(item.relPath, {
                    path: item.relPath,
                    oldPath: item.oldPath,
                    status: item.status,
                    additions: stat?.additions,
                    deletions: stat?.deletions,
                    binary: stat?.binary
                  })
                }
              }

              return this.persistSummary(ref.projectId, ref.cardId, {
                mode: 'git',
                baseCommit: headSha || undefined,
                lastCommit: afterHeadSha || undefined,
                incoming: Array.from(incomingMap.values())
              })
            } catch (err) {
              console.warn('[Winess KanbanChanges] Falha ao finalizar captura Git:', err)
              return null
            }
          }
        }
      }

      // Modo fallback sem Git
      const isHomeRoot = realRoot === os.homedir()
      const beforeScan = isHomeRoot
        ? { files: new Map<string, FileSignature>(), truncated: false }
        : this.scanDirectorySnapshot(realRoot)

      let cancelled = false
      return {
        cancel: () => {
          cancelled = true
        },
        finish: async () => {
          if (cancelled) return null
          try {
            if (isHomeRoot) {
              return this.persistSummary(ref.projectId, ref.cardId, {
                mode: 'fs',
                incoming: []
              })
            }
            const afterScan = this.scanDirectorySnapshot(realRoot)
            const incoming: KanbanChangedFileEntry[] = []

            for (const [relPath, afterSig] of afterScan.files.entries()) {
              const beforeSig = beforeScan.files.get(relPath)
              if (!beforeSig) {
                const info = countLinesAndBinary(path.join(realRoot, relPath))
                incoming.push({
                  path: relPath,
                  status: 'added',
                  additions: info.lines,
                  deletions: info.binary ? undefined : 0,
                  binary: info.binary
                })
              } else if (!signaturesEqual(beforeSig, afterSig)) {
                incoming.push({
                  path: relPath,
                  status: 'modified',
                  binary: isBinaryFile(path.join(realRoot, relPath))
                })
              }
            }

            for (const relPath of beforeScan.files.keys()) {
              if (!afterScan.files.has(relPath)) {
                incoming.push({
                  path: relPath,
                  status: 'deleted'
                })
              }
            }

            const truncated = beforeScan.truncated || afterScan.truncated
            return this.persistSummary(ref.projectId, ref.cardId, {
              mode: 'fs',
              scanTruncated: truncated || undefined,
              notice: truncated
                ? `Limite de ${this.maxScanFiles} arquivos atingido na varredura sem Git.`
                : undefined,
              incoming
            })
          } catch (err) {
            console.warn('[Winess KanbanChanges] Falha ao finalizar captura FS:', err)
            return null
          }
        }
      }
    } catch (err) {
      console.warn('[Winess KanbanChanges] Falha ao iniciar captura:', err)
      return null
    }
  }

  private scanDirectorySnapshot(realRoot: string): {
    files: Map<string, FileSignature>
    truncated: boolean
  } {
    const files = new Map<string, FileSignature>()
    let truncated = false
    const stack: string[] = [realRoot]

    while (stack.length > 0) {
      const dir = stack.pop() as string
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }

      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const fullPath = path.join(dir, entry.name)
        let stat: fs.Stats
        try {
          stat = fs.lstatSync(fullPath)
        } catch {
          continue
        }
        if (stat.isSymbolicLink()) continue

        if (stat.isDirectory()) {
          if (!FS_IGNORED_DIRS.has(entry.name)) {
            stack.push(fullPath)
          }
          continue
        }

        if (!stat.isFile()) continue
        if (files.size >= this.maxScanFiles) {
          truncated = true
          return { files, truncated }
        }

        const relPath = normalizeRelativePath(path.relative(realRoot, fullPath))
        if (!relPath || isIgnoredRelativePath(relPath)) continue
        files.set(relPath, {
          exists: true,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          sha256: hashFileSha256(fullPath, stat.size)
        })
      }
    }

    return { files, truncated }
  }

  private persistSummary(
    projectId: string,
    cardId: string,
    data: {
      mode: 'git' | 'fs'
      baseCommit?: string
      lastCommit?: string
      scanTruncated?: boolean
      notice?: string
      incoming: KanbanChangedFileEntry[]
    }
  ): KanbanCardChangesSummary {
    const store = this.readStore()
    const key = makeCardKey(projectId, cardId)
    const existing = store.cards[key]
    const mergedFiles = mergeCardFileChanges(existing?.files || [], data.incoming).slice(
      0,
      KANBAN_CHANGES_MAX_FILES_PER_CARD
    )

    const summary: KanbanCardChangesSummary = {
      projectId,
      cardId,
      mode: data.mode,
      baseCommit: existing?.baseCommit || data.baseCommit,
      lastCommit: data.lastCommit ?? existing?.lastCommit,
      capturedAt: new Date().toISOString(),
      runCount: (existing?.runCount || 0) + 1,
      scanTruncated: data.scanTruncated,
      notice: data.notice,
      files: mergedFiles
    }

    store.cards[key] = summary
    this.writeStore(store)
    this.onUpdatedCb?.(summary)
    return summary
  }

  private resolveProject(projectId: string): Project | null {
    return this.getProjects().find((p) => p.id === projectId) || null
  }

  async getFileDiff(rawPayload: unknown): Promise<KanbanFileDiffResult> {
    const payload = validateKanbanFileAction(rawPayload)
    const project = this.resolveProject(payload.projectId)
    if (!project) {
      return {
        ok: false,
        kind: 'unavailable',
        relativePath: payload.relativePath,
        message: 'Projeto não encontrado.'
      }
    }

    const summary = this.getCardChanges({
      projectId: payload.projectId,
      cardId: payload.cardId
    })
    const entry = summary?.files.find((f) => f.path === payload.relativePath)
    if (!summary || !entry) {
      return {
        ok: false,
        kind: 'unavailable',
        relativePath: payload.relativePath,
        message: 'Arquivo não consta nas alterações registradas deste cartão.'
      }
    }

    const safePath = resolveSafePath(project.path, payload.relativePath)
    if (entry.status === 'deleted' || !fs.existsSync(safePath)) {
      return {
        ok: false,
        kind: 'deleted',
        relativePath: payload.relativePath,
        message: 'Arquivo removido durante a execução.'
      }
    }

    const stat = fs.lstatSync(safePath)
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return {
        ok: false,
        kind: 'unavailable',
        relativePath: payload.relativePath,
        message: 'O caminho selecionado não é um arquivo regular.'
      }
    }

    if (stat.size > KANBAN_CHANGES_MAX_DIFF_BYTES) {
      return {
        ok: false,
        kind: 'too_large',
        relativePath: payload.relativePath,
        message: 'Arquivo grande demais para exibir o diff inline (> 256 KB).'
      }
    }

    if (entry.binary || isBinaryFile(safePath)) {
      return {
        ok: false,
        kind: 'binary',
        relativePath: payload.relativePath,
        message: 'Arquivo binário — visualização de diff indisponível.'
      }
    }

    let rawDiff = ''
    let truncated = false

    if (summary.mode === 'git' && entry.status !== 'added') {
      const realRoot = resolveSafePath(project.path, '')
      const baseRef = summary.baseCommit || 'HEAD'
      const gitArgs = [
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--unified=3',
        baseRef,
        '--',
        payload.relativePath
      ]
      const diffRes = await runGit(realRoot, gitArgs)
      if (diffRes.ok && diffRes.stdout.trim()) {
        const sliced = truncateDiffLines(
          diffRes.stdout,
          KANBAN_CHANGES_MAX_DIFF_LINES,
          KANBAN_CHANGES_MAX_DIFF_BYTES
        )
        rawDiff = sliced.diff
        truncated = sliced.truncated
      }
    }

    if (!rawDiff) {
      const content = fs.readFileSync(safePath, 'utf-8')
      const synthetic = buildSyntheticAddedDiff(payload.relativePath, content)
      rawDiff = synthetic.diff
      truncated = synthetic.truncated
    }

    const masked = maskSecrets(rawDiff, this.getKnownSecrets())
    return {
      ok: true,
      kind: 'diff',
      relativePath: payload.relativePath,
      diff: masked,
      truncated
    }
  }

  async openInEditor(rawPayload: unknown): Promise<OpenEditorResult> {
    const payload = validateKanbanFileAction(rawPayload)
    const project = this.resolveProject(payload.projectId)
    if (!project) {
      return { ok: false, error: 'Projeto não encontrado.' }
    }
    const summary = this.getCardChanges({
      projectId: payload.projectId,
      cardId: payload.cardId
    })
    const entry = summary?.files.find((f) => f.path === payload.relativePath)
    if (!entry) {
      return { ok: false, error: 'Arquivo não consta nas alterações deste cartão.' }
    }
    if (entry.status === 'deleted') {
      return { ok: false, error: 'Arquivo removido não pode ser aberto no editor.' }
    }
    return this.openEditorFn(project.path, payload.relativePath, this.getEditorCommand())
  }

  async showInFolder(rawPayload: unknown): Promise<KanbanChangesShowFolderResult> {
    const payload = validateKanbanFileAction(rawPayload)
    const project = this.resolveProject(payload.projectId)
    if (!project) {
      return { ok: false, error: 'Projeto não encontrado.' }
    }

    const realRoot = resolveSafePath(project.path, '')
    const safePath = resolveSafePath(project.path, payload.relativePath)

    if (fs.existsSync(safePath)) {
      if (!this.showItemInFolderFn) {
        return { ok: false, error: 'Ação indisponível neste ambiente.' }
      }
      this.showItemInFolderFn(safePath)
      return { ok: true }
    }

    // Para arquivo removido, abre o diretório pai existente contido em project.path
    let currentDir = path.dirname(safePath)
    while (currentDir.length >= realRoot.length) {
      if (fs.existsSync(currentDir)) {
        const realDir = fs.realpathSync(currentDir)
        const rel = path.relative(realRoot, realDir)
        if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
          if (!this.openPathFn) {
            return { ok: false, error: 'Ação indisponível neste ambiente.' }
          }
          const openErr = await this.openPathFn(realDir)
          if (openErr) {
            return { ok: false, error: openErr }
          }
          return { ok: true }
        }
      }
      const parent = path.dirname(currentDir)
      if (parent === currentDir) break
      currentDir = parent
    }

    return { ok: false, error: 'Pasta do arquivo não encontrada.' }
  }
}

export const kanbanChangesService = new KanbanChangesService()
