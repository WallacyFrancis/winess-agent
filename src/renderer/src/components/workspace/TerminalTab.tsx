import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, RotateCcw, Square, Trash2, X } from 'lucide-react'
import type { TerminalSessionSnapshot, TerminalStreamEvent } from '../../types'

interface TerminalTabProps {
  activeProjectId?: string
  activeProjectPath?: string
  isProjectMissing?: boolean
}

const MAX_HISTORY_PER_PROJECT = 100

function formatRelativeCwd(cwd: string, projectPath?: string): string {
  if (!cwd) return './'
  if (!projectPath) return cwd
  const normRoot = projectPath.replace(/\/+$/, '')
  const normCwd = cwd.replace(/\/+$/, '')
  if (normCwd === normRoot) return './'
  if (normCwd.startsWith(`${normRoot}/`)) {
    return `./${normCwd.slice(normRoot.length + 1)}`
  }
  return cwd
}

export const TerminalTab: React.FC<TerminalTabProps> = ({
  activeProjectId,
  activeProjectPath,
  isProjectMissing = false
}) => {
  const [snapshot, setSnapshot] = useState<TerminalSessionSnapshot | null>(null)
  const [output, setOutput] = useState<string>('')
  const [truncated, setTruncated] = useState<boolean>(false)
  const [inputValue, setInputValue] = useState<string>('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeDismissed, setNoticeDismissed] = useState<boolean>(false)

  const sessionIdRef = useRef<string | null>(null)
  const activeProjectIdRef = useRef<string | undefined>(activeProjectId)
  activeProjectIdRef.current = activeProjectId

  const historyByProjectRef = useRef<Map<string, string[]>>(new Map())
  const historyIndexRef = useRef<number>(-1)
  const draftBeforeHistoryRef = useRef<string>('')

  const outputRef = useRef<HTMLPreElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const stickToBottomRef = useRef<boolean>(true)

  const scrollToBottomIfStuck = useCallback(() => {
    const el = outputRef.current
    if (!el || !stickToBottomRef.current) return
    requestAnimationFrame(() => {
      if (outputRef.current) {
        outputRef.current.scrollTop = outputRef.current.scrollHeight
      }
    })
  }, [])

  useEffect(() => {
    const unsubscribe = window.winessAPI.terminal.onEvent((evt: TerminalStreamEvent) => {
      if (evt.projectId !== activeProjectIdRef.current) return
      if (sessionIdRef.current && evt.sessionId !== sessionIdRef.current) return

      if (evt.type === 'output') {
        setOutput((prev) => {
          const combined = prev + evt.chunk
          return combined.length > 200_000 ? combined.slice(-200_000) : combined
        })
        if (evt.truncated) {
          setTruncated(true)
        }
        scrollToBottomIfStuck()
      } else if (evt.type === 'state') {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                cwd: evt.cwd,
                isCommandRunning: evt.isCommandRunning,
                lastExitCode: evt.lastExitCode
              }
            : prev
        )
      } else if (evt.type === 'cleared') {
        setOutput('')
        setTruncated(false)
      } else if (evt.type === 'exit') {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                status: 'exited',
                isCommandRunning: false,
                lastExitCode: evt.exitCode ?? prev.lastExitCode
              }
            : prev
        )
      }
    })

    return unsubscribe
  }, [scrollToBottomIfStuck])

  useEffect(() => {
    let cancelled = false

    setSnapshot(null)
    setOutput('')
    setTruncated(false)
    setInputValue('')
    setErrorMsg(null)
    setNoticeDismissed(false)
    sessionIdRef.current = null
    historyIndexRef.current = -1
    draftBeforeHistoryRef.current = ''
    stickToBottomRef.current = true

    if (!activeProjectId || isProjectMissing) {
      return () => {
        cancelled = true
      }
    }

    void window.winessAPI.terminal
      .open(activeProjectId)
      .then((snap) => {
        if (cancelled) return
        sessionIdRef.current = snap.sessionId
        setSnapshot(snap)
        setOutput(snap.output)
        setTruncated(snap.truncated)
        scrollToBottomIfStuck()
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setErrorMsg(err instanceof Error ? err.message : 'Falha ao iniciar o terminal.')
      })

    return () => {
      cancelled = true
    }
  }, [activeProjectId, isProjectMissing, scrollToBottomIfStuck])

  const handleScroll = (): void => {
    const el = outputRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    stickToBottomRef.current = distanceFromBottom < 48
  }

  const handleSendInput = async (): Promise<void> => {
    if (!activeProjectId || !snapshot || snapshot.status !== 'running') return
    const raw = inputValue
    if (!raw.trim() && !snapshot.isCommandRunning) return

    setInputValue('')
    historyIndexRef.current = -1
    draftBeforeHistoryRef.current = ''

    if (!snapshot.isCommandRunning && raw.trim()) {
      const list = historyByProjectRef.current.get(activeProjectId) ?? []
      if (list[list.length - 1] !== raw) {
        const next = [...list, raw].slice(-MAX_HISTORY_PER_PROJECT)
        historyByProjectRef.current.set(activeProjectId, next)
      }
    }

    stickToBottomRef.current = true
    const res = await window.winessAPI.terminal.write(activeProjectId, snapshot.sessionId, raw)
    if (!res.ok && res.error) {
      setErrorMsg(res.error)
    } else if (errorMsg) {
      setErrorMsg(null)
    }
  }

  const handleInterrupt = async (): Promise<void> => {
    if (!activeProjectId || !snapshot) return
    await window.winessAPI.terminal.interrupt(activeProjectId, snapshot.sessionId)
  }

  const handleClear = async (): Promise<void> => {
    if (!activeProjectId || !snapshot) return
    await window.winessAPI.terminal.clear(activeProjectId, snapshot.sessionId)
  }

  const handleClose = async (): Promise<void> => {
    if (!activeProjectId || !snapshot) return
    const res = await window.winessAPI.terminal.close(activeProjectId, snapshot.sessionId)
    if (res.ok) {
      setSnapshot((prev) =>
        prev ? { ...prev, status: 'exited', isCommandRunning: false } : prev
      )
    }
  }

  const handleRestart = async (): Promise<void> => {
    if (!activeProjectId || isProjectMissing) return
    setErrorMsg(null)
    try {
      const snap = await window.winessAPI.terminal.restart(activeProjectId)
      sessionIdRef.current = snap.sessionId
      setSnapshot(snap)
      setOutput(snap.output)
      setTruncated(snap.truncated)
      setNoticeDismissed(false)
      stickToBottomRef.current = true
      scrollToBottomIfStuck()
      inputRef.current?.focus()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao reiniciar o terminal.')
    }
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void handleSendInput()
      return
    }

    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'c') {
      const el = inputRef.current
      const hasInputSelection =
        el && el.selectionStart !== null && el.selectionEnd !== null && el.selectionStart !== el.selectionEnd
      const docSelection = window.getSelection()?.toString()
      if (!hasInputSelection && !docSelection) {
        e.preventDefault()
        void handleInterrupt()
      }
      return
    }

    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      void handleClear()
      return
    }

    if (!activeProjectId || snapshot?.isCommandRunning) return

    const history = historyByProjectRef.current.get(activeProjectId) ?? []
    if (history.length === 0) return

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (historyIndexRef.current === -1) {
        draftBeforeHistoryRef.current = inputValue
        historyIndexRef.current = history.length - 1
      } else if (historyIndexRef.current > 0) {
        historyIndexRef.current -= 1
      }
      setInputValue(history[historyIndexRef.current] ?? '')
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIndexRef.current === -1) return
      if (historyIndexRef.current < history.length - 1) {
        historyIndexRef.current += 1
        setInputValue(history[historyIndexRef.current] ?? '')
      } else {
        historyIndexRef.current = -1
        setInputValue(draftBeforeHistoryRef.current)
      }
    }
  }

  if (isProjectMissing) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 bg-[var(--bg)]">
        <div className="max-w-[320px] w-full p-4 rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-center">
          <AlertTriangle className="w-6 h-6 text-[var(--amber-text)] mx-auto mb-2" />
          <p className="text-[13px] font-medium text-[var(--amber-text)] mb-1">
            Pasta não encontrada
          </p>
          <p className="text-[12px] text-[var(--muted)]">
            Localize a pasta do projeto para iniciar uma sessão de terminal.
          </p>
        </div>
      </div>
    )
  }

  const isRunning = snapshot?.status === 'running'
  const isCommandRunning = Boolean(snapshot?.isCommandRunning)
  const displayCwd = snapshot ? formatRelativeCwd(snapshot.cwd, activeProjectPath) : './'

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Session Header */}
      <div className="h-[36px] min-h-[36px] px-3 border-b border-[var(--line)] bg-[var(--panel)] flex items-center justify-between gap-2 text-[11.5px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-[var(--raise)] border border-[var(--line)] text-[var(--text)] font-mono text-[11px] shrink-0">
            {snapshot?.shell || 'sh'}
          </span>
          <span
            title={snapshot?.cwd || activeProjectPath}
            className="font-mono text-[var(--muted)] truncate"
          >
            {displayCwd}
          </span>
          {isCommandRunning ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--text)] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
              <span>Executando…</span>
            </span>
          ) : snapshot?.status === 'exited' ? (
            <span className="text-[var(--faint)] shrink-0">Encerrado</span>
          ) : snapshot?.lastExitCode !== null && snapshot?.lastExitCode !== undefined ? (
            <span
              className={`font-mono shrink-0 ${
                snapshot.lastExitCode !== 0 ? 'text-[var(--red-text)]' : 'text-[var(--faint)]'
              }`}
            >
              exit {snapshot.lastExitCode}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleInterrupt()}
            disabled={!isRunning || !isCommandRunning}
            title="Interromper (Ctrl+C)"
            aria-label="Interromper (Ctrl+C)"
            className="px-1.5 py-1 rounded text-[11px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors flex items-center gap-1"
          >
            <Square className="w-3 h-3" />
            <span>Interromper</span>
          </button>

          <button
            type="button"
            onClick={() => void handleClear()}
            disabled={!snapshot}
            title="Limpar saída (Ctrl+L)"
            aria-label="Limpar"
            className="px-1.5 py-1 rounded text-[11px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" />
            <span>Limpar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRestart()}
            disabled={!activeProjectId}
            title="Reiniciar sessão"
            aria-label="Reiniciar"
            className="px-1.5 py-1 rounded text-[11px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] disabled:opacity-35 disabled:pointer-events-none transition-colors flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reiniciar</span>
          </button>

          {isRunning && (
            <button
              type="button"
              onClick={() => void handleClose()}
              title="Encerrar sessão"
              aria-label="Encerrar"
              className="px-1.5 py-1 rounded text-[11px] text-[var(--muted)] hover:text-[var(--red-text)] hover:bg-[var(--red-soft)] transition-colors"
            >
              Encerrar
            </button>
          )}
        </div>
      </div>

      {/* Discrete Non-PTY Notice */}
      {!noticeDismissed && (
        <div className="px-3 py-1 text-[11px] text-[var(--faint)] bg-[var(--raise)] border-b border-[var(--line)] flex items-center justify-between gap-2">
          <span>
            Modo pipe (sem PTY) · Comandos interativos de tela cheia (vim, top) não são suportados.
          </span>
          <button
            type="button"
            onClick={() => setNoticeDismissed(true)}
            aria-label="Fechar aviso"
            className="text-[var(--faint)] hover:text-[var(--text)] p-0.5 rounded transition-colors shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="px-3 py-1.5 text-[11.5px] text-[var(--red-text)] bg-[var(--red-soft)] border-b border-[var(--red-line)]"
        >
          {errorMsg}
        </div>
      )}

      {/* Output Area */}
      <pre
        ref={outputRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-3 font-mono text-[length:var(--code-font-size)] leading-[1.6] text-[var(--text)] bg-[var(--code)] select-text whitespace-pre-wrap break-words"
      >
        {truncated && (
          <div className="text-[11px] text-[var(--faint)] pb-2 mb-2 border-b border-[var(--line)]">
            Saída anterior truncada ao limite de 200 KB
          </div>
        )}
        {output || (
          <span className="text-[var(--faint)]">
            Sessão pronta em {displayCwd}. Digite um comando abaixo.
          </span>
        )}
      </pre>

      {/* Footer / Prompt */}
      <div className="border-t border-[var(--line)] bg-[var(--field)] px-3 py-2 flex items-center gap-2">
        {snapshot?.status === 'exited' ? (
          <button
            type="button"
            onClick={() => void handleRestart()}
            className="px-3 py-1 rounded-[6px] text-[12px] font-medium bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 transition-opacity"
          >
            Iniciar nova sessão
          </button>
        ) : (
          <>
            <span className="font-mono text-[12.5px] text-[var(--accent-text)] select-none shrink-0">
              {isCommandRunning ? '>' : '$'}
            </span>
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleInputKeyDown}
              disabled={!isRunning}
              placeholder={
                isCommandRunning
                  ? 'Enviar entrada (stdin) para o processo em execução…'
                  : 'Digite um comando e pressione Enter…'
              }
              aria-label="Comando do terminal"
              className="flex-1 min-w-0 bg-transparent font-mono text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
            />
          </>
        )}
      </div>
    </div>
  )
}
