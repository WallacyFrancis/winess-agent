import { ChildProcess, spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { Writable } from 'stream'
import {
  MAX_INPUT_CHARS,
  MAX_SCROLLBACK_CHARS,
  MAX_TERMINAL_SESSIONS,
  TerminalActionResult,
  TerminalSessionSnapshot,
  TerminalSessionStatus,
  TerminalStreamEvent,
  sanitizeTerminalChunk
} from '../../shared/workspaceTerminal'
import { resolveSafePath } from '../fs'
import { getEnhancedPathEnv } from '../scanner'

const ALLOWED_POSIX_SHELLS = new Set(['bash', 'zsh', 'sh', 'dash', 'ash'])
const POSIX_FALLBACK_SHELLS = ['/bin/bash', '/usr/bin/bash', '/bin/zsh', '/usr/bin/zsh', '/bin/sh']
const MARKER_START = '\x1e'
const MARKER_END = '\x1f'
const MAX_MARKER_TAIL_BYTES = 4096

export interface WorkspaceTerminalServiceOptions {
  emitEvent?: (event: TerminalStreamEvent) => void
  getEnhancedPathEnv?: () => string
  resolveSafePath?: (root: string, sub?: string) => string
  maxSessions?: number
  maxScrollbackChars?: number
  maxInputChars?: number
  flushIntervalMs?: number
  killGraceMs?: number
}

interface InternalTerminalSession {
  sessionId: string
  projectId: string
  shell: string
  cwd: string
  status: TerminalSessionStatus
  isCommandRunning: boolean
  lastExitCode: number | null
  output: string
  truncated: boolean
  token: string
  process: ChildProcess | null
  commandStream: Writable | null
  pendingMarkerTail: string
  pendingEmitChunk: string
  flushTimer: ReturnType<typeof setTimeout> | null
  lastActivityAt: number
}

function isExecutableFile(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK)
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

export function resolveTerminalShell(): { shellPath: string; shellName: string; isPosix: boolean } {
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe'
    return {
      shellPath: comspec,
      shellName: path.basename(comspec),
      isPosix: false
    }
  }

  const envShell = process.env.SHELL?.trim()
  if (envShell && path.isAbsolute(envShell)) {
    const base = path.basename(envShell)
    if (ALLOWED_POSIX_SHELLS.has(base) && isExecutableFile(envShell)) {
      return { shellPath: envShell, shellName: base, isPosix: true }
    }
  }

  for (const candidate of POSIX_FALLBACK_SHELLS) {
    if (isExecutableFile(candidate)) {
      return { shellPath: candidate, shellName: path.basename(candidate), isPosix: true }
    }
  }

  return { shellPath: '/bin/sh', shellName: 'sh', isPosix: true }
}

function buildPosixBootstrapScript(token: string): string {
  const endMarker = `__W_E_${token}__`
  const donePrefix = `__W_D_${token}__`
  return [
    `trap ':' INT`,
    `while true; do`,
    `  __wc=""`,
    `  while IFS= read -r __wl <&3; do`,
    `    if [ "$__wl" = "${endMarker}" ]; then`,
    `      break`,
    `    fi`,
    `    if [ -z "$__wc" ]; then`,
    `      __wc="$__wl"`,
    `    else`,
    `      __wc="$__wc`,
    `$__wl"`,
    `    fi`,
    `  done`,
    `  __read_rc=$?`,
    `  if [ "$__read_rc" -ne 0 ] && [ "$__read_rc" -le 128 ] && [ -z "$__wc" ]; then`,
    `    break`,
    `  fi`,
    `  if [ -n "$__wc" ]; then`,
    `    eval "$__wc" 3<&-`,
    `    __ec=$?`,
    `    printf '\\036${donePrefix}:%d:%s\\037' "$__ec" "$PWD"`,
    `  fi`,
    `done`
  ].join('\n')
}

export class WorkspaceTerminalService {
  private readonly sessions = new Map<string, InternalTerminalSession>()
  private emitEvent: (event: TerminalStreamEvent) => void
  private readonly getPathEnv: () => string
  private readonly safePathResolver: (root: string, sub?: string) => string
  private readonly maxSessions: number
  private readonly maxScrollbackChars: number
  private readonly maxInputChars: number
  private readonly flushIntervalMs: number
  private readonly killGraceMs: number

