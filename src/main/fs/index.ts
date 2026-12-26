import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import chokidar, { FSWatcher } from 'chokidar'

export interface FileEntry {
  name: string
  relativePath: string
  isDirectory: boolean
  size?: number
}

export interface ReadFileResult {
  content?: string
  tooLarge?: boolean
  isBinary?: boolean
  size: number
  relativePath: string
}

export interface FsChangeEvent {
  event: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir'
  path: string
  relativePath: string
}

export interface OpenEditorResult {
  ok: boolean
  error?: string
}

export interface FsWatchOptions {
  depth?: number
  extraIgnored?: (filePath: string) => boolean
  onReady?: () => void
}

/**
 * Evaluates whether any path segment is strictly '.git' or 'node_modules'.
 * Path segments are evaluated strictly, ensuring that files and directories such as
 * '.gitignore', '.github', and '.gitattributes' are NOT ignored.
 */
export function isIgnoredPath(targetPath: string): boolean {
  if (!targetPath) return false
  const segments = targetPath.replace(/\\/g, '/').split('/')
  return segments.some((segment) => segment === '.git' || segment === 'node_modules')
}

/**
 * Checks whether a file contains binary content by inspecting its first 8KB (8192 bytes)
 * for null bytes (\0).
 */
export function isBinaryFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath)
    if (stat.isDirectory()) return false
    if (stat.size === 0) return false

    const fd = fs.openSync(filePath, 'r')
    try {
      const buffer = Buffer.alloc(8192)
      const bytesRead = fs.readSync(fd, buffer, 0, 8192, 0)
      for (let i = 0; i < bytesRead; i++) {
        if (buffer[i] === 0) {
          return true
        }
      }
      return false
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

/**
 * Attempts to safely launch an editor process with spawn (shell: false, arguments as an array).
 * Returns true if the process spawned successfully, or false if the command could not be spawned.
 */
function launchEditorProcess(command: string, filePath: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const parts = command.trim().split(/\s+/)
      const bin = parts[0]
      const args = [...parts.slice(1), filePath]

      const child = spawn(bin, args, {
        detached: true,
        stdio: 'ignore',
        shell: false
      })

      let settled = false

      child.on('error', () => {
        if (!settled) {
          settled = true
          resolve(false)
        }
      })

      child.on('spawn', () => {
        if (!settled) {
          settled = true
          child.unref()
          resolve(true)
        }
      })
    } catch {
      resolve(false)
    }
  })
}

/**
 * Validates that a requested path resolves to a location strictly inside the project root.
 * Protects against directory traversal, symlink escapes, and unauthorized access.
 */
export function resolveSafePath(projectRoot: string, subPath = ''): string {
  if (!projectRoot || !fs.existsSync(projectRoot)) {
    throw new Error('Active project root directory does not exist or is missing.')
  }

  const realProjectRoot = fs.realpathSync(projectRoot)
  const target = path.resolve(realProjectRoot, subPath)

  // Verify relative path doesn't escape project root
  const rel = path.relative(realProjectRoot, target)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Access denied: path is outside active project root: ${subPath}`)
  }

  // If file/directory exists, verify realpath doesn't point outside via symlink
  if (fs.existsSync(target)) {
    const realTarget = fs.realpathSync(target)
    const relReal = path.relative(realProjectRoot, realTarget)
    if (relReal.startsWith('..') || path.isAbsolute(relReal)) {
      throw new Error(`Access denied: symlink points outside active project root: ${subPath}`)
    }
    return realTarget
  }

  return target
}

export function listProjectDirectory(projectRoot: string, relativeDir = ''): FileEntry[] {
  if (isIgnoredPath(relativeDir)) {
    return []
  }

  const resolved = resolveSafePath(projectRoot, relativeDir)
  const realProjectRoot = fs.realpathSync(projectRoot)

  const stat = fs.statSync(resolved)
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${relativeDir}`)
  }

  const entries = fs.readdirSync(resolved, { withFileTypes: true })

  // Ignore exact folder segments 'node_modules' and '.git'
  const filtered = entries.filter((entry) => entry.name !== 'node_modules' && entry.name !== '.git')

  // Sort: folders first, then alphabetical
  filtered.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1
    if (!a.isDirectory() && b.isDirectory()) return 1
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  })

  return filtered.map((entry) => {
    const fullEntryPath = path.join(resolved, entry.name)
    const relPath = path.relative(realProjectRoot, fullEntryPath)
    let size: number | undefined
    if (!entry.isDirectory()) {
      try {
        size = fs.statSync(fullEntryPath).size
      } catch {
        // Ignore stat errors for broken files
      }
    }

    return {
      name: entry.name,
      relativePath: relPath,
      isDirectory: entry.isDirectory(),
      size
    }
  })
}

