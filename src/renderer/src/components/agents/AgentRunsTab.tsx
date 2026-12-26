import React, { useState } from 'react'
import { Check, Clock, Copy, MessageSquare, Pause } from 'lucide-react'
import { AgentProfile, AgentRunRecord } from '../../types'
import { useNow } from '../kanban/useNow'
import {
  formatNextRoutineBannerWhen,
  formatRoutineScheduleShort,
  formatRunDuration,
  formatRunTimestamp,
  getRunStatusLabel,
  getRunTriggerLabel
} from './agentUtils'

interface AgentRunsTabProps {
  agent: AgentProfile
  runs: AgentRunRecord[]
  liveOutputs: Record<string, string>
  onOpenRunAsChat: (runId: string) => Promise<void>
}

function renderSummaryText(run: AgentRunRecord): React.ReactNode {
  const text =
    run.status === 'error'
      ? run.error || run.summary || 'Erro na execução.'
      : run.summary || 'Executando…'

  const unavailableMatch = text.match(/^(Modelo indisponível:\s*)(.+)$/i)
  if (unavailableMatch) {
    return (
      <>
        {unavailableMatch[1]}
        <code className="font-mono text-[11.5px] bg-[var(--raise)] px-[5px] py-[1px] rounded-[4px] text-inherit">
          {unavailableMatch[2]}
        </code>
      </>
    )
  }
  return text
}

