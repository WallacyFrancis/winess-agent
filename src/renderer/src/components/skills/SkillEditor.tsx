import React, { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Play, Plus, Trash2, X } from 'lucide-react'
import {
  AgentProfile,
  Project,
  SkillApplicabilityMode,
  SkillAuxFile,
  SkillRecord,
  SkillSavePayload,
  SkillTriggerMode
} from '../../types'
import { EmojiPicker } from '../shared/EmojiPicker'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { ToastVariant } from '../Toast'
import {
  formatFileSize,
  formatSkillSourceLabel,
  renderSkillMarkdown,
  SKILL_TRIGGER_OPTIONS
} from './skillUtils'

export interface SkillEditorProps {
  mode: 'create' | 'edit'
  initialSkill?: SkillRecord | null
  initialDraft?: Partial<SkillSavePayload> | null
  projects: Project[]
  activeProject?: Project | null
  customAgents: AgentProfile[]
  onSave: (payload: SkillSavePayload) => Promise<SkillRecord>
  onDelete?: (skillId: string) => Promise<void>
  onToggle?: (skillId: string, enabled: boolean) => Promise<SkillRecord>
  onTestInChat: (skill: SkillRecord) => Promise<void> | void
  onCancel: () => void
  onToast?: (message: string, variant?: ToastVariant) => void
}

interface StagedAuxFile {
  path: string
  name: string
  size: number
}

function resolveInitialApplicability(
  skill?: Pick<Partial<SkillRecord>, 'appliesTo' | 'agentIds'> | null
): SkillApplicabilityMode {
  if (skill?.appliesTo === 'all' || skill?.appliesTo === 'linked') {
    return skill.appliesTo
  }
  return Array.isArray(skill?.agentIds) && skill.agentIds.length > 0 ? 'linked' : 'all'
}

