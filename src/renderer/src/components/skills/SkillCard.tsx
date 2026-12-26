import React from 'react'
import { AgentProfile, Project, SkillApplicabilityMode, SkillRecord } from '../../types'
import { formatSkillRelativeDate } from './skillUtils'

export interface SkillCardProps {
  skill: SkillRecord
  projects: Project[]
  customAgents: AgentProfile[]
  onOpen: (skill: SkillRecord) => void
  onToggle: (skillId: string, enabled: boolean) => void
}

export const SkillCard: React.FC<SkillCardProps> = ({
  skill,
  projects,
  customAgents,
  onOpen,
  onToggle
}) => {
  const scopeProject = skill.scopeProjectId
    ? projects.find((p) => p.id === skill.scopeProjectId)
    : null

  const linkedAgents = customAgents.filter((a) => skill.agentIds.includes(a.id))
  const applicability: SkillApplicabilityMode =
    skill.appliesTo === 'all' || skill.appliesTo === 'linked'
      ? skill.appliesTo
      : linkedAgents.length > 0
        ? 'linked'
        : 'all'
  const visibleAgents = linkedAgents.slice(0, 3)
  const extraAgentsCount = Math.max(0, linkedAgents.length - visibleAgents.length)
  const isImported = skill.source && skill.source.kind !== 'manual'
  const relativeDate = formatSkillRelativeDate(skill.updatedAt || skill.createdAt)

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Skill ${skill.name}`}
      onClick={() => onOpen(skill)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(skill)
        }
      }}
      className={`bg-[var(--raise)] border border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover-strong)] rounded-[12px] pt-[16px] px-[16px] pb-[14px] flex flex-col gap-[10px] min-h-[192px] min-w-0 transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
        !skill.enabled ? 'opacity-55 hover:opacity-80' : ''
      }`}
    >
      {/* Emoji Container (44x44) */}
      <div className="w-[44px] h-[44px] rounded-[10px] bg-[var(--sel)] grid place-items-center text-[22px] shrink-0 emo">
        {skill.emoji || '✨'}
      </div>

      {/* Title & When to Use */}
      <div className="flex flex-col gap-[3px] min-w-0">
        <div className="text-[14px] font-semibold tracking-[-0.015em] leading-[1.3] text-[var(--text)] truncate">
          {skill.name}
        </div>
        <div
          title={skill.whenToUse || undefined}
          className="text-[12.5px] text-[var(--muted)] leading-[1.45] truncate"
        >
          {skill.whenToUse?.trim() || 'Sem descrição de uso configurada.'}
        </div>
      </div>

      {/* Metadata Row: Scope Pill + Imported Pill + Relative Date */}
      <div className="flex items-center gap-[6px] flex-nowrap min-w-0">
        {skill.scopeProjectId === null ? (
          <span
            title="Disponível em todos os projetos"
            className="inline-flex items-center gap-[4px] text-[11px] px-[7px] py-[1.5px] rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-line)] whitespace-nowrap shrink-0"
          >
            <i className="emo text-[10.5px]">🌐</i>
            <span>Global</span>
          </span>
        ) : (
          <span
            title={
              scopeProject
                ? scopeProject.path
                : 'Pasta do projeto de escopo não encontrada'
            }
            className={`inline-flex items-center gap-[4px] text-[11px] px-[7px] py-[1.5px] rounded-full border whitespace-nowrap truncate min-w-0 ${
              !scopeProject || scopeProject.missing
                ? 'bg-[var(--amber-soft)] text-[var(--amber-text)] border-[var(--amber-line)]'
                : 'bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber-line)]'
            }`}
          >
            <i className="emo text-[10.5px] shrink-0">📁</i>
            <span className="truncate max-w-[104px]">
              {scopeProject ? scopeProject.name : 'Projeto ausente'}
            </span>
          </span>
        )}

        {isImported && (
          <span className="inline-flex items-center text-[10.5px] px-[7px] py-[1.5px] rounded-full bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)] whitespace-nowrap shrink-0">
            Importada
          </span>
        )}

        {relativeDate && (
          <span className="ml-auto text-[11px] text-[var(--faint)] whitespace-nowrap shrink-0">
            {relativeDate}
          </span>
        )}
      </div>

      {/* Footer Row: Applicability Mode / Linked Agents + Enable/Disable Switch */}
      <div className="mt-auto pt-[8px] border-t border-[var(--line)] flex items-center gap-[8px] min-h-[26px] min-w-0">
        {applicability === 'all' ? (
          <span
            title="Todos os agentes do escopo"
            className="text-[11.5px] text-[var(--faint)] truncate"
          >
            Todos do escopo
          </span>
        ) : linkedAgents.length > 0 ? (
          <div className="flex items-center gap-[6px] min-w-0" title="Só agentes vinculados">
            <div className="flex items-center -space-x-[5px] shrink-0">
              {visibleAgents.map((agent) => (
                <span
                  key={agent.id}
                  title={agent.name}
                  className="w-[20px] h-[20px] rounded-full bg-[var(--sel)] border border-[var(--raise)] grid place-items-center text-[11px] emo"
                >
                  {agent.emoji || '🤖'}
                </span>
              ))}
              {extraAgentsCount > 0 && (
                <span className="w-[20px] h-[20px] rounded-full bg-[var(--hover)] border border-[var(--raise)] grid place-items-center text-[9.5px] text-[var(--muted)] font-medium">
                  +{extraAgentsCount}
                </span>
              )}
            </div>
            <span className="text-[11.5px] text-[var(--muted)] truncate">
              Só vinculados · {linkedAgents.length}
            </span>
          </div>
        ) : (
          <span
            title="Só agentes vinculados (nenhum agente vinculado)"
            className="text-[11.5px] text-[var(--faint)] truncate"
          >
            Só vinculados · nenhum
          </span>
        )}

        <span className="flex-1" />

        <button
          type="button"
          role="switch"
          aria-checked={skill.enabled}
          aria-label={
            skill.enabled ? `Desativar skill ${skill.name}` : `Ativar skill ${skill.name}`
          }
          onClick={(e) => {
            e.stopPropagation()
            onToggle(skill.id, !skill.enabled)
          }}
          className={`w-[26px] h-[15px] rounded-full relative shrink-0 transition-colors scale-[0.92] origin-right cursor-pointer ${
            skill.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
          }`}
        >
          <span
            className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
              skill.enabled ? 'left-[13px]' : 'left-[2px]'
            }`}
          />
        </button>
      </div>
    </div>
  )
}
