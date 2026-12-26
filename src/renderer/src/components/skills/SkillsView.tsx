import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Plus } from 'lucide-react'
import {
  AgentProfile,
  Project,
  SkillImportExecutePayload,
  SkillRecord,
  SkillSavePayload
} from '../../types'
import { ToastVariant } from '../Toast'
import { SkillCard } from './SkillCard'
import { SkillEditor } from './SkillEditor'
import { SkillImportModal, SkillImportTab } from './SkillImportModal'
import { SKILL_EMPTY_STATE_TEMPLATES } from './skillUtils'

export type SkillsSubView = 'list' | 'create' | 'edit'
export type SkillsFilterMode = 'all' | 'global' | 'project' | 'imported'

function isEditableTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}

export interface SkillsViewProps {
  skills: SkillRecord[]
  projects: Project[]
  activeProject?: Project | null
  customAgents: AgentProfile[]
  subView: SkillsSubView
  selectedSkillId: string | null
  onChangeSubView: (view: SkillsSubView, skillId?: string | null) => void
  onSaveSkill: (payload: SkillSavePayload) => Promise<SkillRecord>
  onDeleteSkill: (skillId: string) => Promise<void>
  onToggleSkill: (skillId: string, enabled: boolean) => Promise<SkillRecord>
  onImportSkills: (payload: SkillImportExecutePayload) => Promise<SkillRecord[]>
  onTestSkillInChat: (skill: SkillRecord) => Promise<void> | void
  onToast?: (message: string, variant?: ToastVariant) => void
}

