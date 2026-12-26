export const MAX_SCROLLBACK_CHARS = 200_000
export const MAX_INPUT_CHARS = 16_384
export const MAX_TERMINAL_SESSIONS = 8

export type TerminalSessionStatus = 'running' | 'exited'

export interface TerminalSessionSnapshot {
  sessionId: string
  projectId: string
  shell: string
  cwd: string
  status: TerminalSessionStatus
  isCommandRunning: boolean
  lastExitCode: number | null
  output: string
  truncated: boolean
}

export type TerminalStreamEvent =
  | {
      type: 'output'
      sessionId: string
      projectId: string
      chunk: string
      truncated: boolean
    }
  | {
      type: 'state'
      sessionId: string
      projectId: string
      cwd: string
      isCommandRunning: boolean
      lastExitCode: number | null
    }
  | {
      type: 'cleared'
      sessionId: string
      projectId: string
    }
  | {
      type: 'exit'
      sessionId: string
      projectId: string
      exitCode: number | null
      signal: string | null
    }

export interface TerminalActionResult {
  ok: boolean
  error?: string
}

// eslint-disable-next-line no-control-regex
const OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
// eslint-disable-next-line no-control-regex
const DCS_PM_APC_RE = /\x1b[PX^_][^\x1b]*(?:\x1b\\)?/g
// eslint-disable-next-line no-control-regex
const CSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g
// eslint-disable-next-line no-control-regex
const SINGLE_ESC_RE = /\x1b(?:[@-Z\\-_]|.)/g
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

/**
 * Strips unsupported ANSI escape sequences and control characters,
 * normalizing CRLF to LF for readable monospaced terminal output.
 */
export function sanitizeTerminalChunk(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/\r\n/g, '\n')
    .replace(OSC_RE, '')
    .replace(DCS_PM_APC_RE, '')
    .replace(CSI_RE, '')
    .replace(SINGLE_ESC_RE, '')
    .replace(/\r/g, '')
    .replace(CONTROL_CHARS_RE, '')
}