  constructor(options: WorkspaceTerminalServiceOptions = {}) {
    this.emitEvent = options.emitEvent ?? (() => {})
    this.getPathEnv = options.getEnhancedPathEnv ?? getEnhancedPathEnv
    this.safePathResolver = options.resolveSafePath ?? ((root, sub = '') => resolveSafePath(root, sub))
    this.maxSessions = options.maxSessions ?? MAX_TERMINAL_SESSIONS
    this.maxScrollbackChars = options.maxScrollbackChars ?? MAX_SCROLLBACK_CHARS
    this.maxInputChars = options.maxInputChars ?? MAX_INPUT_CHARS
    this.flushIntervalMs = options.flushIntervalMs ?? 16
    this.killGraceMs = options.killGraceMs ?? 1500
  }

  setEmitEvent(fn: (event: TerminalStreamEvent) => void): void {
    this.emitEvent = fn
  }

  openSession(projectId: string, projectPath: string): TerminalSessionSnapshot {
    const existing = this.sessions.get(projectId)
    if (existing) {
      existing.lastActivityAt = Date.now()
      return this.toSnapshot(existing)
    }

    const realProjectPath = this.safePathResolver(projectPath, '')
    this.evictOldestIfNeeded()

    const session = this.createSession(projectId, realProjectPath)
    this.sessions.set(projectId, session)
    return this.toSnapshot(session)
  }

  restartSession(projectId: string, projectPath: string): TerminalSessionSnapshot {
    this.closeProjectSession(projectId)
    return this.openSession(projectId, projectPath)
  }

  getSnapshot(projectId: string): TerminalSessionSnapshot | null {
    const session = this.sessions.get(projectId)
    return session ? this.toSnapshot(session) : null
  }

