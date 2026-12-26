import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, FolderOpen, GitBranch, Globe, Link2, Loader2, Search, X } from 'lucide-react'
import {
  DetectedSkillPreview,
  Project,
  SkillImportExecutePayload,
  SkillRecord
} from '../../types'
import { InlineSelect, InlineSelectOption } from '../shared/InlineSelect'
import { ToastVariant } from '../Toast'

export type SkillImportTab = 'folder' | 'url' | 'git'

export interface SkillImportModalProps {
  isOpen: boolean
  initialTab?: SkillImportTab
  projects: Project[]
  activeProject?: Project | null
  onClose: () => void
  onImportSkills: (payload: SkillImportExecutePayload) => Promise<SkillRecord[]>
  onToast?: (message: string, variant?: ToastVariant) => void
}

function getSkillPreviewKey(skill: DetectedSkillPreview, index: number): string {
  return skill.subpath !== undefined ? skill.subpath : `__idx_${index}`
}

function buildFilesSummary(skill: DetectedSkillPreview): {
  count: number
  label: string
} {
  const auxPaths = (skill.files || []).map((f) => f.relativePath)
  const hasSkillMd = auxPaths.some((p) => p.toLowerCase() === 'skill.md')
  const allPaths = hasSkillMd ? auxPaths : ['SKILL.md', ...auxPaths]
  const count = allPaths.length
  const shown = allPaths.slice(0, 4).join(', ')
  const suffix = allPaths.length > 4 ? `, +${allPaths.length - 4}` : ''
  return {
    count,
    label: `${count} ${count === 1 ? 'arquivo' : 'arquivos'} · ${shown}${suffix}`
  }
}

