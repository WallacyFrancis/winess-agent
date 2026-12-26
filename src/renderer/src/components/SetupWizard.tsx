import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Sparkles,
  Terminal,
  ShieldCheck,
  ArrowRight,
  CheckSquare,
  Square,
  ArrowLeft
} from 'lucide-react'
import { AgentId, AgentInfo } from '../types'
import { UserIdentityStep } from './UserIdentityStep'
import { WinessOriginalIcon } from './WinessLogo'

type SetupStep = 'identity' | 'agents'

interface SetupWizardProps {
  initialAgents: AgentInfo[]
  initialStep?: SetupStep
  initialUserName: string
  suggestedUserName: string
  onComplete: (selectedIds: AgentId[], userName: string) => Promise<void>
  isReconfiguring?: boolean
  onCancelReconfigure?: () => void
}

export const SetupWizard: React.FC<SetupWizardProps> = ({
  initialAgents,
  initialStep = 'identity',
  initialUserName,
  suggestedUserName,
  onComplete,
  isReconfiguring = false,
  onCancelReconfigure
}) => {
  const [step, setStep] = useState<SetupStep>(initialStep)
  const [userName, setUserName] = useState<string>(initialUserName)
  const [agents, setAgents] = useState<AgentInfo[]>(initialAgents)
  const [selectedIds, setSelectedIds] = useState<AgentId[]>([])
  const [isScanning, setIsScanning] = useState<boolean>(initialAgents.length === 0)
  const [isSaving, setIsSaving] = useState<boolean>(false)

  useEffect(() => {
    if (initialAgents.length > 0) {
      setAgents(initialAgents)
      const defaultSelected = initialAgents
        .filter((a) => a.available)
        .map((a) => a.id)
      setSelectedIds(defaultSelected)
    } else {
      handleRescan()
    }
  }, [initialAgents])

  const handleRescan = async (): Promise<void> => {
    setIsScanning(true)
    try {
      const scanned = await window.winessAPI.scanAgents()
      setAgents(scanned)
      const availableIds = scanned.filter((a) => a.available).map((a) => a.id)
      setSelectedIds(availableIds)
    } finally {
      setIsScanning(false)
    }
  }

  const availableAgents = agents.filter((a) => a.available)
  const allAvailableSelected =
    availableAgents.length > 0 &&
    availableAgents.every((a) => selectedIds.includes(a.id))

  const toggleSelectAll = (): void => {
    if (allAvailableSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(availableAgents.map((a) => a.id))
    }
  }

  const toggleAgent = (agent: AgentInfo): void => {
    if (!agent.available) return
    setSelectedIds((prev) =>
      prev.includes(agent.id) ? prev.filter((id) => id !== agent.id) : [...prev, agent.id]
    )
  }

  const handleConfirm = async (): Promise<void> => {
    if (selectedIds.length === 0) return
    setIsSaving(true)
    try {
      await onComplete(selectedIds, userName)
    } finally {
      setIsSaving(false)
    }
  }

  // O nome fica só no estado até concluir: salvar antes criaria o config.json.
  if (step === 'identity') {
    return (
      <UserIdentityStep
        initialName={userName}
        suggestedName={suggestedUserName}
        stepLabel={isReconfiguring ? undefined : 'Etapa 1 de 2'}
        onSubmit={(name) => {
          setUserName(name)
          setStep('agents')
        }}
      />
    )
  }

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--text)] flex flex-col items-center justify-center p-6 select-none overflow-y-auto">
      <div className="max-w-4xl w-full bg-[var(--side)] border border-[var(--line)] rounded-[12px] overflow-hidden">
        {/* Top Banner */}
        <div className="px-6 py-5 border-b border-[var(--line)] flex flex-col items-center text-center relative">
          <WinessOriginalIcon size={64} className="w-16 h-16 mb-3 shrink-0" />
          {!isReconfiguring && (
            <span className="text-[11px] text-[var(--faint)] mb-1">Etapa 2 de 2</span>
          )}
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--text)]">
            Winess Agent — Configuração de Agentes Locais
          </h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Detectando CLIs instaladas no seu <code className="text-[var(--accent-text)] font-mono">$PATH</code> local via <code className="text-[var(--accent-text)] font-mono">stdio</code>.
          </p>

          <button
            onClick={handleRescan}
            disabled={isScanning}
            className="mt-3 sm:mt-0 sm:absolute sm:right-6 sm:top-5 flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-[var(--raise)] hover:bg-[var(--sel)] text-[var(--text)] text-xs font-medium border border-[var(--line)] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin text-[var(--accent-text)]' : ''}`} />
            {isScanning ? 'Verificando…' : 'Verificar PATH'}
          </button>
        </div>

        {/* Master Checkbox Bar */}
        <div className="px-6 py-3 bg-[var(--panel)] border-b border-[var(--line)] flex items-center justify-between">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="flex items-center gap-2.5 text-xs font-medium text-[var(--text)] hover:opacity-90 transition-opacity"
          >
            {allAvailableSelected ? (
              <CheckSquare className="w-4 h-4 text-[var(--accent-text)]" />
            ) : (
              <Square className="w-4 h-4 text-[var(--faint)]" />
            )}
            <span>Selecionar todos (Recomendado)</span>
            <span className="text-xs text-[var(--muted)] font-normal">
              ({selectedIds.length} de {availableAgents.length} disponíveis)
            </span>
          </button>

          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--green)]" />
            <span>Verificação concluída</span>
          </div>
        </div>

        {/* Agent Grid */}
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[420px] overflow-y-auto">
          {agents.map((agent) => {
            const isSelected = selectedIds.includes(agent.id)
            return (
              <div
                key={agent.id}
                onClick={() => toggleAgent(agent)}
                className={`group relative rounded-[10px] p-4 border transition-colors ${
                  !agent.available
                    ? 'bg-[var(--panel)] border-[var(--line)] opacity-55 cursor-not-allowed'
                    : isSelected
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] cursor-pointer'
                      : 'bg-[var(--raise)] border-[var(--line)] hover:bg-[var(--hover)] cursor-pointer'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5">
                      {!agent.available ? (
                        <Square className="w-4 h-4 text-[var(--faint)]" />
                      ) : isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[var(--accent-text)]" />
                      ) : (
                        <Square className="w-4 h-4 text-[var(--faint)]" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-[var(--text)] text-[13.5px]">{agent.name}</h3>
                        <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--code)] border border-[var(--line)] text-[var(--muted)]">
                          {agent.command}
                        </code>
                      </div>
                      <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
                        {agent.description}
                      </p>
                    </div>
                  </div>

                  {agent.available ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--green-soft)] text-[var(--green-text)] border border-[var(--green-line)] shrink-0">
                      <CheckCircle2 className="w-3 h-3 text-[var(--green)]" />
                      Disponível
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--raise)] text-[var(--faint)] border border-[var(--line)] shrink-0">
                      <XCircle className="w-3 h-3 text-[var(--faint)]" />
                      Ausente
                    </span>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-[var(--line)] flex items-center justify-between text-[11px] font-mono text-[var(--faint)]">
                  <span className="truncate max-w-[230px]" title={agent.resolvedPath || ''}>
                    <Terminal className="w-3 h-3 inline mr-1" />
                    {agent.resolvedPath || 'Não encontrado no $PATH'}
                  </span>
                  {agent.version && (
                    <span className="text-[var(--accent-text)] truncate max-w-[160px]" title={agent.version}>
                      {agent.version}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer Info + Submit */}
        <div className="px-6 py-4 bg-[var(--panel)] border-t border-[var(--line)] flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-xs text-[var(--muted)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
            <span>
              Salva a configuração em{' '}
              <code className="text-[var(--text)] font-mono">~/.winess/config.json</code>.
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setStep('identity')}
              disabled={isSaving}
              className="flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[var(--raise)] hover:bg-[var(--sel)] border border-[var(--line)] text-[var(--text)] text-xs font-medium transition-colors disabled:opacity-40"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar</span>
            </button>
            {isReconfiguring && onCancelReconfigure && (
              <button
                type="button"
                onClick={onCancelReconfigure}
                className="px-3.5 py-2 rounded-[8px] bg-[var(--raise)] hover:bg-[var(--sel)] border border-[var(--line)] text-[var(--text)] text-xs font-medium transition-colors"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              onClick={handleConfirm}
              disabled={selectedIds.length === 0 || isSaving}
              className="flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-medium transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>{isSaving ? 'Salvando…' : 'Concluir configuração'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
