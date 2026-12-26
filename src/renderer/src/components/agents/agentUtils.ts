import {
  AgentEffort,
  AgentId,
  AgentProfile,
  AgentRoutine,
  AgentRunStatus,
  AgentRunTrigger,
  AgentToolId,
  Project
} from '../../types'

export const AGENT_TOOL_OPTIONS: Array<{ id: AgentToolId; label: string }> = [
  { id: 'read_files', label: 'Ler arquivos' },
  { id: 'write_files', label: 'Escrever arquivos' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'browser', label: 'Navegador' },
  { id: 'git', label: 'Git' }
]

export const DEFAULT_AGENT_TOOLS: AgentToolId[] = [
  'read_files',
  'write_files',
  'terminal',
  'git'
]

export const WEEKDAY_OPTIONS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Segunda-feira', short: 'Seg' },
  { value: 2, label: 'Terça-feira', short: 'Ter' },
  { value: 3, label: 'Quarta-feira', short: 'Qua' },
  { value: 4, label: 'Quinta-feira', short: 'Qui' },
  { value: 5, label: 'Sexta-feira', short: 'Sex' },
  { value: 6, label: 'Sábado', short: 'Sáb' },
  { value: 0, label: 'Domingo', short: 'Dom' }
]

const PT_WEEKDAYS_CAP = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const PT_MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez'
]