export function readProjectFile(projectRoot: string, relativeFilePath: string): ReadFileResult {
  if (isIgnoredPath(relativeFilePath)) {
    throw new Error(`Acesso negado: o caminho é ignorado: ${relativeFilePath}`)
  }

  const resolved = resolveSafePath(projectRoot, relativeFilePath)
  const realProjectRoot = fs.realpathSync(projectRoot)
  const normalizedRel = path.relative(realProjectRoot, resolved)

  const stat = fs.statSync(resolved)
  if (stat.isDirectory()) {
    throw new Error(`Path is a directory, not a file: ${relativeFilePath}`)
  }

  // Max size limit: 1 MB
  const maxBytes = 1024 * 1024
  if (stat.size > maxBytes) {
    return {
      tooLarge: true,
      size: stat.size,
      relativePath: normalizedRel
    }
  }

  if (isBinaryFile(resolved)) {
    return {
      isBinary: true,
      size: stat.size,
      relativePath: normalizedRel
    }
  }

  const content = fs.readFileSync(resolved, 'utf-8')
  return {
    content,
    size: stat.size,
    relativePath: normalizedRel
  }
}

export async function openProjectFileInEditor(
  projectRoot: string,
  relativeFilePath: string,
  editorCommand?: string
): Promise<OpenEditorResult> {
  if (isIgnoredPath(relativeFilePath)) {
    return { ok: false, error: `Acesso negado: o caminho é ignorado: ${relativeFilePath}` }
  }

  const resolved = resolveSafePath(projectRoot, relativeFilePath)

  const stat = fs.statSync(resolved)
  if (stat.isDirectory()) {
    return { ok: false, error: 'O caminho selecionado é um diretório, não um arquivo.' }
  }

  if (isBinaryFile(resolved)) {
    return { ok: false, error: 'Arquivos binários não podem ser abertos no editor.' }
  }

  const configured = editorCommand?.trim()
  const defaultEditors = ['code', 'cursor', 'xdg-open']
  const editorsToTry = configured
    ? [configured, ...defaultEditors.filter((e) => e !== configured)]
    : defaultEditors

  let launched = false
  for (const cmd of editorsToTry) {
    const success = await launchEditorProcess(cmd, resolved)
    if (success) {
      launched = true
      break
    }
  }

  if (!launched) {
    return { ok: false, error: 'Nenhum editor disponível no sistema.' }
  }

  return { ok: true }
}

export class FsWatcherManager {
  private watcher: FSWatcher | null = null
  private currentRoot: string | null = null

  start(
    projectRoot: string,
    onChange: (event: FsChangeEvent) => void,
    options?: FsWatchOptions
  ): void {
    const realRoot = resolveSafePath(projectRoot, '')

    if (this.watcher && this.currentRoot === realRoot) {
      // Already watching this root
      options?.onReady?.()
      return
    }

    this.stop()

    const shouldIgnore = (filePath: string): boolean =>
      isIgnoredPath(filePath) || Boolean(options?.extraIgnored?.(filePath))

    this.currentRoot = realRoot
    this.watcher = chokidar.watch(realRoot, {
      ignored: (filePath: string) => shouldIgnore(filePath),
      persistent: true,
      ignoreInitial: true,
      followSymlinks: false,
      depth: options?.depth ?? 10
    })

    if (options?.onReady) {
      this.watcher.once('ready', () => {
        options.onReady?.()
      })
    }

    const handleEvent = (
      event: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir',
      filePath: string
    ): void => {
      if (!this.currentRoot) return
      const rel = path.relative(this.currentRoot, filePath)
      if (rel.startsWith('..') || path.isAbsolute(rel)) return
      if (shouldIgnore(filePath) || shouldIgnore(rel)) return

      onChange({
        event,
        path: filePath,
        relativePath: rel
      })
    }

    this.watcher.on('add', (p) => handleEvent('add', p))
    this.watcher.on('addDir', (p) => handleEvent('addDir', p))
    this.watcher.on('change', (p) => handleEvent('change', p))
    this.watcher.on('unlink', (p) => handleEvent('unlink', p))
    this.watcher.on('unlinkDir', (p) => handleEvent('unlinkDir', p))
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close().catch((err) => {
        console.error('[FsWatcherManager] Error closing watcher:', err)
      })
      this.watcher = null
      this.currentRoot = null
    }
  }
}

export const fsWatcherManager = new FsWatcherManager()