export const SkillsView: React.FC<SkillsViewProps> = ({
  skills,
  projects,
  activeProject,
  customAgents,
  subView,
  selectedSkillId,
  onChangeSubView,
  onSaveSkill,
  onDeleteSkill,
  onToggleSkill,
  onImportSkills,
  onTestSkillInChat,
  onToast
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [filterMode, setFilterMode] = useState<SkillsFilterMode>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importInitialTab, setImportInitialTab] = useState<SkillImportTab>('git')
  const [createDraft, setCreateDraft] = useState<Partial<SkillSavePayload> | null>(null)

  const selectedSkill = useMemo(
    () => skills.find((s) => s.id === selectedSkillId) || null,
    [skills, selectedSkillId]
  )

  useEffect(() => {
    if (subView !== 'list' || importModalOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (isEditableTarget(e.target)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [subView, importModalOpen])

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return skills.filter((skill) => {
      if (filterMode === 'global' && skill.scopeProjectId !== null) return false
      if (filterMode === 'project' && skill.scopeProjectId === null) return false
      if (filterMode === 'imported' && skill.source?.kind === 'manual') return false
      if (!q) return true

      const scopeProject = skill.scopeProjectId
        ? projects.find((p) => p.id === skill.scopeProjectId)
        : null
      return (
        skill.name.toLowerCase().includes(q) ||
        (skill.whenToUse && skill.whenToUse.toLowerCase().includes(q)) ||
        (skill.instructions && skill.instructions.toLowerCase().includes(q)) ||
        (scopeProject && scopeProject.name.toLowerCase().includes(q))
      )
    })
  }, [skills, filterMode, searchQuery, projects])

  const openImportModal = (tab: SkillImportTab = 'git'): void => {
    setImportInitialTab(tab)
    setImportModalOpen(true)
  }

  const handleStartCreate = (draft: Partial<SkillSavePayload> | null = null): void => {
    setCreateDraft(draft)
    onChangeSubView('create', null)
  }

  const handleSaveAndNavigate = async (payload: SkillSavePayload): Promise<SkillRecord> => {
    const saved = await onSaveSkill(payload)
    setCreateDraft(null)
    onToast?.(`Skill "${saved.name}" salva`, 'info')
    onChangeSubView('list', null)
    return saved
  }

  const handleDeleteAndNavigate = async (skillId: string): Promise<void> => {
    await onDeleteSkill(skillId)
    onChangeSubView('list', null)
  }

  const handleToggle = (skillId: string, enabled: boolean): void => {
    void onToggleSkill(skillId, enabled).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar skill.'
      onToast?.(msg, 'error')
    })
  }

  if (subView === 'create') {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        <SkillEditor
          mode="create"
          initialDraft={createDraft}
          projects={projects}
          activeProject={activeProject}
          customAgents={customAgents}
          onSave={handleSaveAndNavigate}
          onTestInChat={onTestSkillInChat}
          onCancel={() => {
            setCreateDraft(null)
            onChangeSubView('list', null)
          }}
          onToast={onToast}
        />
        <SkillImportModal
          isOpen={importModalOpen}
          initialTab={importInitialTab}
          projects={projects}
          activeProject={activeProject}
          onClose={() => setImportModalOpen(false)}
          onImportSkills={onImportSkills}
          onToast={onToast}
        />
      </main>
    )
  }

  if (subView === 'edit' && selectedSkill) {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
        <SkillEditor
          mode="edit"
          initialSkill={selectedSkill}
          projects={projects}
          activeProject={activeProject}
          customAgents={customAgents}
          onSave={handleSaveAndNavigate}
          onDelete={handleDeleteAndNavigate}
          onToggle={onToggleSkill}
          onTestInChat={onTestSkillInChat}
          onCancel={() => onChangeSubView('list', null)}
          onToast={onToast}
        />
        <SkillImportModal
          isOpen={importModalOpen}
          initialTab={importInitialTab}
          projects={projects}
          activeProject={activeProject}
          onClose={() => setImportModalOpen(false)}
          onImportSkills={onImportSkills}
          onToast={onToast}
        />
      </main>
    )
  }

  if (skills.length === 0) {
    return (
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)] select-none">
        {/* Header (.bhead) */}
        <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0">
          <div>
            <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              Skills
            </h1>
            <div className="text-[12px] text-[var(--muted)] mt-[1px]">Nenhuma skill ainda</div>
          </div>
          <span className="flex-1" />
        </div>

        {/* Empty Hero (matching AgentEmptyState pattern) */}
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-[6px] px-[28px] pb-[48px] overflow-y-auto">
          <p className="text-[13px] text-[var(--muted)] max-w-[460px] leading-[1.55]">
            Skills são pacotes de instruções e arquivos auxiliares (SKILL.md) que entram
            automaticamente no contexto dos chats e agentes — globais ou por projeto.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-[12px] my-[22px]">
            {SKILL_EMPTY_STATE_TEMPLATES.map((tmpl) => (
              <button
                key={tmpl.id}
                type="button"
                onClick={() =>
                  handleStartCreate(
                    tmpl.buildDraft({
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

          <div className="flex items-center gap-[10px]">
            <button
              type="button"
              onClick={() => handleStartCreate(null)}
              className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
            >
              <Plus className="w-[13px] h-[13px]" />
              <span>Criar skill</span>
            </button>
            <button
              type="button"
              onClick={() => openImportModal('git')}
              className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--hover)] text-[var(--text)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors cursor-pointer"
            >
              <Download className="w-[13px] h-[13px]" />
              <span>Importar</span>
            </button>
          </div>
        </div>

        <SkillImportModal
          isOpen={importModalOpen}
          initialTab={importInitialTab}
          projects={projects}
          activeProject={activeProject}
          onClose={() => setImportModalOpen(false)}
          onImportSkills={onImportSkills}
          onToast={onToast}
        />
      </main>
    )
  }

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)] select-none">
      {/* Header (.bhead) */}
      <div className="flex items-center gap-[12px] pt-[18px] px-[28px] pb-[16px] border-b border-[var(--line)] shrink-0 flex-wrap">
        <div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Skills
          </h1>
          <div className="text-[12px] text-[var(--muted)] mt-[1px]">
            {skills.length} {skills.length === 1 ? 'skill' : 'skills'}
          </div>
        </div>

        <span className="flex-1" />

        {/* Segmented Filter: Todas | Globais | Do projeto | Importadas */}
        <div
          role="tablist"
          aria-label="Filtrar skills"
          className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]"
        >
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'global', label: 'Globais' },
              { id: 'project', label: 'Do projeto' },
              { id: 'imported', label: 'Importadas' }
            ] as Array<{ id: SkillsFilterMode; label: string }>
          ).map((tab) => {
            const isOn = filterMode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isOn}
                onClick={() => setFilterMode(tab.id)}
                className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                  isOn
                    ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Search Field (.sfield) */}
        <div className="flex items-center gap-[7px] w-[200px] h-[30px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[var(--faint)] text-[12.5px] focus-within:border-[var(--accent)]">
          <svg
            className="w-[13px] h-[13px] stroke-current fill-none stroke-[1.6] shrink-0"
            viewBox="0 0 24 24"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.5-4.5" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchQuery('')
                e.currentTarget.blur()
              }
            }}
            placeholder="Buscar skills"
            aria-label="Buscar skills"
            className="w-full bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none text-[12.5px]"
          />
          <span className="ml-auto font-mono text-[10.5px] text-[var(--faint)]">/</span>
        </div>

        {/* ↓ Importar */}
        <button
          type="button"
          onClick={() => openImportModal('git')}
          className="inline-flex items-center gap-[6px] h-[30px] px-[11px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--hover)] text-[var(--text)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors cursor-pointer"
        >
          <Download className="w-[13px] h-[13px]" />
          <span>Importar</span>
        </button>

        {/* + Nova skill */}
        <button
          type="button"
          onClick={() => handleStartCreate(null)}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium whitespace-nowrap bg-[var(--accent)] text-white hover:opacity-95 transition-opacity cursor-pointer"
        >
          <Plus className="w-[13px] h-[13px]" />
          <span>Nova skill</span>
        </button>
      </div>

      {/* Cards Grid */}
      <div className="flex-1 overflow-y-auto">
        {filteredSkills.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-[64px] px-[28px] gap-[10px]">
            <p className="text-[13px] text-[var(--muted)]">
              Nenhuma skill encontrada para este filtro.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilterMode('all')
                setSearchQuery('')
              }}
              className="h-[28px] px-[11px] rounded-[7px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[12px] text-[var(--text)] border border-[var(--line)] cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-[14px] pt-[20px] px-[28px] pb-[24px] content-start">
            {filteredSkills.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                projects={projects}
                customAgents={customAgents}
                onOpen={(s) => onChangeSubView('edit', s.id)}
                onToggle={handleToggle}
              />
            ))}

            {/* Ghost Card (+ Nova skill) */}
            <button
              type="button"
              onClick={() => handleStartCreate(null)}
              className="min-h-[192px] rounded-[12px] p-[16px] bg-transparent border border-dashed border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[var(--hover)] flex flex-col items-center justify-center gap-[8px] text-[var(--faint)] transition-colors cursor-pointer"
            >
              <div className="w-[32px] h-[32px] rounded-[8px] border border-dashed border-[var(--fieldline)] grid place-items-center text-[var(--muted)]">
                <Plus className="w-[16px] h-[16px]" />
              </div>
              <b className="font-medium text-[var(--muted)] text-[13px]">Nova skill</b>
            </button>
          </div>
        )}
      </div>

      <SkillImportModal
        isOpen={importModalOpen}
        initialTab={importInitialTab}
        projects={projects}
        activeProject={activeProject}
        onClose={() => setImportModalOpen(false)}
        onImportSkills={onImportSkills}
        onToast={onToast}
      />
    </main>
  )
}
