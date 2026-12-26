import React from 'react'
import { AgentId, AgentProfile, Project } from '../../types'
import { EMPTY_STATE_TEMPLATES } from './agentUtils'

interface AgentEmptyStateProps {
  defaultCliId: AgentId
  activeProject?: Project | null
  projects: Project[]
  onSelectTemplate: (draft: Partial<AgentProfile>) => void
  onCreateBlank: () => void
}

export const AgentEmptyState: React.FC<AgentEmptyStateProps> = ({
  defaultCliId,
  activeProject,
  projects,
  onSelectTemplate,
  onCreateBlank
}) => {
  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)] select-none">
      {/* Header (.bhead) */}
      <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0">
        <div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Agentes
          </h1>
          <div className="text-[12px] text-[var(--muted)] mt-[1px]">Nenhum agente ainda</div>
        </div>
        <span className="flex-1" />
      </div>

      {/* Empty Hero (.empty) */}
      <div className="flex-1 flex flex-col items-center justify-center text-center gap-[6px] px-[28px] pb-[48px] overflow-y-auto">
        <p className="text-[13px] text-[var(--muted)] max-w-[440px] leading-[1.55]">
          Crie um agente com nome, emoji e instruções. Qualquer um conversa com você num chat
          próprio, e a rotina é um agendamento opcional.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-[12px] my-[22px]">
          {EMPTY_STATE_TEMPLATES.map((tmpl) => (
            <button
              key={tmpl.id}
              type="button"
              onClick={() =>
                onSelectTemplate(
                  tmpl.buildDraft({
                    defaultCliId,
                    activeProject,
                    projects
                  })
                )
              }
              className="w-[240px] min-h-[148px] text-left bg-[var(--raise)] border border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover-strong)] rounded-[12px] p-[16px] flex flex-col gap-[8px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <div className="w-[44px] h-[44px] rounded-[10px] bg-[var(--sel)] grid place-items-center text-[24px] shrink-0 emo">
                {tmpl.emoji}
              </div>
              <b className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text)]">
                {tmpl.title}
              </b>
              <span className="text-[12.5px] text-[var(--muted)] leading-[1.45]">
                {tmpl.description}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onCreateBlank}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
        >
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6]"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Criar agente</span>
        </button>
      </div>
    </div>
  )
}
