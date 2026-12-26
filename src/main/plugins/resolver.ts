import { agentStorage } from '../agents/storage'
import { resolveRunEffectivePermissions } from '../permissions'
import { machineManager } from './machine'
import { ActiveRunContext, pluginRunRegistry, SkippedPluginNotice } from './run-registry'
import { pluginStorage } from './storage'
import type { PermissionAction } from '../../renderer/src/types'
import type { PluginRecord, PluginTool } from './types'

export interface ResolvedPluginTool {
  exposedName: string
  prefix: string
  pluginId: string
  plugin: PluginRecord
  originalToolName: string
  tool: PluginTool
}

export interface RunPluginResolution {
  allowedPlugins: PluginRecord[]
  skippedPlugins: SkippedPluginNotice[]
  tools: ResolvedPluginTool[]
  toolByExposedName: Map<string, ResolvedPluginTool>
  /** Política efetiva de "Usar ferramentas de plugins" para esta execução. */
  usePluginsPolicy: PermissionAction
  /** Nomes expostos de ferramentas 'write' bloqueadas por usePlugins='ask'. */
  blockedWriteToolNames: Set<string>
}

export function sanitizePluginPrefix(nameOrId: string, fallbackId: string): string {
  const raw = (nameOrId || '').trim().toLowerCase()
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
  if (cleaned.length > 0) {
    return cleaned.slice(0, 48)
  }
  const fallback = (fallbackId || 'plugin').replace(/[^a-zA-Z0-9_-]+/g, '_')
  return fallback.slice(0, 48) || 'plugin'
}

function buildUniquePrefixes(plugins: PluginRecord[]): Map<string, string> {
  const used = new Set<string>()
  const map = new Map<string, string>()

  for (const plugin of plugins) {
    const base = sanitizePluginPrefix(plugin.name, plugin.id)
    let candidate = base
    if (used.has(candidate)) {
      const suffix = sanitizePluginPrefix(plugin.id, 'p').slice(-6)
      candidate = `${base}_${suffix}`
      let n = 2
      while (used.has(candidate)) {
        candidate = `${base}_${suffix}_${n++}`
      }
    }
    used.add(candidate)
    map.set(plugin.id, candidate)
  }

  return map
}

function isPluginMatchedForRun(
  plugin: PluginRecord,
  ctx: ActiveRunContext,
  agentPluginIds: Set<string>
): boolean {
  if (plugin.availability?.scope === 'all') {
    return true
  }

  if (ctx.agentId) {
    if (agentPluginIds.has(plugin.id)) {
      return true
    }
    if (
      plugin.availability?.scope === 'agents' &&
      Array.isArray(plugin.availability.agentIds) &&
      plugin.availability.agentIds.includes(ctx.agentId)
    ) {
      return true
    }
  }

  if (
    ctx.projectId &&
    plugin.availability?.scope === 'project' &&
    plugin.availability.projectId === ctx.projectId
  ) {
    return true
  }

  return false
}

/**
 * Computes the allowed plugins and prefixed tools for an identified active run.
 * Logs any plugin skipped because it belongs to another machine without failing the run.
 */
export function resolvePluginsForRun(ctx: ActiveRunContext): RunPluginResolution {
  const allPlugins = pluginStorage.listPlugins()
  const currentMachine = machineManager.getMachine()

  const agentProfile = ctx.agentId ? agentStorage.getAgent(ctx.agentId) : null
  const agentPluginIds = new Set<string>(
    Array.isArray(agentProfile?.pluginIds) ? agentProfile.pluginIds : []
  )

  const effective = resolveRunEffectivePermissions(agentProfile)
  const usePluginsPolicy = effective.actions.usePlugins

  // Bloqueado nas Permissões: zero plugins e zero ferramentas na ponte MCP.
  if (usePluginsPolicy === 'deny') {
    return {
      allowedPlugins: [],
      skippedPlugins: [],
      tools: [],
      toolByExposedName: new Map(),
      usePluginsPolicy,
      blockedWriteToolNames: new Set()
    }
  }

  const allowedPlugins: PluginRecord[] = []
  const skippedPlugins: SkippedPluginNotice[] = []

  for (const plugin of allPlugins) {
    if (!isPluginMatchedForRun(plugin, ctx, agentPluginIds)) {
      continue
    }

    if (!plugin.enabled) {
      continue
    }

    if (plugin.status === 'expired') {
      continue
    }

    // Machine scope check: skip plugins bound to another machine without failing the run
    if (plugin.machineScope && plugin.machineScope !== 'all' && plugin.machineScope !== currentMachine.id) {
      const ownerLabel = plugin.machineName || plugin.machineScope
      const notice: SkippedPluginNotice = {
        pluginId: plugin.id,
        pluginName: plugin.name,
        machineName: ownerLabel,
        reason: `disponível apenas na máquina "${ownerLabel}" (indisponível nesta máquina "${currentMachine.name}").`
      }
      skippedPlugins.push(notice)
      pluginRunRegistry.recordSkippedPlugin(ctx, notice)
      continue
    }

    allowedPlugins.push(plugin)
  }

  const prefixes = buildUniquePrefixes(allowedPlugins)
  const tools: ResolvedPluginTool[] = []
  const toolByExposedName = new Map<string, ResolvedPluginTool>()
  const blockedWriteToolNames = new Set<string>()

  for (const plugin of allowedPlugins) {
    const prefix = prefixes.get(plugin.id) || sanitizePluginPrefix(plugin.name, plugin.id)
    for (const tool of plugin.tools || []) {
      if (!tool.enabled) continue
      const exposedName = `${prefix}__${tool.name}`
      // 'Perguntar': só ferramentas de leitura passam (sem canal interativo de aprovação).
      if (usePluginsPolicy === 'ask' && tool.access !== 'read') {
        blockedWriteToolNames.add(exposedName)
        continue
      }
      const entry: ResolvedPluginTool = {
        exposedName,
        prefix,
        pluginId: plugin.id,
        plugin,
        originalToolName: tool.name,
        tool
      }
      tools.push(entry)
      toolByExposedName.set(exposedName, entry)
    }
  }

  return {
    allowedPlugins,
    skippedPlugins,
    tools,
    toolByExposedName,
    usePluginsPolicy,
    blockedWriteToolNames
  }
}
