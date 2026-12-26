import fs from 'fs'
import os from 'os'
import path from 'path'
import { AgentId, LibraryFileItem } from '../../renderer/src/types'
import { FsWatcherManager, resolveSafePath } from '../fs'
import { libraryStorage, MAX_LIBRARY_FILE_BYTES } from './storage'

const READY_TIMEOUT_MS = 800
const SETTLE_DELAY_MS = 250

const HOME_IGNORED_SEGMENTS = new Set([
  '.cache',
  '.local',
  '.npm',
  '.nvm',
  '.config',
  '.cargo',
  '.rustup',
  '.pyenv',
  '.rbenv',
  '.vscode',
  '.mozilla',
  '.thunderbird',
  '.Trash',
  '.gemini',
  '.claude',
  '.codex',
  '.cursor',
  'snap'
])

function hasPathSegment(targetPath: string, predicate: (segment: string) => boolean): boolean {
  if (!targetPath) return false
  const segments = targetPath.replace(/\\/g, '/').split('/')
  return segments.some(predicate)
}

export interface ExecutionFileCaptureMeta {
  sessionId?: string
  projectId?: string | null
  model?: string
  cli?: AgentId
}

export class ExecutionFileCapture {
  private watcher: FsWatcherManager | null = null
  private cwd: string | null = null
  private touchedPaths = new Set<string>()
  private finished = false

  async start(cwd: string): Promise<void> {
    if (!cwd || this.watcher) return

    let realCwd: string
    try {
      realCwd = resolveSafePath(cwd, '')
      if (!fs.existsSync(realCwd) || !fs.statSync(realCwd).isDirectory()) {
        return
      }
    } catch {
      return
    }

    this.cwd = realCwd
    const isHomeDir = path.resolve(realCwd) === path.resolve(os.homedir())
    const watcher = new FsWatcherManager()
    this.watcher = watcher

    await new Promise<void>((resolve) => {
      let settled = false
      const done = (): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }

      const timer = setTimeout(done, READY_TIMEOUT_MS)

      try {
        watcher.start(
          realCwd,
          (event) => {
            if (event.event !== 'add' && event.event !== 'change') return
            if (!event.path) return
            this.touchedPaths.add(event.path)
          },
          {
            depth: isHomeDir ? 2 : 10,
            extraIgnored: (filePath: string) => {
              if (hasPathSegment(filePath, (seg) => seg === '.winess')) {
                return true
              }
              if (isHomeDir && hasPathSegment(filePath, (seg) => HOME_IGNORED_SEGMENTS.has(seg))) {
                return true
              }
              return false
            },
            onReady: done
          }
        )
      } catch (err) {
        console.warn('[ExecutionFileCapture] Failed to start watcher:', err)
        this.watcher = null
        done()
      }
    })
  }

  async finish(meta: ExecutionFileCaptureMeta): Promise<LibraryFileItem[]> {
    if (this.finished) return []
    this.finished = true

    if (!this.watcher || !this.cwd) {
      return []
    }

    await new Promise<void>((resolve) => setTimeout(resolve, SETTLE_DELAY_MS))

    try {
      this.watcher.stop()
    } catch (err) {
      console.warn('[ExecutionFileCapture] Error stopping watcher:', err)
    }
    this.watcher = null

    const cwd = this.cwd
    const recorded: LibraryFileItem[] = []

    for (const filePath of this.touchedPaths) {
      try {
        const relPath = path.relative(cwd, path.resolve(filePath))
        if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) {
          continue
        }
        const safePath = resolveSafePath(cwd, relPath)
        if (!fs.existsSync(safePath)) continue
        const stat = fs.statSync(safePath)
        if (!stat.isFile()) continue
        if (stat.size > MAX_LIBRARY_FILE_BYTES) {
          console.warn(
            `[ExecutionFileCapture] Skipping file > 50 MB: ${safePath} (${stat.size} bytes)`
          )
          continue
        }

        const item = libraryStorage.recordAiGeneratedFile(cwd, safePath, {
          sessionId: meta.sessionId,
          projectId: meta.projectId || undefined,
          model: meta.model,
          cli: meta.cli
        })
        if (item) {
          recorded.push(item)
        }
      } catch (err) {
        console.warn(`[ExecutionFileCapture] Failed to record file ${filePath}:`, err)
      }
    }

    this.touchedPaths.clear()
    return recorded
  }

  cancel(): void {
    if (this.finished) return
    this.finished = true
    if (this.watcher) {
      try {
        this.watcher.stop()
      } catch {
        // ignore
      }
      this.watcher = null
    }
    this.touchedPaths.clear()
  }
}