export const SkillImportModal: React.FC<SkillImportModalProps> = ({
  isOpen,
  initialTab = 'git',
  projects,
  onClose,
  onImportSkills,
  onToast
}) => {
  const [activeTab, setActiveTab] = useState<SkillImportTab>(initialTab)
  const [repoUrl, setRepoUrl] = useState('')
  const [subpath, setSubpath] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [scopeProjectId, setScopeProjectId] = useState<string | null>(null)

  const [isDetecting, setIsDetecting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [detectError, setDetectError] = useState<string | null>(null)
  const [detectedSkills, setDetectedSkills] = useState<DetectedSkillPreview[]>([])
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])

  const detectSeqRef = useRef(0)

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

  // Reset state when modal opens
  useEffect(() => {
    if (!isOpen) return
    setActiveTab(initialTab)
    setRepoUrl('')
    setSubpath('')
    setUrlInput('')
    setFolderPath('')
    setScopeProjectId(null)
    setIsDetecting(false)
    setIsImporting(false)
    setDetectError(null)
    setDetectedSkills([])
    setSelectedKeys([])
    detectSeqRef.current += 1
  }, [isOpen, initialTab])

  // Escape to close
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isImporting) {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, isImporting, onClose])

  const resetDetection = useCallback(() => {
    detectSeqRef.current += 1
    setIsDetecting(false)
    setDetectError(null)
    setDetectedSkills([])
    setSelectedKeys([])
  }, [])

  const runDetect = useCallback(
    async (
      tab: SkillImportTab,
      params: { repoUrl?: string; subpath?: string; url?: string; folderPath?: string }
    ): Promise<void> => {
      const seq = ++detectSeqRef.current
      setIsDetecting(true)
      setDetectError(null)

      try {
        const res = await window.winessAPI.skillsDetectImport({
          kind: tab,
          repoUrl: params.repoUrl?.trim() || undefined,
          subpath: params.subpath?.trim() || undefined,
          url: params.url?.trim() || undefined,
          folderPath: params.folderPath?.trim() || undefined
        })

        if (seq !== detectSeqRef.current) return

        if (!res.ok || !res.skills || res.skills.length === 0) {
          setDetectedSkills([])
          setSelectedKeys([])
          setDetectError(res.error || 'Nenhuma skill (SKILL.md) encontrada nesta origem.')
        } else {
          setDetectedSkills(res.skills)
          setSelectedKeys(res.skills.map((s, idx) => getSkillPreviewKey(s, idx)))
          setDetectError(null)
        }
      } catch (err) {
        if (seq !== detectSeqRef.current) return
        const msg = err instanceof Error ? err.message : 'Erro ao detectar skill.'
        setDetectedSkills([])
        setSelectedKeys([])
        setDetectError(msg)
      } finally {
        if (seq === detectSeqRef.current) {
          setIsDetecting(false)
        }
      }
    },
    []
  )

  // Debounced auto-detect for Git tab (~600ms)
  useEffect(() => {
    if (!isOpen || activeTab !== 'git') return
    const trimmedRepo = repoUrl.trim()
    if (trimmedRepo.length < 3) {
      setDetectedSkills([])
      setSelectedKeys([])
      setDetectError(null)
      return
    }
    const timer = window.setTimeout(() => {
      void runDetect('git', { repoUrl: trimmedRepo, subpath })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [isOpen, activeTab, repoUrl, subpath, runDetect])

  if (!isOpen) return null

  const handleTabChange = (nextTab: SkillImportTab): void => {
    if (nextTab === activeTab) return
    setActiveTab(nextTab)
    resetDetection()
  }

  const handlePickFolder = async (): Promise<void> => {
    try {
      const picked = await window.winessAPI.skillsPickFolder()
      if (!picked) return
      setFolderPath(picked)
      await runDetect('folder', { folderPath: picked })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao escolher pasta.'
      setDetectError(msg)
    }
  }

  const handleManualDetect = (): void => {
    if (activeTab === 'git') {
      if (!repoUrl.trim()) {
        setDetectError('Informe a URL ou caminho do repositório Git.')
        return
      }
      void runDetect('git', { repoUrl, subpath })
    } else if (activeTab === 'url') {
      if (!urlInput.trim()) {
        setDetectError('Informe a URL do arquivo SKILL.md.')
        return
      }
      void runDetect('url', { url: urlInput })
    } else if (activeTab === 'folder') {
      if (!folderPath.trim()) {
        void handlePickFolder()
        return
      }
      void runDetect('folder', { folderPath })
    }
  }

  const toggleSelectSkill = (key: string): void => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  const isMultiSkill = detectedSkills.length > 1
  const canImport =
    !isDetecting &&
    !isImporting &&
    detectedSkills.length > 0 &&
    (!isMultiSkill || selectedKeys.length > 0)

  const handleImport = async (): Promise<void> => {
    if (!canImport) return
    setIsImporting(true)
    setDetectError(null)
    try {
      const selectedSubpaths = isMultiSkill
        ? detectedSkills
            .filter((s, idx) => selectedKeys.includes(getSkillPreviewKey(s, idx)))
            .map((s) => s.subpath ?? '')
        : undefined

      const payload: SkillImportExecutePayload = {
        kind: activeTab,
        repoUrl: activeTab === 'git' ? repoUrl.trim() : undefined,
        subpath: activeTab === 'git' && subpath.trim() ? subpath.trim() : undefined,
        url: activeTab === 'url' ? urlInput.trim() : undefined,
        folderPath: activeTab === 'folder' ? folderPath.trim() : undefined,
        scopeProjectId,
        selectedSubpaths
      }

      const imported = await onImportSkills(payload)
      const count = imported.length
      onToast?.(
        count === 1
          ? `Skill "${imported[0].name}" importada`
          : `${count} skills importadas com sucesso`,
        'info'
      )
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao importar skill.'
      setDetectError(msg)
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar skill"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isImporting) {
          onClose()
        }
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-[540px] max-h-[88vh] flex flex-col bg-[var(--modal)] border border-[var(--menuline)] rounded-[14px] shadow-winess-modal overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-[20px] py-[14px] border-b border-[var(--line)] shrink-0">
          <div className="flex items-center gap-[8px]">
            <Download className="w-[15px] h-[15px] text-[var(--accent-text)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--text)] tracking-[-0.01em]">
              Importar skill
            </h2>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-[26px] h-[26px] rounded-[7px] grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-[14px] h-[14px]" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-[20px] py-[16px] flex flex-col gap-[14px]">
          {/* Source Tabs: Pasta | URL | Git */}
          <div
            role="tablist"
            aria-label="Origem da skill"
            className="grid grid-cols-3 gap-[3px] p-[3px] rounded-[9px] bg-[var(--hover)] border border-[var(--line)]"
          >
            {(
              [
                { id: 'folder', label: 'Pasta', icon: FolderOpen },
                { id: 'url', label: 'URL', icon: Link2 },
                { id: 'git', label: 'Git', icon: GitBranch }
              ] as Array<{ id: SkillImportTab; label: string; icon: React.ElementType }>
            ).map((tab) => {
              const Icon = tab.icon
              const isOn = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isOn}
                  onClick={() => handleTabChange(tab.id)}
                  className={`flex items-center justify-center gap-[6px] h-[30px] rounded-[6px] text-[12.5px] font-medium transition-colors cursor-pointer ${
                    isOn
                      ? 'bg-[var(--raise)] text-[var(--text)] shadow-[0_0_0_1px_var(--line)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="w-[13px] h-[13px]" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          {/* Tab Fields */}
          {activeTab === 'git' && (
            <div className="flex flex-col gap-[10px]">
              <div className="flex flex-col gap-[5px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">
                  Repositório
                </label>
                <div className="flex items-center gap-[8px]">
                  <input
                    type="text"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleManualDetect()
                      }
                    }}
                    placeholder="github.com/winess/skills.git"
                    aria-label="Repositório Git"
                    className="flex-1 h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isDetecting || !repoUrl.trim()}
                    onClick={handleManualDetect}
                    className="inline-flex items-center gap-[5px] h-[34px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    {isDetecting ? (
                      <Loader2 className="w-[13px] h-[13px] animate-spin" />
                    ) : (
                      <Search className="w-[13px] h-[13px]" />
                    )}
                    <span>Detectar</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-[5px]">
                <label className="text-[12px] font-medium text-[var(--muted)]">
                  Caminho no repo
                </label>
                <input
                  type="text"
                  value={subpath}
                  onChange={(e) => setSubpath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleManualDetect()
                    }
                  }}
                  placeholder="eslint-setup (opcional)"
                  aria-label="Caminho no repositório"
                  className="h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {activeTab === 'url' && (
            <div className="flex flex-col gap-[5px]">
              <label className="text-[12px] font-medium text-[var(--muted)]">
                URL do SKILL.md
              </label>
              <div className="flex items-center gap-[8px]">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleManualDetect()
                    }
                  }}
                  placeholder="https://github.com/.../SKILL.md"
                  aria-label="URL do arquivo SKILL.md"
                  className="flex-1 h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] font-mono text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isDetecting || !urlInput.trim()}
                  onClick={handleManualDetect}
                  className="inline-flex items-center gap-[5px] h-[34px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors disabled:opacity-45 cursor-pointer shrink-0"
                >
                  {isDetecting ? (
                    <Loader2 className="w-[13px] h-[13px] animate-spin" />
                  ) : (
                    <Search className="w-[13px] h-[13px]" />
                  )}
                  <span>Detectar</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'folder' && (
            <div className="flex flex-col gap-[6px]">
              <label className="text-[12px] font-medium text-[var(--muted)]">
                Pasta local com SKILL.md
              </label>
              <div className="flex items-center gap-[8px]">
                <button
                  type="button"
                  disabled={isDetecting}
                  onClick={() => void handlePickFolder()}
                  className="inline-flex items-center gap-[6px] h-[34px] px-[12px] rounded-[8px] text-[12.5px] font-medium bg-[var(--hover)] hover:bg-[var(--sel)] text-[var(--text)] border border-[var(--line)] transition-colors cursor-pointer shrink-0"
                >
                  <FolderOpen className="w-[13.5px] h-[13.5px] text-[var(--muted)]" />
                  <span>Escolher pasta</span>
                </button>
                <div
                  title={folderPath || undefined}
                  className="flex-1 h-[34px] px-[11px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] flex items-center text-[12px] font-mono text-[var(--muted)] truncate min-w-0"
                >
                  {folderPath || 'Nenhuma pasta selecionada'}
                </div>
              </div>
            </div>
          )}

          {/* Scope Selector */}
          <div className="flex flex-col gap-[5px]">
            <label className="text-[12px] font-medium text-[var(--muted)]">Escopo</label>
            <div className="flex items-center gap-[6px]">
              <Globe className="w-[13px] h-[13px] text-[var(--faint)] shrink-0" />
              <InlineSelect
                ariaLabel="Escopo da skill importada"
                value={scopeProjectId || ''}
                options={scopeOptions}
                onChange={(val) => setScopeProjectId(val ? val : null)}
              />
            </div>
          </div>

          {/* Detection Loading */}
          {isDetecting && (
            <div className="flex items-center gap-[8px] px-[12px] py-[11px] rounded-[10px] bg-[var(--raise)] border border-[var(--line)] text-[12.5px] text-[var(--muted)]">
              <Loader2 className="w-[14px] h-[14px] animate-spin text-[var(--accent-text)] shrink-0" />
              <span>Detectando skill e arquivos auxiliares…</span>
            </div>
          )}

          {/* Detection Error */}
          {detectError && !isDetecting && (
            <div className="px-[12px] py-[10px] rounded-[10px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12.5px] text-[var(--red-text)] leading-[1.45]">
              {detectError}
            </div>
          )}

          {/* Detected Skill Preview(s) */}
          {!isDetecting && detectedSkills.length > 0 && (
            <div className="flex flex-col gap-[8px]">
              <div className="flex items-center justify-between text-[11.5px] text-[var(--faint)] font-medium">
                <span>
                  {detectedSkills.length === 1
                    ? 'Skill detectada'
                    : `${detectedSkills.length} skills detectadas (${selectedKeys.length} selecionadas)`}
                </span>
                {isMultiSkill && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedKeys.length === detectedSkills.length) {
                        setSelectedKeys([])
                      } else {
                        setSelectedKeys(
                          detectedSkills.map((s, idx) => getSkillPreviewKey(s, idx))
                        )
                      }
                    }}
                    className="text-[11.5px] text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    {selectedKeys.length === detectedSkills.length
                      ? 'Desmarcar todas'
                      : 'Selecionar todas'}
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-[8px] max-h-[240px] overflow-y-auto pr-[2px]">
                {detectedSkills.map((skill, idx) => {
                  const key = getSkillPreviewKey(skill, idx)
                  const isChecked = selectedKeys.includes(key)
                  const filesSummary = buildFilesSummary(skill)

                  return (
                    <div
                      key={key}
                      onClick={() => {
                        if (isMultiSkill) toggleSelectSkill(key)
                      }}
                      className={`flex items-start gap-[12px] p-[12px] rounded-[10px] bg-[var(--raise)] border transition-colors ${
                        isMultiSkill ? 'cursor-pointer' : ''
                      } ${
                        isMultiSkill && isChecked
                          ? 'border-[var(--accent-line)] bg-[var(--accent-tint)]'
                          : 'border-[var(--line)]'
                      }`}
                    >
                      {isMultiSkill && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-label={`Selecionar ${skill.name}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleSelectSkill(key)
                          }}
                          className={`mt-[2px] w-[16px] h-[16px] rounded-[4px] border grid place-items-center shrink-0 transition-colors cursor-pointer ${
                            isChecked
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                              : 'bg-[var(--field)] border-[var(--fieldline)]'
                          }`}
                        >
                          {isChecked && <Check className="w-[11px] h-[11px] stroke-[2.5]" />}
                        </button>
                      )}

                      <div className="w-[40px] h-[40px] rounded-[9px] bg-[var(--sel)] grid place-items-center text-[20px] shrink-0 emo">
                        {skill.emoji || '✨'}
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
                        <div className="flex items-center gap-[6px] min-w-0">
                          <span className="text-[13.5px] font-semibold text-[var(--text)] truncate">
                            {skill.name}
                          </span>
                          {skill.subpath && (
                            <span className="text-[10.5px] font-mono text-[var(--faint)] px-[5px] py-[1px] rounded bg-[var(--hover)] truncate">
                              {skill.subpath}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--muted)] leading-[1.4] line-clamp-2">
                          {skill.whenToUse || 'Sem descrição detectada no SKILL.md.'}
                        </p>
                        <div
                          title={filesSummary.label}
                          className="text-[11px] font-mono text-[var(--faint)] truncate mt-[2px]"
                        >
                          {filesSummary.label}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-[8px] px-[20px] py-[13px] border-t border-[var(--line)] bg-[var(--bg)] shrink-0">
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="inline-flex items-center gap-[6px] h-[32px] px-[13px] rounded-[8px] text-[12.5px] font-medium text-[var(--text)] bg-transparent border border-[var(--line)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-45"
          >
            <span>Cancelar</span>
          </button>
          <button
            type="button"
            disabled={!canImport}
            onClick={() => void handleImport()}
            className="inline-flex items-center gap-[6px] h-[32px] px-[14px] rounded-[8px] text-[12.5px] font-medium bg-[var(--accent)] text-white hover:opacity-95 transition-opacity disabled:opacity-40 cursor-pointer"
          >
            {isImporting ? (
              <Loader2 className="w-[13px] h-[13px] animate-spin" />
            ) : (
              <Download className="w-[13px] h-[13px]" />
            )}
            <span>
              {isImporting
                ? 'Importando…'
                : isMultiSkill && selectedKeys.length > 1
                  ? `Importar (${selectedKeys.length})`
                  : 'Importar'}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