export const SkillEditor: React.FC<SkillEditorProps> = ({
  mode,
  initialSkill,
  initialDraft,
  projects,
  customAgents,
  onSave,
  onDelete,
  onToggle,
  onTestInChat,
  onCancel,
  onToast
}) => {
  const seed = mode === 'edit' ? initialSkill : initialDraft
  const emojiSlotRef = useRef<HTMLButtonElement>(null)
  const agentPickerRef = useRef<HTMLDivElement>(null)

  const [emoji, setEmoji] = useState<string>(seed?.emoji || '✨')
  const [name, setName] = useState<string>(seed?.name || '')
  const [whenToUse, setWhenToUse] = useState<string>(seed?.whenToUse || '')
  const [scopeProjectId, setScopeProjectId] = useState<string | null>(
    seed?.scopeProjectId !== undefined ? seed.scopeProjectId : null
  )
  const [trigger, setTrigger] = useState<SkillTriggerMode>(seed?.trigger || 'auto')
  const [appliesTo, setAppliesTo] = useState<SkillApplicabilityMode>(() =>
    resolveInitialApplicability(seed)
  )
  const [enabled, setEnabled] = useState<boolean>(
    seed?.enabled !== undefined ? seed.enabled : true
  )
  const [agentIds, setAgentIds] = useState<string[]>(seed?.agentIds || [])
  const [instructions, setInstructions] = useState<string>(seed?.instructions || '')
  const [existingFiles, setExistingFiles] = useState<SkillAuxFile[]>(initialSkill?.files || [])
  const [removedRelativePaths, setRemovedRelativePaths] = useState<string[]>([])
  const [stagedAuxFiles, setStagedAuxFiles] = useState<StagedAuxFile[]>([])

  const [instructionsTab, setInstructionsTab] = useState<'edit' | 'preview'>('edit')
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [agentPickerOpen, setAgentPickerOpen] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  // Sync state when switching between skills in edit mode or templates in create mode
  useEffect(() => {
    const nextSeed = mode === 'edit' ? initialSkill : initialDraft
    setEmoji(nextSeed?.emoji || '✨')
    setName(nextSeed?.name || '')
    setWhenToUse(nextSeed?.whenToUse || '')
    setScopeProjectId(
      nextSeed?.scopeProjectId !== undefined ? nextSeed.scopeProjectId : null
    )
    setTrigger(nextSeed?.trigger || 'auto')
    setAppliesTo(resolveInitialApplicability(nextSeed))
    setEnabled(nextSeed?.enabled !== undefined ? nextSeed.enabled : true)
    setAgentIds(nextSeed?.agentIds || [])
    setInstructions(nextSeed?.instructions || '')
    setExistingFiles(initialSkill?.files || [])
    setRemovedRelativePaths([])
    setStagedAuxFiles([])
    setConfirmDeleteOpen(false)
    setAgentPickerOpen(false)
  }, [initialSkill?.id, initialDraft, mode])

  // Close agent picker popover on outside click
  useEffect(() => {
    if (!agentPickerOpen) return
    const handleMouseDown = (e: MouseEvent): void => {
      if (agentPickerRef.current && !agentPickerRef.current.contains(e.target as Node)) {
        setAgentPickerOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [agentPickerOpen])

  const scopeOptions = useMemo<InlineSelectOption[]>(
    () => [
      { value: '', label: 'Global (todos os projetos)' },
      ...projects.map((p) => ({
        value: p.id,
        label: `Projeto · ${p.name}`
      }))
    ],
    [projects]
  )

  const triggerOptions = useMemo<InlineSelectOption[]>(
    () =>
      SKILL_TRIGGER_OPTIONS.map((opt) => ({
        value: opt.value,
        label: opt.label
      })),
    []
  )

  const linkedAgents = useMemo(
    () => customAgents.filter((a) => agentIds.includes(a.id)),
    [customAgents, agentIds]
  )

  const availableAgentsToAdd = useMemo(
    () => customAgents.filter((a) => !agentIds.includes(a.id)),
    [customAgents, agentIds]
  )

  const isDirty = useMemo(() => {
    if (mode === 'create' || !initialSkill) return true
    if ((emoji || '✨') !== (initialSkill.emoji || '✨')) return true
    if (name !== initialSkill.name) return true
    if (whenToUse !== initialSkill.whenToUse) return true
    if (scopeProjectId !== initialSkill.scopeProjectId) return true
    if (trigger !== initialSkill.trigger) return true
    if (appliesTo !== resolveInitialApplicability(initialSkill)) return true
    if (enabled !== initialSkill.enabled) return true
    if (instructions !== initialSkill.instructions) return true
    if (stagedAuxFiles.length > 0 || removedRelativePaths.length > 0) return true
    if (
      agentIds.length !== initialSkill.agentIds.length ||
      agentIds.some((id, idx) => initialSkill.agentIds[idx] !== id)
    ) {
      return true
    }
    return false
  }, [
    mode,
    initialSkill,
    emoji,
    name,
    whenToUse,
    scopeProjectId,
    trigger,
    appliesTo,
    enabled,
    instructions,
    stagedAuxFiles,
    removedRelativePaths,
    agentIds
  ])

  const buildPayload = (): SkillSavePayload => ({
    id: initialSkill?.id,
    name: name.trim() || 'Nova skill',
    emoji: emoji || '✨',
    whenToUse: whenToUse.trim(),
    scopeProjectId,
    trigger,
    appliesTo,
    enabled,
    agentIds,
    instructions,
    files: existingFiles,
    source: initialSkill?.source || { kind: 'manual' },
    stagedAuxFilePaths:
      stagedAuxFiles.length > 0 ? stagedAuxFiles.map((f) => f.path) : undefined,
    removedAuxRelativePaths:
      removedRelativePaths.length > 0 ? removedRelativePaths : undefined
  })

  const handleSave = async (): Promise<SkillRecord | null> => {
    if (isSaving) return null
    setIsSaving(true)
    try {
      const saved = await onSave(buildPayload())
      setExistingFiles(saved.files || [])
      setStagedAuxFiles([])
      setRemovedRelativePaths([])
      return saved
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar skill.'
      onToast?.(msg, 'error')
      return null
    } finally {
      setIsSaving(false)
    }
  }

  const handleTestInChat = async (): Promise<void> => {
    if (isSaving) return
    if (mode === 'create' || isDirty || !initialSkill) {
      const saved = await handleSave()
      if (!saved) return
      await onTestInChat(saved)
    } else {
      await onTestInChat(initialSkill)
    }
  }

  const handleToggleEnabled = async (): Promise<void> => {
    const nextEnabled = !enabled
    setEnabled(nextEnabled)
    if (mode === 'edit' && initialSkill?.id && onToggle) {
      try {
        await onToggle(initialSkill.id, nextEnabled)
      } catch (err) {
        setEnabled(!nextEnabled)
        const msg = err instanceof Error ? err.message : 'Erro ao alternar status da skill.'
        onToast?.(msg, 'error')
      }
    }
  }

  const handleAddAuxFiles = async (): Promise<void> => {
    try {
      const picked = await window.winessAPI.skillsPickAuxFiles()
      if (!picked || picked.length === 0) return
      setStagedAuxFiles((prev) => {
        const existingPaths = new Set(prev.map((f) => f.path))
        const nextItems = picked.filter((item) => !existingPaths.has(item.path))
        return [...prev, ...nextItems]
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao selecionar arquivos auxiliares.'
      onToast?.(msg, 'error')
    }
  }

  const handleRemoveExistingAuxFile = (relativePath: string): void => {
    setExistingFiles((prev) => prev.filter((f) => f.relativePath !== relativePath))
    setRemovedRelativePaths((prev) =>
      prev.includes(relativePath) ? prev : [...prev, relativePath]
    )
  }

  const handleRemoveStagedAuxFile = (filePath: string): void => {
    setStagedAuxFiles((prev) => prev.filter((f) => f.path !== filePath))
  }

  const isImported = Boolean(initialSkill?.source && initialSkill.source.kind !== 'manual')

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Scrollable Editor Body */}
      <div className="flex-1 min-h-0 overflow-y-auto pt-[22px] pb-[28px] px-[24px]">
        <div className="max-w-[780px] w-full mx-auto flex flex-col">
          {/* Top Row: Emoji (56x56) + Title */}
          <div className="flex items-center gap-[14px] mb-[18px]">
            <button
              ref={emojiSlotRef}
              type="button"
              onClick={() => setEmojiPickerOpen((prev) => !prev)}
              title="Alterar emoji da skill"
              aria-label="Alterar emoji da skill"
              className={`w-[56px] h-[56px] rounded-[12px] border grid place-items-center text-[30px] shrink-0 transition-colors cursor-pointer emo ${
                emojiPickerOpen
                  ? 'bg-[var(--sel)] border-[var(--line)] shadow-[0_0_0_1px_var(--line)]'
                  : 'bg-[var(--raise)] border-[var(--line)] hover:bg-[var(--sel)]'
              }`}
            >
              {emoji || '✨'}
            </button>

            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome da skill"
              aria-label="Nome da skill"
              className="flex-1 min-w-0 text-[24px] font-bold tracking-[-0.03em] leading-[1.2] py-[4px] border-0 bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
            />
          </div>

          {/* Properties Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-[188px_1fr] gap-y-[10px] gap-x-[14px] items-start text-[12.5px] mb-[16px]">
            {/* 1. Quando usar */}
            <div className="flex flex-col pt-[5px]">
              <span className="text-[var(--muted)] font-medium">Quando usar</span>
              <span className="text-[11px] text-[var(--faint)] leading-[1.35]">
                o agente lê isso pra decidir
              </span>
            </div>
            <div className="min-w-0">
              <input
                type="text"
                value={whenToUse}
                onChange={(e) => setWhenToUse(e.target.value)}
                placeholder="Ex.: Ao criar testes unitários, revisar PRs ou configurar ESLint…"
                aria-label="Quando usar esta skill"
                className="w-full h-[32px] px-[10px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {/* 2. Escopo */}
            <div className="flex items-center min-h-[30px]">
              <span className="text-[var(--muted)] font-medium">Escopo</span>
            </div>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              <InlineSelect
                ariaLabel="Escopo da skill"
                value={scopeProjectId || ''}
                options={scopeOptions}
                onChange={(val) => setScopeProjectId(val ? val : null)}
              />
            </div>

            {/* 3. Gatilho */}
            <div className="flex items-center min-h-[30px]">
              <span className="text-[var(--muted)] font-medium">Gatilho</span>
            </div>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              <InlineSelect
                ariaLabel="Gatilho da skill"
                value={trigger}
                options={triggerOptions}
                onChange={(val) => setTrigger(val as SkillTriggerMode)}
              />
            </div>

            {/* 4. Aplica a */}
            <div className="flex items-center min-h-[30px]">
              <span className="text-[var(--muted)] font-medium">Aplica a</span>
            </div>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              <div
                role="radiogroup"
                aria-label="Abrangência da skill"
                className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]"
              >
                {(
                  [
                    { id: 'all', label: 'Todos os agentes do escopo' },
                    { id: 'linked', label: 'Só agentes vinculados' }
                  ] as Array<{ id: SkillApplicabilityMode; label: string }>
                ).map((opt) => {
                  const isOn = appliesTo === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={isOn}
                      onClick={() => {
                        setAppliesTo(opt.id)
                        if (opt.id === 'all') {
                          setAgentPickerOpen(false)
                        }
                      }}
                      className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                        isOn
                          ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 5. Usada por */}
            <div className="flex items-center min-h-[30px]">
              <span className="text-[var(--muted)] font-medium">Usada por</span>
            </div>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {appliesTo === 'all' ? (
                <span className="inline-flex items-center h-[26px] px-[10px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[12px] text-[var(--muted)]">
                  Qualquer agente do escopo
                </span>
              ) : (
                <>
                  {linkedAgents.map((agent) => (
                    <span
                      key={agent.id}
                      className="inline-flex items-center gap-[5px] h-[26px] pl-[8px] pr-[5px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <i className="emo text-[12px]">{agent.emoji || '🤖'}</i>
                      <span className="max-w-[140px] truncate">{agent.name}</span>
                      <button
                        type="button"
                        aria-label={`Desvincular agente ${agent.name}`}
                        onClick={() =>
                          setAgentIds((prev) => prev.filter((id) => id !== agent.id))
                        }
                        className="w-[16px] h-[16px] rounded-full grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                      >
                        <X className="w-[10px] h-[10px]" />
                      </button>
                    </span>
                  ))}

                  <div ref={agentPickerRef} className="relative inline-block">
                    <button
                      type="button"
                      onClick={() => setAgentPickerOpen((prev) => !prev)}
                      title="Vincular agente"
                      aria-label="Vincular agente à skill"
                      className="inline-flex items-center justify-center gap-[4px] h-[26px] px-[9px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] border border-dashed border-[var(--fieldline)] text-[12px] text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                    >
                      <Plus className="w-[12px] h-[12px]" />
                      <span>{linkedAgents.length === 0 ? 'Vincular agente' : 'Adicionar'}</span>
                    </button>

                    {agentPickerOpen && (
                      <div className="absolute left-0 top-full mt-1.5 z-40 w-[230px] p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-xl flex flex-col max-h-[220px] overflow-y-auto">
                        {availableAgentsToAdd.length === 0 ? (
                          <div className="px-2.5 py-2 text-[12px] text-[var(--faint)] text-center">
                            {customAgents.length === 0
                              ? 'Nenhum agente criado ainda'
                              : 'Todos os agentes já vinculados'}
                          </div>
                        ) : (
                          availableAgentsToAdd.map((agent) => (
                            <button
                              key={agent.id}
                              type="button"
                              onClick={() => {
                                setAgentIds((prev) => [...prev, agent.id])
                                setAgentPickerOpen(false)
                              }}
                              className="flex items-center gap-[8px] px-[9px] py-[6px] rounded-[6px] text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                            >
                              <i className="emo text-[14px] shrink-0">{agent.emoji || '🤖'}</i>
                              <span className="truncate">{agent.name}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {linkedAgents.length === 0 && (
                    <span className="text-[11.5px] text-[var(--faint)]">
                      Nenhum agente vinculado
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Section: Instruções */}
          <div className="border-t border-[var(--line)] pt-[14px] pb-[12px]">
            <div className="flex items-center gap-[8px] mb-[8px]">
              <span className="text-[12px] text-[var(--muted)] font-medium">Instruções</span>
              <span className="flex-1" />
              <div
                role="tablist"
                aria-label="Modo de visualização das instruções"
                className="flex gap-[2px] p-[2px] rounded-[7px] bg-[var(--hover)]"
              >
                {(
                  [
                    { id: 'edit', label: 'Editar' },
                    { id: 'preview', label: 'Prévia' }
                  ] as const
                ).map((tab) => {
                  const isOn = instructionsTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isOn}
                      onClick={() => setInstructionsTab(tab.id)}
                      className={`text-[11.5px] px-[9px] py-[3px] rounded-[5px] whitespace-nowrap transition-colors cursor-pointer ${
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
            </div>

            {instructionsTab === 'edit' ? (
              <textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder={'# Objetivo\nDescreva passo a passo como o agente deve aplicar esta skill…'}
                aria-label="Instruções da skill em Markdown"
                className="w-full min-h-[260px] bg-[var(--field)] border border-[var(--fieldline)] rounded-[10px] px-[14px] py-[12px] font-mono text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] leading-[1.6] focus:border-[var(--accent)] focus:outline-none resize-y"
              />
            ) : (
              <div className="w-full min-h-[260px] bg-[var(--raise)] border border-[var(--line)] rounded-[10px] px-[16px] py-[14px]">
                {renderSkillMarkdown(instructions)}
              </div>
            )}
          </div>

          {/* Section: Arquivos auxiliares */}
          <div className="border-t border-[var(--line)] pt-[14px] pb-[8px]">
            <div className="flex items-center gap-[8px] text-[12px] mb-[8px]">
              <span className="text-[var(--muted)] font-medium">Arquivos auxiliares</span>
              <span className="ml-auto text-[11.5px] text-[var(--faint)]">
                vão junto com a skill
              </span>
            </div>

            <div className="flex flex-col gap-[4px]">
              {existingFiles.map((file) => (
                <div
                  key={file.relativePath}
                  className="flex items-center gap-[8px] h-[28px] px-[9px] rounded-[7px] hover:bg-[var(--hover)] text-[var(--text)] text-[12.5px]"
                >
                  <FileText className="w-[13.5px] h-[13.5px] text-[var(--faint)] shrink-0" />
                  <span
                    title={file.relativePath}
                    className="font-mono text-[11.5px] text-[var(--muted)] truncate min-w-0"
                  >
                    {file.relativePath}
                  </span>
                  {file.size !== undefined && (
                    <span className="text-[11px] text-[var(--faint)] shrink-0">
                      {formatFileSize(file.size)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remover arquivo ${file.relativePath}`}
                    onClick={() => handleRemoveExistingAuxFile(file.relativePath)}
                    className="ml-auto text-[var(--faint)] hover:text-[var(--text)] w-[22px] h-[22px] grid place-items-center rounded-[5px] cursor-pointer"
                  >
                    <X className="w-[12px] h-[12px]" />
                  </button>
                </div>
              ))}

              {stagedAuxFiles.map((file) => (
                <div
                  key={file.path}
                  className="flex items-center gap-[8px] h-[28px] px-[9px] rounded-[7px] bg-[var(--accent-tint)] border border-[var(--accent-line)] text-[var(--text)] text-[12.5px]"
                >
                  <FileText className="w-[13.5px] h-[13.5px] text-[var(--accent-text)] shrink-0" />
                  <span
                    title={file.path}
                    className="font-mono text-[11.5px] text-[var(--text)] truncate min-w-0"
                  >
                    {file.name}
                  </span>
                  <span className="text-[10px] px-[5px] py-[0.5px] rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                    novo
                  </span>
                  {file.size > 0 && (
                    <span className="text-[11px] text-[var(--faint)] shrink-0">
                      {formatFileSize(file.size)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remover arquivo ${file.name}`}
                    onClick={() => handleRemoveStagedAuxFile(file.path)}
                    className="ml-auto text-[var(--faint)] hover:text-[var(--text)] w-[22px] h-[22px] grid place-items-center rounded-[5px] cursor-pointer"
                  >
                    <X className="w-[12px] h-[12px]" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() => void handleAddAuxFiles()}
                className="self-start flex items-center gap-[6px] h-[28px] px-[9px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] text-[12.5px] rounded-[7px] transition-colors cursor-pointer mt-[2px]"
              >
                <Plus className="w-[13px] h-[13px]" />
                <span>Adicionar</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="flex items-center gap-[10px] px-[24px] py-[12px] border-t border-[var(--line)] bg-[var(--bg)] shrink-0 flex-wrap">
        {/* Left: Delete (edit mode) + Enable Switch + Imported Badge */}
        <div className="flex items-center gap-[10px] min-w-0 flex-wrap">
          {mode === 'edit' && initialSkill?.id && onDelete && (
            <>
              {!confirmDeleteOpen ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="inline-flex items-center gap-[6px] h-[30px] px-[11px] rounded-[8px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-[13px] h-[13px]" />
                  <span>Excluir</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-[6px]">
                  <span className="text-[12px] text-[var(--red-text)]">
                    Confirmar exclusão?
                  </span>
                  <button
                    type="button"
                    onClick={() => void onDelete(initialSkill.id)}
                    className="h-[28px] px-[10px] rounded-[7px] bg-[var(--red)] text-white text-[12px] font-medium cursor-pointer"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="h-[28px] px-[9px] rounded-[7px] bg-[var(--hover)] text-[var(--muted)] text-[12px] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </>
          )}

          <div className="flex items-center gap-[7px] pl-[2px]">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={enabled ? 'Desativar skill' : 'Ativar skill'}
              onClick={() => void handleToggleEnabled()}
              className={`w-[28px] h-[16px] rounded-full relative shrink-0 transition-colors cursor-pointer ${
                enabled ? 'bg-[var(--accent)]' : 'bg-[var(--switch-track-off)]'
              }`}
            >
              <span
                className={`absolute top-[2px] w-[12px] h-[12px] rounded-full bg-white transition-all ${
                  enabled ? 'left-[14px]' : 'left-[2px]'
                }`}
              />
            </button>
            <span className="text-[12px] text-[var(--muted)]">
              {enabled ? 'Ativa' : 'Desativada'}
            </span>
          </div>

          {isImported && initialSkill?.source && (
            <span
              title={formatSkillSourceLabel(initialSkill.source)}
              className="inline-flex items-center text-[11px] px-[8px] py-[2px] rounded-full bg-[var(--hover)] text-[var(--muted)] border border-[var(--line)] max-w-[200px] truncate"
            >
              {formatSkillSourceLabel(initialSkill.source)}
            </span>
          )}
        </div>

        <span className="flex-1" />

        {/* Right: Cancel + Testar num chat + Salvar skill */}
        <div className="flex items-center gap-[8px]">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <span>Cancelar</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleTestInChat()}
            className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-[11.5px] h-[11.5px]" />
            <span>Testar num chat</span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-[6px] h-[30px] px-[13px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
          >
            <span>{isSaving ? 'Salvando…' : 'Salvar skill'}</span>
          </button>
        </div>
      </div>

      {emojiPickerOpen && (
        <EmojiPicker
          anchorRect={emojiSlotRef.current?.getBoundingClientRect() || null}
          onSelect={(picked) => setEmoji(picked)}
          onRemove={() => setEmoji('✨')}
          onClose={() => setEmojiPickerOpen(false)}
        />
      )}
    </div>
  )
}
