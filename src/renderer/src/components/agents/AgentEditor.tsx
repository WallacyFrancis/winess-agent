import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileText, Folder, Lock, Play, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import {
  AgentEffort,
  AgentExecutionMode,
  AgentId,
  AgentInfo,
  AgentIntervalUnit,
  AgentKnowledgeItem,
  AgentMissedPolicy,
  AgentProfile,
  AgentRoutine,
  AgentRoutineFrequency,
  AgentToolId,
  AgentVaultEnvMapping,
  CliModelsCacheMap,
  MachineIdentity,
  PermissionsSettings,
  PluginRecord,
  Project,
  SkillRecord,
  VaultSecretMeta
} from '../../types'
import {
  getDynamicModelsForProvider,
  isModelAvailableInCache,
  resolveModelOption
} from '../../constants/models'
import { EmojiPicker } from '../shared/EmojiPicker'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import {
  AGENT_TOOL_OPTIONS,
  DEFAULT_AGENT_TOOLS,
  WEEKDAY_OPTIONS
} from './agentUtils'
import { isActiveAgentId, resolveFallbackAgentId } from '../../../../shared/agents'
import { validateAgentEnvVarName } from '../../../../shared/vault'
import {
  ActionOverrideChoice,
  buildPermissionsPayload,
  PermissionsChoice,
  PermissionsDraftState,
  readPermissionsDraft,
  RestrictOverrideChoice
} from './agentPermissionsDraft'
import {
  formatGlobalLevelSummary,
  PERMISSION_ACTION_LABELS,
  PERMISSION_ACTION_ROWS
} from '../settings/permissionsUtils'

const CLI_DISPLAY_NAMES: Partial<Record<AgentId, string>> = {
  antigravity: 'Antigravity',
  codex: 'OpenAI Codex CLI',
  gemini: 'Gemini CLI',
  cursor: 'Cursor Agent',
  claude: 'Claude Code'
}

interface AgentEditorProps {
  mode: 'create' | 'edit'
  initialDraft?: Partial<AgentProfile>
  cliAgents: AgentInfo[]
  defaultCliId: AgentId
  projects: Project[]
  skills?: SkillRecord[]
  globalPermissions?: PermissionsSettings
  plugins?: PluginRecord[]
  currentMachine?: MachineIdentity | null
  onSyncAgentSkills?: (agentId: string, linkedSkillIds: string[]) => Promise<void>
  modelsCache: CliModelsCacheMap
  onRefreshModels: (cliId: AgentId) => Promise<void> | void
  onSave: (draft: Partial<AgentProfile> & { id?: string }) => Promise<AgentProfile>
  onSaveAndTest?: (
    draft: Partial<AgentProfile> & { id?: string },
    promptOverride?: string,
    linkedSkillIds?: string[]
  ) => Promise<void>
  onCancel?: () => void
  onDelete?: (agentId: string) => Promise<void> | void
}

