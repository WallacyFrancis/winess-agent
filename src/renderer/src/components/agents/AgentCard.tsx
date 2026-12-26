import React from 'react'
import {
  AgentProfile,
  AgentRunRecord,
  CliModelsCacheMap,
  Project
} from '../../types'
import { isModelAvailableInCache, resolveModelOption } from '../../constants/models'
import { deriveAgentDescription, formatCardRoutineLine } from './agentUtils'

interface AgentCardProps {
  agent: AgentProfile
  projects: Project[]
  modelsCache: CliModelsCacheMap
  latestRun?: AgentRunRecord | null
  isRunning: boolean
  onOpen: (agent: AgentProfile) => void
  onToggleRoutine: (agentId: string, enabled: boolean) => void
}

export const AgentCard: React.FC<AgentCardProps> = ({
  agent,
  projects,
  modelsCache,
  latestRun,
  isRunning,
  onOpen,
  onToggleRoutine
}) => {
  const description = deriveAgentDescription(agent)
  const modelOption = resolveModelOption(
    modelsCache,
    agent.cliId,
    agent.modelId,
    agent.modelLabel
  )
  const isModelValid = isModelAvailableInCache(modelsCache, agent.cliId, agent.modelId)

  const scopeProject = agent.scopeProjectId
    ? projects.find((p) => p.id === agent.scopeProjectId)
    : null

  const hasErrorBorder = !isRunning && latestRun?.status === 'error'
  const routineInfo = agent.routine ? formatCardRoutineLine(agent.routine, isRunning) : null

  let cardBorderClass =
    'border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover-strong)]'
  if (isRunning) {
    cardBorderClass =
      'border-[var(--accent-focus)] ring-1 ring-[var(--accent-ring)]'
  } else if (hasErrorBorder) {
    cardBorderClass = 'border-[var(--red-line)]'
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Agente ${agent.name}`}
      onClick={() => onOpen(agent)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(agent)
        }
      }}
      className={`bg-[var(--raise)] border rounded-[12px] pt-[16px] px-[16px] pb-[14px] flex flex-col gap-[10px] min-h-[214px] min-w-0 transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${cardBorderClass}`}
    >
      {/* Emoji Container (56x56) */}
      <div className="w-[56px] h-[56px] rounded-[12px] bg-[var(--sel)] grid place-items-center text-[30px] shrink-0 emo">
        {agent.emoji || '🤖'}
      </div>

      {/* Name & Description */}
      <div className="text-[14px] font-semibold tracking-[-0.015em] leading-[1.3] text-[var(--text)] truncate">
        {agent.name}
      </div>
      <div className="text-[12.5px] text-[var(--muted)] leading-[1.45] whitespace-nowrap overflow-hidden text-overflow-ellipsis truncate">
        {description}
      </div>

      {/* Metadata Row */}
      <div className="flex items-center gap-[6px] flex-nowrap min-w-0">
        <span
          title={
            !isModelValid
              ? `Modelo indisponível no CLI: ${agent.modelId}`
              : `${agent.cliId} · ${modelOption.label}`
          }
          className={`inline-flex items-center gap-[4px] text-[10.5px] px-[6px] py-[1px] rounded-full bg-[var(--hover)] font-mono whitespace-nowrap border ${
            !isModelValid
              ? 'text-[var(--red-text)] border-[var(--red-line)]'
              : 'text-[var(--faint)] border-transparent'
          }`}
        >
          <span className="text-[9px] opacity-70 -translate-y-[0.5px]">◇</span>
          <span className="truncate max-w-[140px]">{modelOption.label}</span>
          {!isModelValid && (
            <span className="w-[5px] h-[5px] rounded-full bg-[var(--red)] shrink-0" />
          )}
        </span>

        {agent.scopeProjectId !== null && (
          <span
            title={
              scopeProject
                ? scopeProject.path
                : 'Pasta do projeto de escopo não encontrada'
            }
            className={`inline-flex items-center gap-[5px] text-[11.5px] px-[8px] py-[2px] rounded-full bg-[var(--hover)] border whitespace-nowrap truncate ${
              !scopeProject || scopeProject.missing
                ? 'text-[var(--amber-text)] border-[var(--amber-line)]'
                : 'text-[var(--muted)] border-[var(--line)]'
            }`}
          >
            <i className="emo text-[11px]">📁</i>
            <span className="truncate max-w-[110px]">
              {scopeProject ? scopeProject.name : 'Projeto ausente'}
            </span>
          </span>
        )}
      </div>

      {/* Bottom Routine Row */}
      <div
        className={`mt-auto flex items-center gap-[8px] min-h-[22px] text-[11.5px] whitespace-nowrap min-w-0 ${
          routineInfo?.state === 'running'
            ? 'text-[var(--accent-text)]'
            : routineInfo?.state === 'paused'
              ? 'text-[var(--faint)]'
              : 'text-[var(--muted)]'
        }`}
      >
        {agent.routine && routineInfo ? (
          <>
            {isRunning && <span className="live-dot" />}
            <span className="overflow-hidden text-overflow-ellipsis truncate min-w-0">
              {routineInfo.text}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              role="switch"
              aria-checked={agent.routine.enabled}
              aria-label={
                agent.routine.enabled
                  ? `Pausar rotina de ${agent.name}`
                  : `Ativar rotina de ${agent.name}`
              }
              onClick={(e) => {
                e.stopPropagation()
                onToggleRoutine(agent.id, !agent.routine?.enabled)
              }}
              className={`w-[26px] h-[15px] rounded-full relative shrink-0 transition-colors scale-[0.92] origin-right cursor-pointer ${
                agent.routine.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
              }`}
            >
              <span
                className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
                  agent.routine.enabled ? 'left-[13px]' : 'left-[2px]'
                }`}
              />
            </button>
          </>
        ) : isRunning ? (
          <>
            <span className="live-dot" />
            <span className="text-[var(--accent-text)] truncate">rodando agora</span>
          </>
        ) : null}
      </div>
    </div>
  )
}