export function deriveAgentDescription(
  agent: Pick<AgentProfile, 'description' | 'instructions'>
): string {
  if (agent.description && agent.description.trim()) {
    return agent.description.trim()
  }
  const lines = (agent.instructions || '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^\*+\s*/, '')
        .replace(/^-\s+/, '')
        .replace(/^>\s*/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim()
    )
    .filter((line) => line.length > 0)

  return lines[0] || 'Sem descrição configurada.'
}

export function formatHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0')
  const m = String(date.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

export function formatRoutineScheduleShort(routine: AgentRoutine): string {
  if (routine.frequency === 'interval') {
    const val = Math.max(1, Number(routine.intervalValue) || 1)
    if (routine.intervalUnit === 'hours') {
      return `a cada ${val}h`
    }
    return `a cada ${val} min`
  }
  if (routine.frequency === 'daily') {
    return `diário ${routine.timeOfDay || '09:00'}`
  }
  return 'semanal'
}

export function formatCardRoutineLine(
  routine: AgentRoutine,
  isRunning: boolean
): {
  text: string
  state: 'running' | 'paused' | 'active'
} {
  const sched = formatRoutineScheduleShort(routine)
  if (isRunning) {
    return {
      text: `⏱  ${sched} · rodando agora`,
      state: 'running'
    }
  }
  if (!routine.enabled) {
    return {
      text: `⏱  ${sched} · pausada`,
      state: 'paused'
    }
  }

  let nextTimeStr = routine.timeOfDay || '09:00'
  if (routine.nextRunAt) {
    const parsed = new Date(routine.nextRunAt)
    if (!Number.isNaN(parsed.getTime())) {
      nextTimeStr = formatHHMM(parsed)
    }
  }
  return {
    text: `⏱  ${sched} · próxima ${nextTimeStr}`,
    state: 'active'
  }
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function formatNextRoutineBannerWhen(
  nextRunAt?: string,
  nowMs: number = Date.now()
): string {
  if (!nextRunAt) return 'em breve'
  const target = new Date(nextRunAt)
  const targetMs = target.getTime()
  if (Number.isNaN(targetMs)) return 'em breve'

  const diffMs = targetMs - nowMs
  if (diffMs > 0 && diffMs <= 90 * 1000) {
    return 'em 1 min'
  }
  if (diffMs > 0 && diffMs < 60 * 60 * 1000) {
    const mins = Math.max(1, Math.ceil(diffMs / 60000))
    return `em ${mins} min`
  }

  const now = new Date(nowMs)
  const hhmm = formatHHMM(target)
  if (isSameCalendarDay(target, now)) {
    return `hoje às ${hhmm}`
  }

  const tomorrow = new Date(nowMs)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (isSameCalendarDay(target, tomorrow)) {
    return `amanhã às ${hhmm}`
  }

  const wd = PT_WEEKDAYS_CAP[target.getDay()].toLowerCase()
  const day = target.getDate()
  const mon = PT_MONTHS_SHORT[target.getMonth()]
  return `${wd}, ${day} ${mon} às ${hhmm}`
}

export function formatRunTimestamp(
  iso?: string,
  isRunning?: boolean,
  nowMs: number = Date.now()
): string {
  if (isRunning) return 'Agora'
  if (!iso) return 'Agora'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Agora'

  const now = new Date(nowMs)
  const hhmm = formatHHMM(date)
  if (isSameCalendarDay(date, now)) {
    return `Hoje, ${hhmm}`
  }

  const yesterday = new Date(nowMs)
  yesterday.setDate(yesterday.getDate() - 1)
  if (isSameCalendarDay(date, yesterday)) {
    return `Ontem, ${hhmm}`
  }

  const wd = PT_WEEKDAYS_CAP[date.getDay()]
  const day = date.getDate()
  const mon = PT_MONTHS_SHORT[date.getMonth()]
  return `${wd}, ${day} ${mon}, ${hhmm}`
}

export function formatRunDuration(
  durationMs?: number,
  startedAt?: string,
  status?: AgentRunStatus,
  nowMs: number = Date.now()
): string {
  if (status === 'skipped_running') return ''
  let ms = durationMs
  if (status === 'running' && startedAt) {
    const started = Date.parse(startedAt)
    if (!Number.isNaN(started)) {
      ms = Math.max(1000, nowMs - started)
    }
  }
  if (ms === undefined || ms === null || Number.isNaN(ms)) return ''

  const totalSec = Math.max(1, Math.round(ms / 1000))
  if (totalSec < 60) {
    return `${totalSec}s`
  }
  const mins = Math.floor(totalSec / 60)
  const secs = String(totalSec % 60).padStart(2, '0')
  return `${mins}m ${secs}s`
}

export function getRunStatusLabel(status: AgentRunStatus): string {
  switch (status) {
    case 'running':
      return 'Rodando'
    case 'completed':
      return 'Rodou'
    case 'error':
      return 'Erro'
    case 'interrupted':
      return 'Interrompido'
    case 'skipped_running':
      return 'pulada (ainda em execução)'
  }
}

export function getRunTriggerLabel(trigger: AgentRunTrigger): string {
  switch (trigger) {
    case 'schedule':
      return 'agenda'
    case 'recovered':
      return 'recuperada'
    case 'manual':
      return 'manual'
    case 'kanban':
      return 'kanban'
  }
}

export function getEffortLabel(effort: AgentEffort): string {
  switch (effort) {
    case 'low':
      return 'Esforço baixo'
    case 'medium':
      return 'Esforço médio'
    case 'high':
      return 'Esforço alto'
  }
}

export interface AgentTemplatePreset {
  id: 'daily_routine' | 'content_specialist' | 'project_agent'
  emoji: string
  title: string
  description: string
  buildDraft: (opts: {
    defaultCliId: AgentId
    activeProject?: Project | null
    projects: Project[]
  }) => Partial<AgentProfile>
}

export const EMPTY_STATE_TEMPLATES: AgentTemplatePreset[] = [
  {
    id: 'daily_routine',
    emoji: '⏰',
    title: 'Rotina diária',
    description: 'Roda sozinha num horário, com um prompt fixo e histórico de cada execução.',
    buildDraft: ({ defaultCliId }) => ({
      name: 'Relatório diário',
      emoji: '📊',
      description: 'Resume o que mudou nos projetos a cada manhã.',
      cliId: defaultCliId,
      modelId: 'default',
      mode: 'auto',
      effort: 'medium',
      scopeProjectId: null,
      tools: [...DEFAULT_AGENT_TOOLS],
      instructions: [
        'Você é o **Relatório diário** do Winess. Toda manhã, revise o que mudou nos projetos e escreva um resumo claro.',
        '- Liste PRs abertos, merges e deploys das últimas 24h',
        '- Destaque bloqueios e itens que pedem revisão',
        '- Escreva em português, curto e direto',
        '- Não altere arquivos se o modo não estiver em Auto'
      ].join('\n'),
      knowledge: [],
      routine: {
        enabled: true,
        frequency: 'daily',
        intervalValue: 1,
        intervalUnit: 'minutes',
        timeOfDay: '09:00',
        weekday: 1,
        missedPolicy: 'run-on-open',
        prompt: 'Gere o relatório diário de hoje e salve em docs/relatorios/YYYY-MM-DD.md.'
      }
    })
  },
  {
    id: 'content_specialist',
    emoji: '📚',
    title: 'Especialista em conteúdo',
    description: 'Responde com base em arquivos e pastas de referência que você anexar.',
    buildDraft: ({ defaultCliId }) => ({
      name: 'Especialista em conteúdo',
      emoji: '📚',
      description: 'Responde dúvidas e escreve documentação com base nos arquivos anexados.',
      cliId: defaultCliId,
      modelId: 'default',
      mode: 'manual',
      effort: 'medium',
      scopeProjectId: null,
      tools: ['read_files'],
      instructions: [
        'Você é um especialista de produto e documentação técnica.',
        '- Baseie todas as respostas nos arquivos e pastas anexados na seção Conhecimento',
        '- Cite os arquivos relevantes e mantenha tom objetivo em português'
      ].join('\n'),
      knowledge: [],
      routine: null
    })
  },
  {
    id: 'project_agent',
    emoji: '📁',
    title: 'Agente de projeto',
    description: 'Trabalha dentro da pasta de um projeto, com o mesmo escopo do Kanban.',
    buildDraft: ({ defaultCliId, activeProject, projects }) => {
      const targetProj = activeProject || projects[0] || null
      return {
        name: targetProj ? `Engenheiro ${targetProj.name}` : 'Agente de projeto',
        emoji: '📁',
        description: 'Trabalha dentro da pasta do projeto e pode ser acionado pelo Kanban.',
        cliId: defaultCliId,
        modelId: 'default',
        mode: 'auto',
        effort: 'medium',
        scopeProjectId: targetProj ? targetProj.id : null,
        tools: [...DEFAULT_AGENT_TOOLS],
        instructions: [
          'Você é o engenheiro responsável por este projeto.',
          '- Siga os padrões de arquitetura e tipagem do repositório',
          '- Valide alterações com typecheck e testes antes de concluir'
        ].join('\n'),
        knowledge: [],
        routine: null
      }
    }
  }
]