  write(projectId: string, sessionId: string, data: string): TerminalActionResult {
    const session = this.sessions.get(projectId)
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, error: 'Sessão de terminal não encontrada.' }
    }
    if (session.status !== 'running' || !session.process) {
      return { ok: false, error: 'A sessão de terminal já foi encerrada.' }
    }
    if (typeof data !== 'string') {
      return { ok: false, error: 'Entrada inválida.' }
    }
    if (data.length > this.maxInputChars) {
      return {
        ok: false,
        error: `A entrada excede o limite máximo de ${this.maxInputChars} caracteres.`
      }
    }

    session.lastActivityAt = Date.now()

    if (session.isCommandRunning) {
      if (!session.process.stdin || session.process.stdin.destroyed) {
        return { ok: false, error: 'Canal stdin indisponível.' }
      }
      const payload = data.endsWith('\n') ? data : `${data}\n`
      session.process.stdin.write(payload)
      return { ok: true }
    }

    const trimmedEnd = data.replace(/\r?\n$/, '')
    if (!trimmedEnd.trim()) {
      return { ok: true }
    }

    if (process.platform === 'win32') {
      if (!session.process.stdin || session.process.stdin.destroyed) {
        return { ok: false, error: 'Canal stdin indisponível.' }
      }
      session.process.stdin.write(`${trimmedEnd}\r\n`)
      return { ok: true }
    }

    if (!session.commandStream || session.commandStream.destroyed) {
      return { ok: false, error: 'Canal de comando indisponível.' }
    }

    session.isCommandRunning = true
    this.appendOutput(session, `$ ${trimmedEnd}\n`)
    this.flushOutput(session)
    this.emitState(session)

    const endMarker = `__W_E_${session.token}__`
    session.commandStream.write(`${trimmedEnd}\n${endMarker}\n`)
    return { ok: true }
  }

  interrupt(projectId: string, sessionId: string): TerminalActionResult {
    const session = this.sessions.get(projectId)
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, error: 'Sessão de terminal não encontrada.' }
    }
    if (session.status !== 'running' || !session.process) {
      return { ok: false, error: 'A sessão de terminal já foi encerrada.' }
    }

    session.lastActivityAt = Date.now()
    const pid = session.process.pid
    if (pid && process.platform !== 'win32') {
      try {
        process.kill(-pid, 'SIGINT')
        return { ok: true }
      } catch {
        // Fallback to child.kill below
      }
    }

    try {
      session.process.kill('SIGINT')
      return { ok: true }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao interromper processo.'
      }
    }
  }

  clear(projectId: string, sessionId: string): TerminalActionResult {
    const session = this.sessions.get(projectId)
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, error: 'Sessão de terminal não encontrada.' }
    }
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = null
    }
    session.pendingEmitChunk = ''
    session.output = ''
    session.truncated = false
    session.lastActivityAt = Date.now()

    this.emitEvent({
      type: 'cleared',
      sessionId: session.sessionId,
      projectId: session.projectId
    })
    return { ok: true }
  }

  closeSession(projectId: string, sessionId: string): TerminalActionResult {
    const session = this.sessions.get(projectId)
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, error: 'Sessão de terminal não encontrada.' }
    }
    this.terminateSession(session)
    this.sessions.delete(projectId)
    return { ok: true }
  }

  closeProjectSession(projectId: string): void {
    const session = this.sessions.get(projectId)
    if (!session) return
    this.terminateSession(session)
    this.sessions.delete(projectId)
  }

  shutdownAll(): void {
    for (const session of this.sessions.values()) {
      this.terminateSession(session)
    }
    this.sessions.clear()
  }

  private evictOldestIfNeeded(): void {
    if (this.sessions.size < this.maxSessions) return

    let candidate: InternalTerminalSession | null = null
    for (const s of this.sessions.values()) {
      if (!s.isCommandRunning) {
        if (!candidate || s.lastActivityAt < candidate.lastActivityAt) {
          candidate = s
        }
      }
    }
    if (!candidate) {
      for (const s of this.sessions.values()) {
        if (!candidate || s.lastActivityAt < candidate.lastActivityAt) {
          candidate = s
        }
      }
    }
    if (candidate) {
      this.closeProjectSession(candidate.projectId)
    }
  }

  private createSession(projectId: string, realProjectPath: string): InternalTerminalSession {
    const { shellPath, shellName, isPosix } = resolveTerminalShell()
    const token = crypto.randomBytes(8).toString('hex')
    const sessionId = `term-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`

    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    env.PATH = this.getPathEnv()
    env.TERM = 'dumb'
    env.NO_COLOR = '1'
    env.FORCE_COLOR = '0'
    env.PAGER = 'cat'
    env.GIT_PAGER = 'cat'
    env.SYSTEMD_PAGER = 'cat'

    const args = isPosix ? ['-c', buildPosixBootstrapScript(token)] : []
    const child = spawn(shellPath, args, {
      cwd: realProjectPath,
      env,
      detached: isPosix,
      stdio: isPosix ? ['pipe', 'pipe', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe']
    })

    const commandStream = isPosix ? ((child.stdio[3] as Writable | null) ?? null) : null
    if (commandStream) {
      commandStream.on('error', () => {
        // Ignore EPIPE when child exits
      })
    }
    child.stdin?.on('error', () => {
      // Ignore EPIPE when child exits
    })

    const session: InternalTerminalSession = {
      sessionId,
      projectId,
      shell: shellName,
      cwd: realProjectPath,
      status: 'running',
      isCommandRunning: false,
      lastExitCode: null,
      output: '',
      truncated: false,
      token,
      process: child,
      commandStream,
      pendingMarkerTail: '',
      pendingEmitChunk: '',
      flushTimer: null,
      lastActivityAt: Date.now()
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      this.handleStdoutChunk(session, chunk.toString('utf-8'))
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      this.appendOutput(session, chunk.toString('utf-8'))
    })

    child.on('error', (err) => {
      this.appendOutput(session, `\n[Erro no terminal: ${err.message}]\n`)
      this.flushOutput(session)
    })

    child.on('exit', (code, signal) => {
      if (session.pendingMarkerTail) {
        this.appendOutput(session, session.pendingMarkerTail)
        session.pendingMarkerTail = ''
      }
      this.flushOutput(session)
      session.status = 'exited'
      session.isCommandRunning = false
      if (code !== null) {
        session.lastExitCode = code
      }
      session.process = null
      session.commandStream = null

      this.emitEvent({
        type: 'exit',
        sessionId: session.sessionId,
        projectId: session.projectId,
        exitCode: code,
        signal: signal ? String(signal) : null
      })
    })

    return session
  }

  private handleStdoutChunk(session: InternalTerminalSession, raw: string): void {
    const buffer = session.pendingMarkerTail + raw
    session.pendingMarkerTail = ''

    const donePrefix = `__W_D_${session.token}__:`
    let cursor = 0
    let stateChanged = false

    while (cursor < buffer.length) {
      const startIdx = buffer.indexOf(MARKER_START, cursor)
      if (startIdx === -1) {
        this.appendOutput(session, buffer.slice(cursor))
        break
      }

      if (startIdx > cursor) {
        this.appendOutput(session, buffer.slice(cursor, startIdx))
      }

      const endIdx = buffer.indexOf(MARKER_END, startIdx + 1)
      if (endIdx === -1) {
        const tail = buffer.slice(startIdx)
        if (tail.length <= MAX_MARKER_TAIL_BYTES) {
          session.pendingMarkerTail = tail
        } else {
          this.appendOutput(session, tail)
        }
        break
      }

      const body = buffer.slice(startIdx + 1, endIdx)
      if (body.startsWith(donePrefix)) {
        const payload = body.slice(donePrefix.length)
        const colonIdx = payload.indexOf(':')
        if (colonIdx !== -1) {
          const exitCodeStr = payload.slice(0, colonIdx)
          const newCwd = payload.slice(colonIdx + 1)
          const parsedCode = Number.parseInt(exitCodeStr, 10)
          if (!Number.isNaN(parsedCode)) {
            session.lastExitCode = parsedCode
          }
          if (newCwd) {
            session.cwd = newCwd
          }
          session.isCommandRunning = false
          stateChanged = true
        }
      }

      cursor = endIdx + 1
    }

    if (stateChanged) {
      this.flushOutput(session)
      this.emitState(session)
    }
  }

  private appendOutput(session: InternalTerminalSession, rawChunk: string): void {
    const clean = sanitizeTerminalChunk(rawChunk)
    if (!clean) return

    session.output += clean
    if (session.output.length > this.maxScrollbackChars) {
      session.output = session.output.slice(-this.maxScrollbackChars)
      session.truncated = true
    }

    session.pendingEmitChunk += clean
    if (!session.flushTimer) {
      session.flushTimer = setTimeout(() => {
        this.flushOutput(session)
      }, this.flushIntervalMs)
    }
  }

  private flushOutput(session: InternalTerminalSession): void {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = null
    }
    if (!session.pendingEmitChunk) return

    const chunk = session.pendingEmitChunk
    session.pendingEmitChunk = ''
    this.emitEvent({
      type: 'output',
      sessionId: session.sessionId,
      projectId: session.projectId,
      chunk,
      truncated: session.truncated
    })
  }

  private emitState(session: InternalTerminalSession): void {
    this.emitEvent({
      type: 'state',
      sessionId: session.sessionId,
      projectId: session.projectId,
      cwd: session.cwd,
      isCommandRunning: session.isCommandRunning,
      lastExitCode: session.lastExitCode
    })
  }

  private terminateSession(session: InternalTerminalSession): void {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = null
    }
    try {
      session.commandStream?.end()
    } catch {
      // Ignore
    }
    const child = session.process
    if (!child || child.killed) {
      session.status = 'exited'
      session.isCommandRunning = false
      session.process = null
      session.commandStream = null
      return
    }

    const pid = child.pid
    if (pid && process.platform !== 'win32') {
      try {
        process.kill(-pid, 'SIGTERM')
      } catch {
        try {
          child.kill('SIGTERM')
        } catch {
          // Ignore
        }
      }
      const killTimer = setTimeout(() => {
        try {
          process.kill(-pid, 'SIGKILL')
        } catch {
          // Already exited
        }
      }, this.killGraceMs)
      killTimer.unref()
    } else {
      try {
        child.kill('SIGTERM')
      } catch {
        // Ignore
      }
    }

    session.status = 'exited'
    session.isCommandRunning = false
    session.process = null
    session.commandStream = null
  }

  private toSnapshot(session: InternalTerminalSession): TerminalSessionSnapshot {
    return {
      sessionId: session.sessionId,
      projectId: session.projectId,
      shell: session.shell,
      cwd: session.cwd,
      status: session.status,
      isCommandRunning: session.isCommandRunning,
      lastExitCode: session.lastExitCode,
      output: session.output,
      truncated: session.truncated
    }
  }
}