export const AgentRunsTab: React.FC<AgentRunsTabProps> = ({
  agent,
  runs,
  liveOutputs,
  onOpenRunAsChat
}) => {
  const nowMs = useNow(5000)
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null)
  const [copiedRunId, setCopiedRunId] = useState<string | null>(null)
  const [openingChatRunId, setOpeningChatRunId] = useState<string | null>(null)

  const isAnyRunning = runs.some((r) => r.status === 'running')

  const handleCopyLog = (e: React.MouseEvent, run: AgentRunRecord): void => {
    e.stopPropagation()
    const logText = liveOutputs[run.id] ?? run.output ?? run.error ?? run.summary ?? ''
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(logText).then(() => {
        setCopiedRunId(run.id)
        setTimeout(() => {
          setCopiedRunId((prev) => (prev === run.id ? null : prev))
        }, 1800)
      })
    }
  }

  const handleOpenAsChat = async (e: React.MouseEvent, runId: string): Promise<void> => {
    e.stopPropagation()
    if (openingChatRunId) return
    setOpeningChatRunId(runId)
    try {
      await onOpenRunAsChat(runId)
    } finally {
      setOpeningChatRunId(null)
    }
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pt-[16px] px-[28px] pb-[20px] flex flex-col gap-[12px]">
      {/* Next Routine Banner (.banner) */}
      {agent.routine && agent.routine.enabled && (
        <div className="flex items-center gap-[10px] px-[14px] py-[10px] rounded-[10px] bg-[var(--accent-soft)] border border-[var(--accent-line)] text-[12.5px] text-[var(--accent-text)] shrink-0">
          <Clock className="w-[15px] h-[15px] shrink-0" />
          <span>
            Próxima rotina{' '}
            <b className="font-medium text-[var(--text)]">
              {formatNextRoutineBannerWhen(agent.routine.nextRunAt, nowMs)}
            </b>
          </span>
          <span className="ml-auto text-[var(--muted)] text-[12px]">
            {isAnyRunning
              ? 'a atual está em andamento'
              : formatRoutineScheduleShort(agent.routine)}
          </span>
        </div>
      )}

      {agent.routine && !agent.routine.enabled && (
        <div className="flex items-center gap-[10px] px-[14px] py-[10px] rounded-[10px] bg-[var(--raise)] border border-[var(--line)] text-[12.5px] text-[var(--muted)] shrink-0">
          <Clock className="w-[15px] h-[15px] text-[var(--faint)] shrink-0" />
          <span>
            Rotina configurada ({formatRoutineScheduleShort(agent.routine)}) —{' '}
            <b className="font-medium text-[var(--text)]">pausada</b>
          </span>
        </div>
      )}

      {/* Runs List (.runs) */}
      {runs.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[var(--line)] p-8 text-center text-[12.5px] text-[var(--muted)]">
          Nenhuma execução registrada ainda. Clique em{' '}
          <b className="text-[var(--text)] font-medium">Executar agora</b> no topo para rodar o
          agente.
        </div>
      ) : (
        <div className="flex flex-col gap-[6px]">
          {runs.map((run) => {
            const isExpanded = expandedRunId === run.id
            const isRunning = run.status === 'running'
            const isError = run.status === 'error'
            const isSkipped = run.status === 'skipped_running'
            const durationStr = formatRunDuration(
              run.durationMs,
              run.startedAt,
              run.status,
              nowMs
            )
            const statusLabel = getRunStatusLabel(run.status)
            const triggerLabel = getRunTriggerLabel(run.trigger)
            const fullOutput = liveOutputs[run.id] ?? run.output ?? ''

            let rowStyleClass = 'border-[var(--line)] bg-[var(--raise)] hover:border-[var(--line-strong)]'
            if (isRunning) {
              rowStyleClass = 'border-[var(--accent-line)] bg-[var(--accent-tint)]'
            } else if (isError) {
              rowStyleClass = 'border-[var(--red-line)] bg-[var(--raise)]'
            } else if (isSkipped) {
              rowStyleClass = 'border-[var(--line)] bg-[var(--raise)] opacity-55'
            }

            let statusColorClass = 'text-[var(--muted)]'
            if (run.status === 'completed') statusColorClass = 'text-[var(--green)]'
            else if (run.status === 'error') statusColorClass = 'text-[var(--red-text)]'
            else if (run.status === 'running') statusColorClass = 'text-[var(--accent-text)]'
            else if (run.status === 'interrupted') statusColorClass = 'text-[var(--muted)]'
            else if (run.status === 'skipped_running') statusColorClass = 'text-[var(--muted)]'

            return (
              <div
                key={run.id}
                className={`rounded-[10px] border transition-colors ${rowStyleClass}`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedRunId((prev) => (prev === run.id ? null : run.id))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setExpandedRunId((prev) => (prev === run.id ? null : run.id))
                    }
                  }}
                  className="grid grid-cols-[22px_1fr_auto] gap-x-[10px] gap-y-[2px] px-[12px] py-[10px] items-start cursor-pointer select-none"
                >
                  {/* Status Icon (.runico) */}
                  <div className="w-[22px] h-[22px] grid place-items-center mt-[1px]">
                    {run.status === 'running' && <span className="live-dot" />}
                    {run.status === 'completed' && (
                      <Check
                        className="w-[14px] h-[14px] text-[var(--green)]"
                        strokeWidth={1.8}
                      />
                    )}
                    {run.status === 'error' && (
                      <span className="w-[7px] h-[7px] rounded-full bg-[var(--red)] opacity-85" />
                    )}
                    {run.status === 'interrupted' && (
                      <Pause className="w-[13px] h-[13px] text-[var(--faint)]" />
                    )}
                    {run.status === 'skipped_running' && (
                      <span
                        title="Pulada (ainda em execução)"
                        className="text-[14px] leading-none text-[var(--faint)] font-mono"
                      >
                        ↷
                      </span>
                    )}
                  </div>

                  {/* Line 1 (.r1) */}
                  <div className="flex items-center gap-[8px] min-w-0 flex-wrap">
                    <span className="text-[13px] font-medium text-[var(--text)]">
                      {formatRunTimestamp(run.startedAt, isRunning, nowMs)}
                    </span>
                    {durationStr && (
                      <span className="text-[12px] text-[var(--faint)]">{durationStr}</span>
                    )}
                    <span className={`text-[12px] font-medium ${statusColorClass}`}>
                      {statusLabel}
                    </span>
                    <span className="text-[11.5px] text-[var(--muted)] px-[7px] py-[1px] rounded-full bg-[var(--hover)] border border-[var(--line)]">
                      {triggerLabel}
                    </span>
                  </div>

                  {/* Line 2 (.r2) */}
                  <div
                    className={`col-start-2 text-[12.5px] leading-[1.45] whitespace-nowrap overflow-hidden text-overflow-ellipsis truncate ${
                      isError ? 'text-[var(--red-text)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    {renderSummaryText(run)}
                  </div>

                  {/* Right Model Chip (.rmod) */}
                  <div className="col-start-3 row-start-1 row-span-2 self-center">
                    <span className="inline-flex items-center gap-[4px] text-[10.5px] px-[6px] py-[1px] rounded-full bg-[var(--hover)] text-[var(--faint)] font-mono whitespace-nowrap">
                      <span className="text-[9px] opacity-70 -translate-y-[0.5px]">◇</span>
                      <span>{run.modelLabel || run.modelId || 'Default (CLI)'}</span>
                    </span>
                  </div>
                </div>

                {/* Expanded Log & Actions */}
                {isExpanded && (
                  <div className="px-[12px] pb-[12px] pt-[8px] border-t border-[var(--line)] flex flex-col gap-[8px]">
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--faint)]">
                      <span className="font-mono truncate">
                        Prompt: {run.prompt || '(vazio)'} · cwd: {run.cwd}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleCopyLog(e, run)}
                          className="inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] text-[11.5px] transition-colors cursor-pointer"
                        >
                          <Copy className="w-3 h-3 text-[var(--muted)]" />
                          <span>{copiedRunId === run.id ? 'Copiado!' : 'Copiar log'}</span>
                        </button>

                        {!isSkipped && (
                          <button
                            type="button"
                            disabled={openingChatRunId === run.id}
                            onClick={(e) => void handleOpenAsChat(e, run.id)}
                            className="inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-[6px] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-text)] border border-[var(--accent-line)] text-[11.5px] font-medium transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Abrir como chat</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <pre className="max-h-[260px] overflow-y-auto rounded-[8px] bg-[var(--code)] border border-[var(--line)] p-3 font-mono text-[11.5px] text-[var(--text)] whitespace-pre-wrap break-words leading-[1.5]">
                      {fullOutput.trim() ||
                        run.error ||
                        run.summary ||
                        '(Nenhuma saída de terminal registrada)'}
                    </pre>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