export const AgentEditor: React.FC<AgentEditorProps> = ({
  mode,
  initialDraft,
  cliAgents,
  defaultCliId,
  projects,
  skills = [],
  globalPermissions,
  plugins: pluginsProp,
  currentMachine: currentMachineProp,
  onSyncAgentSkills,
  modelsCache,
  onRefreshModels,
  onSave,
  onSaveAndTest,
  onCancel,
  onDelete
}) => {
  const emojiSlotRef = useRef<HTMLButtonElement>(null)
  const addKnowledgeMenuRef = useRef<HTMLDivElement>(null)
  const skillPickerRef = useRef<HTMLDivElement>(null)
  const skillSearchInputRef = useRef<HTMLInputElement>(null)
  const pluginPickerRef = useRef<HTMLDivElement>(null)
  const pluginSearchInputRef = useRef<HTMLInputElement>(null)

  const selectableClis = useMemo<Array<{ id: AgentId; label: string }>>(
    () =>
      cliAgents
        .filter((a) => a.available && isActiveAgentId(a.id))
        .map((a) => ({
          id: a.id,
          label: CLI_DISPLAY_NAMES[a.id] || a.name
        })),
    [cliAgents]
  )

  const resolvedInitialCliId: AgentId =
    (initialDraft?.cliId &&
    selectableClis.some((cli) => cli.id === initialDraft.cliId)
      ? initialDraft.cliId
      : undefined) ||
    cliAgents.find((a) => a.available && a.enabled && isActiveAgentId(a.id))?.id ||
    selectableClis[0]?.id ||
    (isActiveAgentId(defaultCliId) ? defaultCliId : resolveFallbackAgentId(null))

  const [emoji, setEmoji] = useState<string>(initialDraft?.emoji || '🤖')
  const [name, setName] = useState<string>(initialDraft?.name || '')
  const [description, setDescription] = useState<string>(initialDraft?.description || '')
  const [cliId, setCliId] = useState<AgentId>(resolvedInitialCliId)
  const [modelId, setModelId] = useState<string>(initialDraft?.modelId || 'default')
  const [customModelInput, setCustomModelInput] = useState<string>('')
  const [useCustomModelInput, setUseCustomModelInput] = useState<boolean>(false)
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(
    initialDraft?.mode || 'auto'
  )
  const [effort, setEffort] = useState<AgentEffort>(initialDraft?.effort || 'medium')
  const [scopeProjectId, setScopeProjectId] = useState<string | null>(
    initialDraft?.scopeProjectId !== undefined ? initialDraft.scopeProjectId : null
  )
  const [tools, setTools] = useState<AgentToolId[]>(
    initialDraft?.tools || [...DEFAULT_AGENT_TOOLS]
  )
  const [instructions, setInstructions] = useState<string>(
    initialDraft?.instructions || ''
  )
  const [knowledge, setKnowledge] = useState<AgentKnowledgeItem[]>(
    initialDraft?.knowledge || []
  )

  const [routineEnabled, setRoutineEnabled] = useState<boolean>(
    Boolean(initialDraft?.routine)
  )
  const [routineActiveToggle, setRoutineActiveToggle] = useState<boolean>(
    initialDraft?.routine ? initialDraft.routine.enabled : false
  )
  const [frequency, setFrequency] = useState<AgentRoutineFrequency>(
    initialDraft?.routine?.frequency || 'daily'
  )
  const [intervalValue, setIntervalValue] = useState<number>(
    initialDraft?.routine?.intervalValue || 1
  )
  const [intervalUnit, setIntervalUnit] = useState<AgentIntervalUnit>(
    initialDraft?.routine?.intervalUnit || 'minutes'
  )
  const [timeOfDay, setTimeOfDay] = useState<string>(
    initialDraft?.routine?.timeOfDay || '09:00'
  )
  const [weekday, setWeekday] = useState<number>(
    typeof initialDraft?.routine?.weekday === 'number'
      ? initialDraft.routine.weekday
      : 1
  )
  const [missedPolicy, setMissedPolicy] = useState<AgentMissedPolicy>(
    initialDraft?.routine?.missedPolicy || 'run-on-open'
  )
  const [routinePrompt, setRoutinePrompt] = useState<string>(
    initialDraft?.routine?.prompt || ''
  )

  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [knowledgeMenuOpen, setKnowledgeMenuOpen] = useState(false)
  const [isRefreshingModels, setIsRefreshingModels] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [testPromptPopoverOpen, setTestPromptPopoverOpen] = useState(false)
  const [quickTestPrompt, setQuickTestPrompt] = useState('')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [skillPickerOpen, setSkillPickerOpen] = useState(false)
  const [skillSearchQuery, setSkillSearchQuery] = useState('')
  const [permissionsDraft, setPermissionsDraft] = useState<PermissionsDraftState>(() =>
    readPermissionsDraft(initialDraft?.permissions)
  )
  const [pluginIds, setPluginIds] = useState<string[]>(initialDraft?.pluginIds || [])
  const [vaultEnv, setVaultEnv] = useState<AgentVaultEnvMapping[]>(initialDraft?.vaultEnv || [])
  const [vaultSecrets, setVaultSecrets] = useState<VaultSecretMeta[]>([])
  const [vaultEnvError, setVaultEnvError] = useState<string | null>(null)
  const [loadedPlugins, setLoadedPlugins] = useState<PluginRecord[]>([])
  const [loadedMachine, setLoadedMachine] = useState<MachineIdentity | null>(null)
  const [pluginPickerOpen, setPluginPickerOpen] = useState(false)
  const [pluginSearchQuery, setPluginSearchQuery] = useState('')
  const [pendingLinkedSkillIds, setPendingLinkedSkillIds] = useState<string[]>(() =>
    initialDraft?.id
      ? skills.filter((s) => Array.isArray(s.agentIds) && s.agentIds.includes(initialDraft.id!)).map((s) => s.id)
      : []
  )

  const allPlugins = pluginsProp ?? loadedPlugins
  const effectiveMachine = currentMachineProp !== undefined ? currentMachineProp : loadedMachine

  useEffect(() => {
    if (pluginsProp !== undefined) return
    let active = true
    void window.winessAPI?.plugins
      ?.list()
      .then((list) => {
        if (active && Array.isArray(list)) setLoadedPlugins(list)
      })
      .catch(() => {})
    const unsub = window.winessAPI?.plugins?.onChanged?.((list) => {
      if (active && Array.isArray(list)) setLoadedPlugins(list)
    })
    return () => {
      active = false
      unsub?.()
    }
  }, [pluginsProp])

  useEffect(() => {
    if (currentMachineProp !== undefined) return
    let active = true
    void window.winessAPI?.plugins
      ?.getMachine()
      .then((m) => {
        if (active) setLoadedMachine(m)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [currentMachineProp])

  useEffect(() => {
    let active = true
    void window.winessAPI?.vault
      ?.list()
      .then((list) => {
        if (active && Array.isArray(list)) setVaultSecrets(list)
      })
      .catch(() => {})
    const unsub = window.winessAPI?.vault?.onChanged?.((list) => {
      if (active && Array.isArray(list)) setVaultSecrets(list)
    })
    return () => {
      active = false
      unsub?.()
    }
  }, [])

  useEffect(() => {
    if (!initialDraft) return
    setEmoji(initialDraft.emoji || '🤖')
    setName(initialDraft.name || '')
    setDescription(initialDraft.description || '')
    setCliId(initialDraft.cliId || resolvedInitialCliId)
    setModelId(initialDraft.modelId || 'default')
    setExecutionMode(initialDraft.mode || 'auto')
    setEffort(initialDraft.effort || 'medium')
    setScopeProjectId(
      initialDraft.scopeProjectId !== undefined ? initialDraft.scopeProjectId : null
    )
    setTools(initialDraft.tools || [...DEFAULT_AGENT_TOOLS])
    setPluginIds(initialDraft.pluginIds || [])
    setVaultEnv(initialDraft.vaultEnv || [])
    setVaultEnvError(null)
    setPermissionsDraft(readPermissionsDraft(initialDraft.permissions))
    setInstructions(initialDraft.instructions || '')
    setKnowledge(initialDraft.knowledge || [])

    if (initialDraft.routine) {
      setRoutineEnabled(true)
      setRoutineActiveToggle(initialDraft.routine.enabled)
      setFrequency(initialDraft.routine.frequency || 'daily')
      setIntervalValue(initialDraft.routine.intervalValue || 1)
      setIntervalUnit(initialDraft.routine.intervalUnit || 'minutes')
      setTimeOfDay(initialDraft.routine.timeOfDay || '09:00')
      setWeekday(
        typeof initialDraft.routine.weekday === 'number'
          ? initialDraft.routine.weekday
          : 1
      )
      setMissedPolicy(initialDraft.routine.missedPolicy || 'run-on-open')
      setRoutinePrompt(initialDraft.routine.prompt || '')
    } else {
      setRoutineEnabled(false)
      setRoutineActiveToggle(false)
    }
  }, [initialDraft?.id])

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent): void => {
      if (
        addKnowledgeMenuRef.current &&
        !addKnowledgeMenuRef.current.contains(e.target as Node)
      ) {
        setKnowledgeMenuOpen(false)
      }
      if (
        skillPickerRef.current &&
        !skillPickerRef.current.contains(e.target as Node)
      ) {
        setSkillPickerOpen(false)
      }
      if (
        pluginPickerRef.current &&
        !pluginPickerRef.current.contains(e.target as Node)
      ) {
        setPluginPickerOpen(false)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [])

  useEffect(() => {
    if (skillPickerOpen) {
      setSkillSearchQuery('')
      window.setTimeout(() => skillSearchInputRef.current?.focus(), 0)
    }
  }, [skillPickerOpen])

  useEffect(() => {
    if (pluginPickerOpen) {
      setPluginSearchQuery('')
      window.setTimeout(() => pluginSearchInputRef.current?.focus(), 0)
    }
  }, [pluginPickerOpen])

  const linkedPlugins = useMemo(
    () => allPlugins.filter((p) => pluginIds.includes(p.id)),
    [allPlugins, pluginIds]
  )

  const filteredPluginsForPicker = useMemo(() => {
    const q = pluginSearchQuery.trim().toLowerCase()
    return allPlugins.filter((p) => {
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        (p.command && p.command.toLowerCase().includes(q)) ||
        (p.url && p.url.toLowerCase().includes(q))
      )
    })
  }, [allPlugins, pluginSearchQuery])

  const resolvePluginLiveStatus = (
    plugin: PluginRecord
  ): {
    status: 'connected' | 'expired' | 'error' | 'unavailable'
    label: string
    dotClass: string
    textClass: string
    isExpired: boolean
  } => {
    const isOtherMachine =
      plugin.machineScope !== 'all' &&
      Boolean(effectiveMachine?.id) &&
      plugin.machineScope !== effectiveMachine?.id

    if (isOtherMachine || plugin.status === 'unavailable') {
      return {
        status: 'unavailable',
        label: 'Indisponível nesta máquina',
        dotClass: 'bg-[var(--faint)]',
        textClass: 'text-[var(--faint)]',
        isExpired: false
      }
    }
    if (plugin.status === 'expired') {
      return {
        status: 'expired',
        label: 'Expirado · reconecte para usar',
        dotClass: 'bg-[var(--amber)]',
        textClass: 'text-[var(--amber-text)]',
        isExpired: true
      }
    }
    if (plugin.status === 'error') {
      return {
        status: 'error',
        label: 'Erro',
        dotClass: 'bg-[var(--red)]',
        textClass: 'text-[var(--red-text)]',
        isExpired: false
      }
    }
    return {
      status: 'connected',
      label: 'Conectado',
      dotClass: 'bg-[var(--green)]',
      textClass: 'text-[var(--green-text)]',
      isExpired: false
    }
  }

  const handleTogglePluginLink = (plugin: PluginRecord): void => {
    const isAlreadyLinked = pluginIds.includes(plugin.id)
    if (!isAlreadyLinked && plugin.status === 'expired') {
      return
    }
    setPluginIds((prev) =>
      prev.includes(plugin.id) ? prev.filter((id) => id !== plugin.id) : [...prev, plugin.id]
    )
  }

  const handleUnlinkPlugin = (pluginId: string): void => {
    setPluginIds((prev) => prev.filter((id) => id !== pluginId))
  }

  const linkedSkillIds = useMemo(() => {
    if (mode === 'edit' && initialDraft?.id) {
      return skills
        .filter((s) => Array.isArray(s.agentIds) && s.agentIds.includes(initialDraft.id!))
        .map((s) => s.id)
    }
    return pendingLinkedSkillIds
  }, [mode, initialDraft?.id, skills, pendingLinkedSkillIds])

  const linkedSkills = useMemo(
    () => skills.filter((s) => linkedSkillIds.includes(s.id)),
    [skills, linkedSkillIds]
  )

  const filteredAvailableSkills = useMemo(() => {
    const q = skillSearchQuery.trim().toLowerCase()
    return skills.filter((s) => {
      if (linkedSkillIds.includes(s.id)) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        (s.whenToUse && s.whenToUse.toLowerCase().includes(q))
      )
    })
  }, [skills, linkedSkillIds, skillSearchQuery])

  const handleLinkSkill = (skillId: string): void => {
    const nextIds = Array.from(new Set([...linkedSkillIds, skillId]))
    if (mode === 'edit' && initialDraft?.id) {
      void onSyncAgentSkills?.(initialDraft.id, nextIds)
    } else {
      setPendingLinkedSkillIds(nextIds)
    }
    setSkillPickerOpen(false)
    setSkillSearchQuery('')
  }

  const handleUnlinkSkill = (skillId: string): void => {
    const nextIds = linkedSkillIds.filter((id) => id !== skillId)
    if (mode === 'edit' && initialDraft?.id) {
      void onSyncAgentSkills?.(initialDraft.id, nextIds)
    } else {
      setPendingLinkedSkillIds(nextIds)
    }
  }

  const dynamicModels = getDynamicModelsForProvider(modelsCache, cliId)
  const discoveredCount = Math.max(0, dynamicModels.length - 1)
  const isCurrentModelInList = dynamicModels.some((m) => m.id === modelId)
  const isModelValid = isModelAvailableInCache(modelsCache, cliId, modelId)

  useEffect(() => {
    if (selectableClis.length > 0 && !selectableClis.some((cli) => cli.id === cliId)) {
      setCliId(selectableClis[0].id)
      setModelId('default')
      setUseCustomModelInput(false)
      setCustomModelInput('')
    }
  }, [cliId, selectableClis])

  const handleCliChange = (nextCliId: AgentId): void => {
    setCliId(nextCliId)
    setModelId('default')
    setUseCustomModelInput(false)
    setCustomModelInput('')
  }

  const handleRefreshCliModels = async (): Promise<void> => {
    if (isRefreshingModels) return
    setIsRefreshingModels(true)
    try {
      await onRefreshModels(cliId)
    } finally {
      setIsRefreshingModels(false)
    }
  }

  const handleToggleTool = (toolId: AgentToolId): void => {
    setTools((prev) =>
      prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]
    )
  }

  const handlePickKnowledge = async (pickMode: 'files' | 'directory'): Promise<void> => {
    setKnowledgeMenuOpen(false)
    try {
      const picked = await window.winessAPI.agentsPickKnowledge({ mode: pickMode })
      if (!picked || picked.length === 0) return
      setKnowledge((prev) => {
        const existingPaths = new Set(prev.map((k) => k.path))
        const filtered = picked.filter((item) => !existingPaths.has(item.path))
        return [...prev, ...filtered]
      })
    } catch (err) {
      console.error('[Winess Agents] Failed to pick knowledge:', err)
    }
  }

  const handleRemoveKnowledge = (id: string): void => {
    setKnowledge((prev) => prev.filter((item) => item.id !== id))
  }

  const buildProfilePayload = (): Partial<AgentProfile> & { id?: string } => {
    const finalModelId =
      useCustomModelInput && customModelInput.trim()
        ? customModelInput.trim()
        : modelId || 'default'

    const resolvedOpt = resolveModelOption(
      modelsCache,
      cliId,
      finalModelId,
      initialDraft?.modelLabel
    )

    const routine: AgentRoutine | null = routineEnabled
      ? {
          enabled: routineActiveToggle,
          frequency,
          intervalValue:
            frequency === 'interval' ? Math.max(1, Number(intervalValue) || 1) : undefined,
          intervalUnit: frequency === 'interval' ? intervalUnit : undefined,
          timeOfDay: frequency !== 'interval' ? timeOfDay || '09:00' : undefined,
          weekday: frequency === 'weekly' ? weekday : undefined,
          missedPolicy,
          prompt: routinePrompt.trim(),
          lastRunAt: initialDraft?.routine?.lastRunAt,
          nextRunAt: initialDraft?.routine?.nextRunAt
        }
      : null

    return {
      id: initialDraft?.id,
      name: name.trim() || 'Novo agente',
      emoji: emoji || '🤖',
      description: description.trim() || undefined,
      cliId,
      modelId: finalModelId,
      modelLabel: resolvedOpt.label,
      mode: executionMode,
      effort,
      scopeProjectId,
      tools,
      pluginIds,
      vaultEnv,
      permissions: buildPermissionsPayload(permissionsDraft, initialDraft?.permissions),
      instructions,
      knowledge,
      routine
    }
  }

  const validateVaultEnvBeforeSave = (): boolean => {
    if (vaultEnv.length === 0) {
      setVaultEnvError(null)
      return true
    }
    const seen = new Set<string>()
    for (const entry of vaultEnv) {
      try {
        const cleanName = validateAgentEnvVarName(entry.name)
        if (seen.has(cleanName)) {
          setVaultEnvError(`Variável duplicada: "${cleanName}".`)
          return false
        }
        seen.add(cleanName)
        if (!entry.secret) {
          setVaultEnvError(`Selecione um segredo do Cofre para "${cleanName}".`)
          return false
        }
      } catch (err) {
        setVaultEnvError(err instanceof Error ? err.message : 'Variável de ambiente inválida.')
        return false
      }
    }
    setVaultEnvError(null)
    return true
  }

  const handleSave = async (): Promise<void> => {
    if (isSaving) return
    if (!validateVaultEnvBeforeSave()) return
    setIsSaving(true)
    try {
      const saved = await onSave(buildProfilePayload())
      if (mode === 'create' && pendingLinkedSkillIds.length > 0 && onSyncAgentSkills) {
        await onSyncAgentSkills(saved.id, pendingLinkedSkillIds)
      }
    } finally {
      setIsSaving(false)
    }
  }

  const handleTestNowClick = async (): Promise<void> => {
    if (!onSaveAndTest) return
    if (!validateVaultEnvBeforeSave()) return
    const payload = buildProfilePayload()
    const effectivePrompt = payload.routine?.prompt?.trim() || ''
    if (!effectivePrompt) {
      setTestPromptPopoverOpen(true)
      return
    }
    setIsSaving(true)
    try {
      await onSaveAndTest(
        payload,
        effectivePrompt,
        mode === 'create' ? pendingLinkedSkillIds : undefined
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleConfirmQuickTest = async (): Promise<void> => {
    if (!onSaveAndTest || !quickTestPrompt.trim()) return
    setTestPromptPopoverOpen(false)
    setIsSaving(true)
    try {
      await onSaveAndTest(
        buildProfilePayload(),
        quickTestPrompt.trim(),
        mode === 'create' ? pendingLinkedSkillIds : undefined
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--bg)]">
      {/* Scrollable Notion-style Form (.escroll) */}
      <div className="flex-1 min-h-0 overflow-y-auto pt-[14px] pb-[20px]">
        <div className="max-w-[720px] w-full mx-auto px-[8px] flex flex-col">
          {/* Emoji Slot (64x64) */}
          <button
            ref={emojiSlotRef}
            type="button"
            onClick={() => setEmojiPickerOpen((prev) => !prev)}
            title="Alterar emoji do agente"
            aria-label="Alterar emoji do agente"
            className={`w-[64px] h-[64px] rounded-[14px] border grid place-items-center text-[36px] mb-[8px] shrink-0 transition-colors cursor-pointer emo ${
              emojiPickerOpen
                ? 'bg-[var(--sel)] border-[var(--line)] shadow-[0_0_0_1px_var(--line)]'
                : 'bg-[var(--raise)] border-[var(--line)] hover:bg-[var(--sel)]'
            }`}
          >
            {emoji || '🤖'}
          </button>

          {/* Inline Title */}
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do agente"
            aria-label="Nome do agente"
            className="text-[24px] font-semibold tracking-[-0.03em] leading-[1.2] pb-[4px] border-0 bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none w-full"
          />

          {/* Optional Short Description */}
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descrição curta opcional (aparece no cartão)…"
            aria-label="Descrição curta do agente"
            className="text-[12.5px] text-[var(--muted)] pb-[10px] border-0 bg-transparent placeholder:text-[var(--faint)] focus:outline-none w-full"
          />

          {/* Properties Grid (.props) */}
          <div className="grid grid-cols-[148px_1fr] gap-y-[4px] gap-x-[12px] items-center text-[12.5px] mb-[8px]">
            {/* 1. CLI */}
            <span className="text-[var(--faint)]">CLI</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {selectableClis.length > 0 ? (
                <InlineSelect
                  ariaLabel="CLI do agente"
                  value={cliId}
                  onChange={(val) => handleCliChange(val as AgentId)}
                  options={selectableClis.map((cli) => ({
                    value: cli.id,
                    label: cli.label
                  }))}
                />
              ) : (
                <span className="text-[12px] text-[var(--faint)]">Nenhum CLI detectado</span>
              )}
            </div>

            {/* 2. Modelo (LLM) */}
            <span className="text-[var(--faint)]">Modelo (LLM)</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {!useCustomModelInput ? (
                <InlineSelect
                  ariaLabel="Modelo (LLM)"
                  value={isCurrentModelInList ? modelId : modelId && modelId !== 'default' ? modelId : '__custom__'}
                  onChange={(val) => {
                    if (val === '__custom__') {
                      setUseCustomModelInput(true)
                      setCustomModelInput(modelId !== 'default' ? modelId : '')
                    } else {
                      setModelId(val)
                    }
                  }}
                  className="max-w-[320px]"
                  options={[
                    ...dynamicModels.map((m): InlineSelectOption => ({
                      value: m.id,
                      label: m.label
                    })),
                    ...(!isCurrentModelInList && modelId && modelId !== 'default'
                      ? [
                          {
                            value: modelId,
                            label: `${modelId}${!isModelValid ? ' (indisponível)' : ''}`
                          }
                        ]
                      : []),
                    {
                      value: '__custom__',
                      label: 'Informar ID do modelo…'
                    }
                  ]}
                />
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customModelInput}
                    onChange={(e) => {
                      setCustomModelInput(e.target.value)
                      setModelId(e.target.value.trim() || 'default')
                    }}
                    placeholder="ID do modelo no CLI…"
                    aria-label="ID manual do modelo"
                    className="h-[26px] w-[200px] px-[8px] rounded-[6px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setUseCustomModelInput(false)
                      if (!customModelInput.trim()) {
                        setModelId('default')
                      }
                    }}
                    className="text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] px-1.5 cursor-pointer"
                  >
                    Lista
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleRefreshCliModels()}
                disabled={isRefreshingModels}
                title="Atualizar lista de modelos do CLI"
                aria-label="Atualizar modelos"
                className="inline-flex items-center gap-[5px] h-[26px] px-[8px] rounded-[6px] bg-[var(--hover)] hover:bg-[var(--sel)] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-[11px] h-[11px] ${
                    isRefreshingModels ? 'animate-spin text-[var(--accent-text)]' : ''
                  }`}
                />
                <span>Atualizar</span>
              </button>

              {discoveredCount === 0 && !useCustomModelInput && (
                <span className="text-[11px] text-[var(--faint)]">
                  (sem listagem dinâmica neste CLI)
                </span>
              )}
            </div>

            {/* 3. Modo */}
            <span className="text-[var(--faint)]">Modo</span>
            <div className="flex items-center gap-[6px] min-h-[30px]">
              <div className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]">
                {(['auto', 'manual'] as AgentExecutionMode[]).map((m) => {
                  const isOn = executionMode === m
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setExecutionMode(m)}
                      className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                        isOn
                          ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {m === 'auto' ? 'Auto' : 'Manual'}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 4. Esforço */}
            <span className="text-[var(--faint)]">Esforço</span>
            <div className="flex items-center gap-[6px] min-h-[30px]">
              <div className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]">
                {(
                  [
                    { id: 'low', label: 'Baixo' },
                    { id: 'medium', label: 'Médio' },
                    { id: 'high', label: 'Alto' }
                  ] as Array<{ id: AgentEffort; label: string }>
                ).map((opt) => {
                  const isOn = effort === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEffort(opt.id)}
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

            {/* 5. Escopo */}
            <span className="text-[var(--faint)]">Escopo</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              <InlineSelect
                ariaLabel="Escopo do agente"
                value={scopeProjectId || ''}
                onChange={(val) => setScopeProjectId(val ? val : null)}
                options={[
                  { value: '', label: 'Nenhum · pasta home' },
                  ...projects.map((p) => ({
                    value: p.id,
                    label: `📁 ${p.name}`
                  }))
                ]}
              />
            </div>

            {/* 6. Ferramentas */}
            <span className="text-[var(--faint)]">Ferramentas</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {AGENT_TOOL_OPTIONS.map((tool) => {
                const isOn = tools.includes(tool.id)
                return (
                  <button
                    key={tool.id}
                    type="button"
                    aria-pressed={isOn}
                    onClick={() => handleToggleTool(tool.id)}
                    className={`inline-flex items-center gap-[5px] h-[26px] px-[9px] rounded-full text-[12px] whitespace-nowrap border transition-colors cursor-pointer ${
                      isOn
                        ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] border-[var(--accent-line)]'
                        : 'text-[var(--muted)] bg-[var(--hover)] border-[var(--line)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tool.label}
                  </button>
                )
              })}
            </div>

            {/* 6b. Permissões */}
            <span className="text-[var(--faint)] self-start pt-[5px]">Permissões</span>
            <div className="flex flex-col gap-[8px] min-w-0">
              <div>
                <InlineSelect
                  variant="field"
                  ariaLabel="Permissões do agente"
                  value={permissionsDraft.choice}
                  onChange={(value) =>
                    setPermissionsDraft((prev) => ({
                      ...prev,
                      choice: value as PermissionsChoice
                    }))
                  }
                  options={[
                    {
                      value: '',
                      label: 'Usar padrão global',
                      description: globalPermissions
                        ? `Atual: ${formatGlobalLevelSummary(globalPermissions)}`
                        : undefined
                    },
                    { value: 'always-ask', label: 'Sempre perguntar' },
                    { value: 'balanced', label: 'Equilibrado' },
                    { value: 'automatic', label: 'Automático' },
                    { value: 'custom', label: 'Personalizar por ação…' }
                  ]}
                />
              </div>
              {permissionsDraft.choice === 'custom' && (
                <div className="flex flex-col gap-[6px] rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-[10px]">
                  {PERMISSION_ACTION_ROWS.map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3">
                      <span className="text-[12px] text-[var(--text)] min-w-0 truncate">
                        {row.label}
                      </span>
                      <InlineSelect
                        variant="field"
                        align="right"
                        className="w-[140px]"
                        ariaLabel={`Permissão: ${row.label}`}
                        value={permissionsDraft.actions[row.id] ?? ''}
                        onChange={(value) =>
                          setPermissionsDraft((prev) => ({
                            ...prev,
                            actions: { ...prev.actions, [row.id]: value as ActionOverrideChoice }
                          }))
                        }
                        options={[
                          { value: '', label: 'Herdar do global' },
                          { value: 'allow', label: PERMISSION_ACTION_LABELS.allow },
                          { value: 'ask', label: PERMISSION_ACTION_LABELS.ask },
                          { value: 'deny', label: PERMISSION_ACTION_LABELS.deny }
                        ]}
                      />
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[12px] text-[var(--text)] min-w-0 truncate">
                      Restringir à pasta do projeto
                    </span>
                    <InlineSelect
                      variant="field"
                      align="right"
                      className="w-[140px]"
                      ariaLabel="Restringir à pasta do projeto"
                      value={permissionsDraft.restrict}
                      onChange={(value) =>
                        setPermissionsDraft((prev) => ({
                          ...prev,
                          restrict: value as RestrictOverrideChoice
                        }))
                      }
                      options={[
                        { value: '', label: 'Herdar do global' },
                        { value: 'on', label: 'Ligado' },
                        { value: 'off', label: 'Desligado' }
                      ]}
                    />
                  </div>
                </div>
              )}
              <p className="text-[11.5px] text-[var(--faint)] leading-snug">
                O Modo e as Ferramentas do agente limitam as permissões (ex.: Modo &quot;Manual&quot;
                deixa somente leitura e ferramentas desmarcadas bloqueiam a ação). Agentes em Modo
                &quot;Automático&quot; sem personalização executam sem perguntar.
              </p>
            </div>

            {/* 7. Skills */}
            <span className="text-[var(--faint)] self-start pt-[5px]">Skills</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {linkedSkills.map((skill) => (
                <span
                  key={skill.id}
                  className="inline-flex items-center gap-[5px] h-[26px] pl-[8px] pr-[5px] rounded-full bg-[var(--hover)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                >
                  <i className="emo text-[12px]">{skill.emoji || '✨'}</i>
                  <span className="max-w-[160px] truncate">{skill.name}</span>
                  <button
                    type="button"
                    aria-label={`Desvincular skill ${skill.name}`}
                    onClick={() => handleUnlinkSkill(skill.id)}
                    className="w-[16px] h-[16px] rounded-full grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                  >
                    <X className="w-[10px] h-[10px]" />
                  </button>
                </span>
              ))}

              <div ref={skillPickerRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() => setSkillPickerOpen((prev) => !prev)}
                  title="Vincular skill"
                  aria-label="Vincular skill ao agente"
                  className="inline-flex items-center justify-center gap-[4px] h-[26px] px-[9px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] border border-dashed border-[var(--fieldline)] text-[12px] text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                >
                  <Plus className="w-[12px] h-[12px]" />
                  <span>{linkedSkills.length === 0 ? 'Vincular skill' : 'Adicionar'}</span>
                </button>

                {skillPickerOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-[260px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-xl overflow-hidden flex flex-col">
                    <div className="flex items-center gap-[6px] px-[9px] py-[7px] border-b border-[var(--line)]">
                      <Search className="w-[12px] h-[12px] text-[var(--faint)] shrink-0" />
                      <input
                        ref={skillSearchInputRef}
                        type="text"
                        value={skillSearchQuery}
                        onChange={(e) => setSkillSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setSkillPickerOpen(false)
                          }
                        }}
                        placeholder="Buscar skill…"
                        aria-label="Buscar skill para vincular"
                        className="w-full bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                      />
                    </div>
                    <div className="p-1 flex flex-col max-h-[210px] overflow-y-auto">
                      {filteredAvailableSkills.length === 0 ? (
                        <div className="px-2.5 py-2 text-[12px] text-[var(--faint)] text-center">
                          {skills.length === 0
                            ? 'Nenhuma skill criada ainda'
                            : linkedSkills.length >= skills.length
                              ? 'Todas as skills já vinculadas'
                              : 'Nenhuma skill encontrada'}
                        </div>
                      ) : (
                        filteredAvailableSkills.map((skill) => (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => handleLinkSkill(skill.id)}
                            className="flex items-center gap-[8px] px-[9px] py-[6px] rounded-[6px] text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                          >
                            <i className="emo text-[14px] shrink-0">{skill.emoji || '✨'}</i>
                            <div className="flex-1 min-w-0">
                              <div className="truncate">{skill.name}</div>
                              {skill.whenToUse && (
                                <div className="text-[11px] text-[var(--faint)] truncate">
                                  {skill.whenToUse}
                                </div>
                              )}
                            </div>
                            {!skill.enabled && (
                              <span className="text-[10px] text-[var(--faint)] shrink-0">
                                off
                              </span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 8. Plugins */}
            <span className="text-[var(--faint)] self-start pt-[5px]">Plugins</span>
            <div className="flex items-center gap-[6px] min-h-[30px] flex-wrap min-w-0">
              {linkedPlugins.map((plugin) => {
                const live = resolvePluginLiveStatus(plugin)
                return (
                  <span
                    key={plugin.id}
                    title={`${plugin.name} · ${live.label}`}
                    className={`inline-flex items-center gap-[5px] h-[26px] pl-[8px] pr-[5px] rounded-full border text-[12px] ${
                      live.isExpired
                        ? 'bg-[var(--amber-soft)] border-[var(--amber-line)] text-[var(--amber-text)]'
                        : 'bg-[var(--hover)] border-[var(--line)] text-[var(--text)]'
                    }`}
                  >
                    <i className="emo text-[12px]">{plugin.icon || '🔌'}</i>
                    <span className="max-w-[160px] truncate">{plugin.name}</span>
                    <span
                      className={`w-[5.5px] h-[5.5px] rounded-full shrink-0 ${live.dotClass}`}
                    />
                    <button
                      type="button"
                      aria-label={`Desvincular plugin ${plugin.name}`}
                      onClick={() => handleUnlinkPlugin(plugin.id)}
                      className="w-[16px] h-[16px] rounded-full grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                    >
                      <X className="w-[10px] h-[10px]" />
                    </button>
                  </span>
                )
              })}

              <div ref={pluginPickerRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() => setPluginPickerOpen((prev) => !prev)}
                  title="Vincular plugin MCP"
                  aria-label="Vincular plugin ao agente"
                  className="inline-flex items-center justify-center gap-[4px] h-[26px] px-[9px] rounded-full bg-[var(--hover)] hover:bg-[var(--sel)] border border-dashed border-[var(--fieldline)] text-[12px] text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                >
                  <Plus className="w-[12px] h-[12px]" />
                  <span>{linkedPlugins.length === 0 ? 'Vincular plugin' : 'Adicionar'}</span>
                </button>

                {pluginPickerOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-[300px] bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-xl overflow-hidden flex flex-col">
                    <div className="flex items-center gap-[6px] px-[9px] py-[7px] border-b border-[var(--line)]">
                      <Search className="w-[12px] h-[12px] text-[var(--faint)] shrink-0" />
                      <input
                        ref={pluginSearchInputRef}
                        type="text"
                        value={pluginSearchQuery}
                        onChange={(e) => setPluginSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setPluginPickerOpen(false)
                          }
                        }}
                        placeholder="Buscar plugin…"
                        aria-label="Buscar plugin para vincular"
                        className="w-full bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] focus:outline-none"
                      />
                    </div>
                    <div className="p-1 flex flex-col max-h-[240px] overflow-y-auto">
                      {filteredPluginsForPicker.length === 0 ? (
                        <div className="px-2.5 py-2 text-[12px] text-[var(--faint)] text-center">
                          {allPlugins.length === 0
                            ? 'Nenhum plugin conectado ainda'
                            : 'Nenhum plugin encontrado'}
                        </div>
                      ) : (
                        filteredPluginsForPicker.map((plugin) => {
                          const live = resolvePluginLiveStatus(plugin)
                          const isChecked = pluginIds.includes(plugin.id)
                          const isDisabled = live.isExpired && !isChecked
                          return (
                            <button
                              key={plugin.id}
                              type="button"
                              disabled={isDisabled}
                              aria-disabled={isDisabled}
                              onClick={() => handleTogglePluginLink(plugin)}
                              className={`flex items-center gap-[8px] px-[9px] py-[6px] rounded-[6px] text-left text-[12.5px] transition-colors ${
                                isDisabled
                                  ? 'opacity-55 cursor-not-allowed text-[var(--muted)]'
                                  : 'text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer'
                              }`}
                            >
                              <span
                                className={`w-[15px] h-[15px] rounded-[4px] border grid place-items-center shrink-0 ${
                                  isChecked
                                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                    : isDisabled
                                      ? 'bg-[var(--field)] border-[var(--line)] opacity-50'
                                      : 'bg-[var(--field)] border-[var(--fieldline)]'
                                }`}
                              >
                                {isChecked && <Check className="w-[10px] h-[10px] stroke-[2.5]" />}
                              </span>
                              <i className="emo text-[14px] shrink-0">{plugin.icon || '🔌'}</i>
                              <div className="flex-1 min-w-0">
                                <div className="truncate">{plugin.name}</div>
                                <div className={`flex items-center gap-[5px] text-[11px] truncate ${live.textClass}`}>
                                  <span
                                    className={`w-[5.5px] h-[5.5px] rounded-full shrink-0 ${live.dotClass}`}
                                  />
                                  <span className="truncate">{live.label}</span>
                                </div>
                              </div>
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section: Cofre / Variáveis de ambiente */}
          <div className="border-t border-[var(--line)] pt-[10px] pb-[6px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[8px]">
              <Lock className="w-[12px] h-[12px]" />
              <span>Cofre / Variáveis de ambiente</span>
              <span className="ml-auto font-normal">injetadas só no processo, nunca no prompt</span>
            </div>

            {vaultEnv.length > 0 && (
              <div className="flex flex-col gap-[6px] mb-[8px]">
                {vaultEnv.map((entry, idx) => (
                  <div key={idx} className="flex items-center gap-[6px]">
                    <input
                      type="text"
                      value={entry.name}
                      onChange={(e) => {
                        const nextName = e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '')
                        setVaultEnv((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: nextName } : item))
                        )
                        setVaultEnvError(null)
                      }}
                      placeholder="GITHUB_TOKEN"
                      aria-label="Nome da variável de ambiente"
                      className="w-[180px] h-[30px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none focus:border-[var(--accent)]"
                    />
                    <span className="text-[12px] text-[var(--faint)]">→</span>
                    <select
                      value={entry.secret}
                      onChange={(e) => {
                        const nextSecret = e.target.value
                        setVaultEnv((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, secret: nextSecret } : item))
                        )
                        setVaultEnvError(null)
                      }}
                      aria-label="Segredo do Cofre"
                      className="flex-1 min-w-0 h-[30px] px-[8px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value="">Selecionar segredo…</option>
                      {vaultSecrets.map((sec) => (
                        <option key={sec.id} value={`{{cofre:${sec.slug}}}`}>
                          {sec.name} ({`{{cofre:${sec.slug}}}`})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setVaultEnv((prev) => prev.filter((_, i) => i !== idx))
                        setVaultEnvError(null)
                      }}
                      aria-label="Remover variável"
                      className="w-[28px] h-[28px] rounded-[6px] grid place-items-center text-[var(--muted)] hover:text-[var(--red-text)] hover:bg-[var(--red-soft)] transition-colors shrink-0"
                    >
                      <Trash2 className="w-[13px] h-[13px]" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {vaultEnvError && (
              <div className="mb-[8px] px-[9px] py-[6px] rounded-[7px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[11.5px] text-[var(--red-text)]">
                {vaultEnvError}
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                setVaultEnv((prev) => [
                  ...prev,
                  {
                    name: '',
                    secret: vaultSecrets[0] ? `{{cofre:${vaultSecrets[0].slug}}}` : ''
                  }
                ])
              }
              className="inline-flex items-center gap-[5px] h-[28px] px-[10px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] text-[var(--text)] hover:bg-[var(--hover)] transition-colors"
            >
              <Plus className="w-[12.5px] h-[12.5px]" />
              <span>Adicionar variável do Cofre</span>
            </button>
          </div>

          {/* Section: Instruções */}
          <div className="border-t border-[var(--line)] pt-[10px] pb-[6px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[6px]">
              <span>Instruções</span>
              <span className="ml-auto font-normal">vai no início de todo prompt</span>
            </div>
            <textarea
              rows={5}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Escreva em Markdown as instruções fixas do agente…"
              aria-label="Instruções do agente"
              className="w-full bg-[var(--field)] border border-[var(--fieldline)] rounded-[10px] px-[13px] py-[10px] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] leading-[1.55] focus:border-[var(--accent)] focus:outline-none resize-y"
            />
          </div>

          {/* Section: Conhecimento */}
          <div className="border-t border-[var(--line)] pt-[10px] pb-[6px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[6px]">
              <span>Conhecimento</span>
              <span className="ml-auto font-normal">arquivos e pastas de referência</span>
            </div>
            <div className="flex flex-col gap-[4px]">
              {knowledge.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-[8px] h-[26px] px-[8px] rounded-[7px] hover:bg-[var(--hover)] text-[var(--text)] text-[12.5px]"
                >
                  {item.kind === 'directory' ? (
                    <Folder className="w-[14px] h-[14px] text-[var(--faint)] shrink-0" />
                  ) : (
                    <FileText className="w-[14px] h-[14px] text-[var(--faint)] shrink-0" />
                  )}
                  <span
                    title={item.path}
                    className="font-mono text-[11.5px] text-[var(--muted)] truncate min-w-0"
                  >
                    {item.path}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remover ${item.path}`}
                    onClick={() => handleRemoveKnowledge(item.id)}
                    className="ml-auto text-[var(--faint)] hover:text-[var(--text)] w-[22px] h-[22px] grid place-items-center rounded-[5px] cursor-pointer"
                  >
                    <X className="w-[12px] h-[12px]" />
                  </button>
                </div>
              ))}

              <div ref={addKnowledgeMenuRef} className="relative inline-block self-start">
                <button
                  type="button"
                  onClick={() => setKnowledgeMenuOpen((prev) => !prev)}
                  className="flex items-center gap-[7px] h-[26px] px-[8px] text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--hover)] text-[12.5px] rounded-[7px] transition-colors cursor-pointer"
                >
                  <Plus className="w-[13px] h-[13px]" />
                  <span>Adicionar</span>
                </button>

                {knowledgeMenuOpen && (
                  <div className="absolute left-0 top-full mt-1 z-40 w-[200px] p-1 bg-[var(--menu)] border border-[var(--menuline)] rounded-[9px] shadow-xl flex flex-col">
                    <button
                      type="button"
                      onClick={() => void handlePickKnowledge('files')}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[var(--muted)]" />
                      <span>Adicionar arquivo(s)…</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePickKnowledge('directory')}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--sel)] cursor-pointer"
                    >
                      <Folder className="w-3.5 h-3.5 text-[var(--muted)]" />
                      <span>Adicionar pasta…</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section: Rotina */}
          <div className="border-t border-[var(--line)] pt-[10px] pb-[6px]">
            <div className="flex items-center gap-[8px] text-[11.5px] text-[var(--faint)] font-medium mb-[8px]">
              <span>Rotina</span>
              <div className="ml-auto flex items-center gap-[8px] font-normal text-[var(--muted)]">
                <span>{routineEnabled && routineActiveToggle ? 'ativa' : 'inativa'}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={routineEnabled && routineActiveToggle}
                  aria-label="Ativar ou desativar rotina"
                  onClick={() => {
                    if (!routineEnabled) {
                      setRoutineEnabled(true)
                      setRoutineActiveToggle(true)
                    } else {
                      const nextOn = !routineActiveToggle
                      setRoutineActiveToggle(nextOn)
                    }
                  }}
                  className={`w-[26px] h-[15px] rounded-full relative shrink-0 transition-colors cursor-pointer ${
                    routineEnabled && routineActiveToggle
                      ? 'bg-[var(--accent)]'
                      : 'bg-[var(--switch-track-off)]'
                  }`}
                >
                  <span
                    className={`absolute top-[2px] w-[11px] h-[11px] rounded-full bg-white transition-all ${
                      routineEnabled && routineActiveToggle ? 'left-[13px]' : 'left-[2px]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {routineEnabled && (
              <div className="flex flex-col gap-[8px]">
                {/* Frequency Row (.sched) */}
                <div className="flex items-center gap-[8px] flex-wrap">
                  <div className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]">
                    {(
                      [
                        { id: 'interval', label: 'A cada' },
                        { id: 'daily', label: 'Diário' },
                        { id: 'weekly', label: 'Semanal' }
                      ] as Array<{ id: AgentRoutineFrequency; label: string }>
                    ).map((freq) => {
                      const isOn = frequency === freq.id
                      return (
                        <button
                          key={freq.id}
                          type="button"
                          onClick={() => {
                            setFrequency(freq.id)
                            setRoutineActiveToggle(true)
                          }}
                          className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                            isOn
                              ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {freq.label}
                        </button>
                      )
                    })}
                  </div>

                  {frequency === 'interval' && (
                    <>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={intervalValue}
                        aria-label="Intervalo da rotina"
                        onChange={(e) =>
                          setIntervalValue(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="h-[30px] w-[68px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <InlineSelect
                        ariaLabel="Unidade do intervalo"
                        value={intervalUnit}
                        onChange={(val) => setIntervalUnit(val as AgentIntervalUnit)}
                        options={[
                          { value: 'minutes', label: 'minutos' },
                          { value: 'hours', label: 'horas' }
                        ]}
                      />
                    </>
                  )}

                  {frequency === 'weekly' && (
                    <InlineSelect
                      ariaLabel="Dia da semana"
                      value={String(weekday)}
                      onChange={(val) => setWeekday(Number(val))}
                      options={WEEKDAY_OPTIONS.map((d) => ({
                        value: String(d.value),
                        label: d.label
                      }))}
                    />
                  )}

                  {frequency !== 'interval' && (
                    <>
                      <span className="text-[12px] text-[var(--faint)]">às</span>
                      <input
                        type="time"
                        value={timeOfDay}
                        aria-label="Horário da rotina"
                        onChange={(e) => setTimeOfDay(e.target.value || '09:00')}
                        className="h-[30px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </>
                  )}

                  {mode === 'edit' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoutineEnabled(false)
                        setRoutineActiveToggle(false)
                      }}
                      className="ml-auto text-[11.5px] text-[var(--faint)] hover:text-[var(--red-text)] cursor-pointer"
                    >
                      Remover rotina
                    </button>
                  )}
                </div>

                {/* Missed Policy Row: "Se perder o horário" -> [Rodar ao abrir | Pular] */}
                <div className="flex items-center gap-[10px] text-[12px]">
                  <span className="text-[var(--faint)]">Se perder o horário</span>
                  <div className="flex gap-[2px] p-[2px] rounded-[8px] bg-[var(--hover)]">
                    {(
                      [
                        { id: 'run-on-open', label: 'Rodar ao abrir' },
                        { id: 'skip', label: 'Pular' }
                      ] as Array<{ id: AgentMissedPolicy; label: string }>
                    ).map((pol) => {
                      const isOn = missedPolicy === pol.id
                      return (
                        <button
                          key={pol.id}
                          type="button"
                          onClick={() => setMissedPolicy(pol.id)}
                          className={`text-[12px] px-[10px] py-[4px] rounded-[6px] whitespace-nowrap transition-colors cursor-pointer ${
                            isOn
                              ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {pol.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Prompt fixo da rotina */}
                <div>
                  <div className="text-[11.5px] text-[var(--faint)] font-medium mb-[6px]">
                    Prompt fixo da rotina
                  </div>
                  <textarea
                    rows={3}
                    value={routinePrompt}
                    onChange={(e) => setRoutinePrompt(e.target.value)}
                    placeholder="Descreva o que o agente deve executar em cada rotina…"
                    aria-label="Prompt fixo da rotina"
                    className="w-full bg-[var(--field)] border border-[var(--fieldline)] rounded-[10px] px-[12px] py-[9px] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] leading-[1.55] focus:border-[var(--accent)] focus:outline-none resize-y"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer (.efoot) */}
      <div className="flex items-center gap-[8px] px-[28px] py-[12px] border-t border-[var(--line)] bg-[var(--bg)] shrink-0 relative">
        {mode === 'edit' && initialDraft?.id && onDelete && (
          <div className="flex items-center gap-2">
            {!confirmDeleteOpen ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--red-text)] bg-[var(--red-soft)] border border-[var(--red-line)] hover:bg-[var(--red-soft-hover)] transition-colors cursor-pointer"
              >
                <Trash2 className="w-[13px] h-[13px]" />
                <span>Excluir agente</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2">
                <span className="text-[12px] text-[var(--red-text)]">
                  Confirmar exclusão?
                </span>
                <button
                  type="button"
                  onClick={() => initialDraft.id && onDelete(initialDraft.id)}
                  className="h-[28px] px-2.5 rounded-[7px] bg-[var(--red)] text-white text-[12px] font-medium cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="h-[28px] px-2.5 rounded-[7px] bg-[var(--hover)] text-[var(--muted)] text-[12px] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        )}

        <span className="flex-1" />

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <span>Cancelar</span>
          </button>
        )}

        {onSaveAndTest && (
          <div className="relative">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleTestNowClick()}
              className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-[var(--hover)] border border-[var(--line)] hover:bg-[var(--sel)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-[12px] h-[12px] fill-current" />
              <span>Testar agora</span>
            </button>

            {testPromptPopoverOpen && (
              <div className="absolute right-0 bottom-full mb-2 z-50 w-[320px] p-3 bg-[var(--menu)] border border-[var(--menuline)] rounded-[10px] shadow-2xl flex flex-col gap-2">
                <div className="text-[12px] font-medium text-[var(--text)]">
                  Prompt para o teste manual
                </div>
                <input
                  type="text"
                  value={quickTestPrompt}
                  onChange={(e) => setQuickTestPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && quickTestPrompt.trim()) {
                      e.preventDefault()
                      void handleConfirmQuickTest()
                    } else if (e.key === 'Escape') {
                      setTestPromptPopoverOpen(false)
                    }
                  }}
                  placeholder="Digite o que o agente deve executar…"
                  aria-label="Prompt do teste manual"
                  className="h-[30px] px-2.5 rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTestPromptPopoverOpen(false)}
                    className="h-[26px] px-2.5 rounded-[6px] bg-[var(--hover)] text-[11.5px] text-[var(--muted)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!quickTestPrompt.trim()}
                    onClick={() => void handleConfirmQuickTest()}
                    className="h-[26px] px-2.5 rounded-[6px] bg-[var(--accent)] text-white text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                  >
                    Executar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={isSaving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-[6px] h-[30px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
        >
          <span>{mode === 'create' ? 'Salvar agente' : 'Salvar alterações'}</span>
        </button>
      </div>

      {emojiPickerOpen && (
        <EmojiPicker
          anchorRect={emojiSlotRef.current?.getBoundingClientRect() || null}
          onSelect={(picked) => setEmoji(picked)}
          onRemove={() => setEmoji('🤖')}
          onClose={() => setEmojiPickerOpen(false)}
        />
      )}
    </div>
  )
}
