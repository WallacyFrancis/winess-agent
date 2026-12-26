import {
  AgentProfile,
  DetectedCliSourceKind,
  MachineIdentity,
  PluginRecord,
  PluginStatus,
  PluginTransportType,
  Project
} from '../../types'

export function isEditableTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}

export function isPluginUnavailableOnMachine(
  plugin: PluginRecord,
  currentMachine: MachineIdentity | null
): boolean {
  if (!plugin.machineScope || plugin.machineScope === 'all') return false
  if (!currentMachine?.id) return false
  return plugin.machineScope !== currentMachine.id
}

export function getEffectivePluginStatus(
  plugin: PluginRecord,
  currentMachine: MachineIdentity | null
): PluginStatus {
  if (isPluginUnavailableOnMachine(plugin, currentMachine)) {
    return 'unavailable'
  }
  return plugin.status
}

export interface PluginUsageInfo {
  label: string
  agentCount: number
  isAllAgents: boolean
}

export function getPluginUsageInfo(
  plugin: PluginRecord,
  customAgents: AgentProfile[],
  projects: Project[]
): PluginUsageInfo {
  if (plugin.availability.scope === 'all') {
    return {
      label: 'Todos os agentes',
      agentCount: customAgents.length,
      isAllAgents: true
    }
  }

  if (plugin.availability.scope === 'project') {
    const project = plugin.availability.projectId
      ? projects.find((p) => p.id === plugin.availability.projectId)
      : null
    const linkedByAgent = customAgents.filter((a) => a.pluginIds?.includes(plugin.id)).length
    return {
      label: project ? `Projeto · ${project.name}` : 'Projeto específico',
      agentCount: linkedByAgent,
      isAllAgents: false
    }
  }

  const agentIdSet = new Set<string>(plugin.availability.agentIds || [])
  for (const agent of customAgents) {
    if (agent.pluginIds?.includes(plugin.id)) {
      agentIdSet.add(agent.id)
    }
  }

  const validCount = customAgents.filter((a) => agentIdSet.has(a.id)).length
  const count = validCount > 0 ? validCount : agentIdSet.size

  if (count === 0) {
    return {
      label: 'Nenhum agente',
      agentCount: 0,
      isAllAgents: false
    }
  }

  return {
    label: count === 1 ? 'Usada por 1 agente' : `Usada por ${count} agentes`,
    agentCount: count,
    isAllAgents: false
  }
}

export function getPluginEndpointPreview(entry: {
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
}): string {
  if (entry.type === 'http') {
    return entry.url?.trim() || 'URL não configurada'
  }
  const cmd = entry.command?.trim() || ''
  const args = (entry.args || []).join(' ').trim()
  const full = [cmd, args].filter(Boolean).join(' ')
  return full || 'Comando não configurado'
}

export function formatCliSourceBadge(
  source: DetectedCliSourceKind,
  projectName?: string
): string {
  switch (source) {
    case 'agy':
      return 'agy'
    case 'codex':
      return 'Codex'
    case 'cursor-global':
      return 'Cursor'
    case 'cursor-project':
      return projectName ? `Projeto · ${projectName}` : 'Projeto'
    default:
      return source
  }
}

export function parseArgsInput(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const result: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        result.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) result.push(current)
  return result
}

export function formatArgsInput(args?: string[]): string {
  if (!args || args.length === 0) return ''
  return args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
