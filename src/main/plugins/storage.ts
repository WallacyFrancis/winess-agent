import fs from 'fs'
import path from 'path'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import { machineManager } from './machine'
import { looksLikeSecret } from './mask'
import { secretVault } from './secrets'
import {
  AUTH_TOKEN_SECRET_KEY,
  type PluginAvailability,
  type PluginConfigureLocalPayload,
  type PluginDraftInput,
  type PluginExportBundle,
  type PluginImportConfigPayload,
  type PluginImportConfigResult,
  type PluginRecord,
  type PluginReconnectPayload,
  type PluginStatus,
  type PluginTool,
  type PluginUpdatePayload,
  type PluginsStoreFile
} from './types'

export const PLUGINS_PATH = path.join(WINESS_DIR, 'plugins.json')
export const DEFAULT_PLUGIN_ICON = '🔌'

function buildSecretId(pluginId: string, key: string): string {
  return `${pluginId}::${key}`
}

function buildPluginSecretMetadata(
  pluginName: string,
  secretRefs: Record<string, string>
): Record<string, { name: string; type: 'api-key' | 'token'; description: string }> {
  const result: Record<string, { name: string; type: 'api-key' | 'token'; description: string }> = {}
  const cleanName = pluginName.trim() || 'Plugin'
  for (const [key, secretId] of Object.entries(secretRefs)) {
    const keyLabel = key === AUTH_TOKEN_SECRET_KEY ? 'Token' : key
    result[secretId] = {
      name: `${cleanName} · ${keyLabel}`,
      type: /key/i.test(keyLabel) ? 'api-key' : 'token',
      description: `Credencial do plugin ${cleanName}`
    }
  }
  return result
}

function normalizeAvailability(
  input?: PluginAvailability,
  fallback?: PluginAvailability
): PluginAvailability {
  const base = input || fallback || { scope: 'all' }
  const scope =
    base.scope === 'agents' || base.scope === 'project' || base.scope === 'all'
      ? base.scope
      : 'all'

  if (scope === 'agents') {
    const agentIds = Array.isArray(base.agentIds)
      ? Array.from(new Set(base.agentIds.filter((id) => typeof id === 'string' && id.trim().length > 0)))
      : []
    return { scope: 'agents', agentIds }
  }
  if (scope === 'project') {
    const projectId =
      typeof base.projectId === 'string' && base.projectId.trim().length > 0
        ? base.projectId.trim()
        : undefined
    return { scope: 'project', projectId }
  }
  return { scope: 'all' }
}

function stripSecretsFromRecord(record: PluginRecord): PluginRecord {
  const secretKeys = new Set(Object.keys(record.secretRefs || {}))
  const cleanEnvValues: Record<string, string> = {}
  if (record.envValues) {
    for (const [k, v] of Object.entries(record.envValues)) {
      if (!secretKeys.has(k) && !looksLikeSecret(k, v)) {
        cleanEnvValues[k] = v
      }
    }
  }

  const cleanHeaderValues: Record<string, string> = {}
  if (record.headerValues) {
    for (const [k, v] of Object.entries(record.headerValues)) {
      if (!secretKeys.has(k) && !looksLikeSecret(k, v)) {
        cleanHeaderValues[k] = v
      }
    }
  }

  return {
    ...record,
    envValues: Object.keys(cleanEnvValues).length > 0 ? cleanEnvValues : undefined,
    headerValues: Object.keys(cleanHeaderValues).length > 0 ? cleanHeaderValues : undefined
  }
}

export class PluginStorage {
  private readStore(): PluginsStoreFile {
    storageManager.ensureDir()
    const nowIso = new Date().toISOString()
    if (!fs.existsSync(PLUGINS_PATH)) {
      return { version: 1, updatedAt: nowIso, plugins: [] }
    }

    try {
      const raw = fs.readFileSync(PLUGINS_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as PluginsStoreFile
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.plugins)
      ) {
        throw new Error('Malformed plugins.json structure')
      }
      return {
        version: 1,
        updatedAt: parsed.updatedAt || nowIso,
        plugins: parsed.plugins
      }
    } catch (err) {
      console.error('[Winess PluginStorage] Failed to read plugins.json, archiving corrupt file:', err)
      try {
        fs.renameSync(PLUGINS_PATH, `${PLUGINS_PATH}.corrupt-${Date.now()}`)
      } catch (renameErr) {
        console.error('[Winess PluginStorage] Failed to rename corrupt plugins.json:', renameErr)
      }
      return { version: 1, updatedAt: nowIso, plugins: [] }
    }
  }

  private writeStore(plugins: PluginRecord[]): PluginsStoreFile {
    storageManager.ensureDir()
    const sanitized = plugins.map(stripSecretsFromRecord)
    const store: PluginsStoreFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      plugins: sanitized
    }
    writeJsonAtomic(PLUGINS_PATH, store)
    return store
  }

  listPlugins(): PluginRecord[] {
    return this.readStore().plugins
  }

  getPlugin(pluginId: string): PluginRecord | null {
    if (!pluginId) return null
    return this.listPlugins().find((p) => p.id === pluginId) || null
  }

  findByName(name: string): PluginRecord | null {
    const normalized = (name || '').trim().toLowerCase()
    if (!normalized) return null
    return this.listPlugins().find((p) => p.name.trim().toLowerCase() === normalized) || null
  }

  private partitionKeyValues(
    pluginId: string,
    entries: Record<string, string> | undefined,
    explicitSecretKeys: Set<string>,
    existingPlain: Record<string, string>,
    existingNames: string[],
    existingSecretRefs: Record<string, string>,
    removedNames: string[] | undefined,
    pendingSecrets: Record<string, string>,
    secretsToDelete: string[]
  ): {
    names: string[]
    plainValues: Record<string, string>
    secretRefs: Record<string, string>
  } {
    const namesSet = new Set<string>(existingNames)
    const plainValues: Record<string, string> = { ...existingPlain }
    const secretRefs: Record<string, string> = { ...existingSecretRefs }

    if (Array.isArray(removedNames)) {
      for (const key of removedNames) {
        namesSet.delete(key)
        delete plainValues[key]
        if (secretRefs[key]) {
          secretsToDelete.push(secretRefs[key])
          delete secretRefs[key]
        }
      }
    }

    if (entries) {
      for (const [rawKey, rawVal] of Object.entries(entries)) {
        const key = rawKey.trim()
        if (!key) continue
        const val = typeof rawVal === 'string' ? rawVal : String(rawVal ?? '')
        namesSet.add(key)

        const isSecret =
          explicitSecretKeys.has(key) ||
          Boolean(secretRefs[key]) ||
          looksLikeSecret(key, val)

        if (isSecret) {
          delete plainValues[key]
          const secretId = secretRefs[key] || buildSecretId(pluginId, key)
          secretRefs[key] = secretId
          if (val.length > 0) {
            pendingSecrets[secretId] = val
          }
        } else {
          plainValues[key] = val
        }
      }
    }

    return {
      names: Array.from(namesSet).sort(),
      plainValues,
      secretRefs
    }
  }

  createPlugin(input: PluginDraftInput): PluginRecord {
    const store = this.readStore()
    const nowIso = new Date().toISOString()
    const machine = machineManager.getMachine()
    const id = `plugin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

    const explicitSecretKeys = new Set<string>(input.secretKeys || [])
    const pendingSecrets: Record<string, string> = {}
    const secretsToDelete: string[] = []

    const envPart = this.partitionKeyValues(
      id,
      input.env,
      explicitSecretKeys,
      {},
      [],
      {},
      undefined,
      pendingSecrets,
      secretsToDelete
    )

    const headerPart = this.partitionKeyValues(
      id,
      input.headers,
      explicitSecretKeys,
      {},
      [],
      envPart.secretRefs,
      undefined,
      pendingSecrets,
      secretsToDelete
    )

    const secretRefs = { ...headerPart.secretRefs }
    const authType = input.authType === 'token' ? 'token' : 'none'
    if (authType === 'token' && typeof input.authToken === 'string' && input.authToken.trim()) {
      const secretId = buildSecretId(id, AUTH_TOKEN_SECRET_KEY)
      secretRefs[AUTH_TOKEN_SECRET_KEY] = secretId
      pendingSecrets[secretId] = input.authToken.trim()
    }

    if (Object.keys(pendingSecrets).length > 0) {
      secretVault.setSecrets(pendingSecrets, {
        allowBasicText: input.allowBasicText,
        metadataBySecretId: buildPluginSecretMetadata(input.name || id, secretRefs)
      })
    }

    const type = input.type === 'http' ? 'http' : 'stdio'
    const machineScope =
      input.machineScope !== undefined
        ? input.machineScope
        : type === 'stdio'
          ? machine.id
          : 'all'

    const record: PluginRecord = {
      id,
      name: (input.name || 'Novo Plugin').trim() || 'Novo Plugin',
      icon: (input.icon || DEFAULT_PLUGIN_ICON).trim() || DEFAULT_PLUGIN_ICON,
      type,
      command: type === 'stdio' ? (input.command || '').trim() || undefined : undefined,
      args:
        type === 'stdio' && Array.isArray(input.args)
          ? input.args.filter((a) => typeof a === 'string')
          : undefined,
      url: type === 'http' ? (input.url || '').trim() || undefined : undefined,
      envNames: envPart.names,
      envValues: Object.keys(envPart.plainValues).length > 0 ? envPart.plainValues : undefined,
      headerNames: headerPart.names,
      headerValues:
        Object.keys(headerPart.plainValues).length > 0 ? headerPart.plainValues : undefined,
      secretRefs,
      authType,
      availability: normalizeAvailability(input.availability),
      machineScope,
      machineName: machine.name,
      enabled: input.enabled !== undefined ? Boolean(input.enabled) : true,
      tools: Array.isArray(input.tools) ? input.tools : [],
      status: 'unavailable',
      createdAt: nowIso,
      updatedAt: nowIso
    }

    const nextPlugins = [...store.plugins, record]
    this.writeStore(nextPlugins)
    return stripSecretsFromRecord(record)
  }

  updatePlugin(payload: PluginUpdatePayload): PluginRecord {
    const store = this.readStore()
    const idx = store.plugins.findIndex((p) => p.id === payload.id)
    if (idx < 0) {
      throw new Error(`Plugin não encontrado: ${payload.id}`)
    }

    const existing = store.plugins[idx]
    const machine = machineManager.getMachine()
    const explicitSecretKeys = new Set<string>(payload.secretKeys || [])
    const pendingSecrets: Record<string, string> = {}
    const secretsToDelete: string[] = []

    const envPart = this.partitionKeyValues(
      existing.id,
      payload.env,
      explicitSecretKeys,
      existing.envValues || {},
      existing.envNames || [],
      existing.secretRefs || {},
      payload.removedEnvNames,
      pendingSecrets,
      secretsToDelete
    )

    const headerPart = this.partitionKeyValues(
      existing.id,
      payload.headers,
      explicitSecretKeys,
      existing.headerValues || {},
      existing.headerNames || [],
      envPart.secretRefs,
      payload.removedHeaderNames,
      pendingSecrets,
      secretsToDelete
    )

    const secretRefs = { ...headerPart.secretRefs }
    const authType = payload.authType !== undefined ? payload.authType : existing.authType

    if (payload.clearAuthToken || authType === 'none') {
      if (secretRefs[AUTH_TOKEN_SECRET_KEY]) {
        secretsToDelete.push(secretRefs[AUTH_TOKEN_SECRET_KEY])
        delete secretRefs[AUTH_TOKEN_SECRET_KEY]
      }
    } else if (typeof payload.authToken === 'string' && payload.authToken.trim().length > 0) {
      const secretId = secretRefs[AUTH_TOKEN_SECRET_KEY] || buildSecretId(existing.id, AUTH_TOKEN_SECRET_KEY)
      secretRefs[AUTH_TOKEN_SECRET_KEY] = secretId
      pendingSecrets[secretId] = payload.authToken.trim()
    }

    if (Object.keys(pendingSecrets).length > 0) {
      secretVault.setSecrets(pendingSecrets, {
        allowBasicText: payload.allowBasicText,
        metadataBySecretId: buildPluginSecretMetadata(
          payload.name !== undefined ? payload.name.trim() || existing.name : existing.name,
          secretRefs
        )
      })
    }
    if (secretsToDelete.length > 0) {
      secretVault.deleteSecrets(secretsToDelete)
    }

    const type = payload.type !== undefined ? payload.type : existing.type
    const nextMachineScope =
      payload.machineScope !== undefined ? payload.machineScope : existing.machineScope
    const nextMachineName =
      nextMachineScope === machine.id ? machine.name : existing.machineName || machine.name

    const updated: PluginRecord = {
      ...existing,
      name: payload.name !== undefined ? payload.name.trim() || existing.name : existing.name,
      icon: payload.icon !== undefined ? payload.icon.trim() || DEFAULT_PLUGIN_ICON : existing.icon,
      type,
      command:
        type === 'stdio'
          ? payload.command !== undefined
            ? payload.command.trim() || undefined
            : existing.command
          : undefined,
      args:
        type === 'stdio'
          ? payload.args !== undefined
            ? payload.args.filter((a) => typeof a === 'string')
            : existing.args
          : undefined,
      url:
        type === 'http'
          ? payload.url !== undefined
            ? payload.url.trim() || undefined
            : existing.url
          : undefined,
      envNames: envPart.names,
      envValues: Object.keys(envPart.plainValues).length > 0 ? envPart.plainValues : undefined,
      headerNames: headerPart.names,
      headerValues:
        Object.keys(headerPart.plainValues).length > 0 ? headerPart.plainValues : undefined,
      secretRefs,
      authType,
      availability:
        payload.availability !== undefined
          ? normalizeAvailability(payload.availability, existing.availability)
          : existing.availability,
      machineScope: nextMachineScope,
      machineName: nextMachineName,
      enabled: payload.enabled !== undefined ? Boolean(payload.enabled) : existing.enabled,
      tools: Array.isArray(payload.tools) ? payload.tools : existing.tools,
      updatedAt: new Date().toISOString()
    }

    const nextPlugins = [...store.plugins]
    nextPlugins[idx] = updated
    this.writeStore(nextPlugins)
    return stripSecretsFromRecord(updated)
  }

  updatePluginRuntimeState(
    pluginId: string,
    patch: {
      status?: PluginStatus
      tools?: PluginTool[]
      lastError?: string | undefined
      lastTestedAt?: string
    }
  ): PluginRecord | null {
    const store = this.readStore()
    const idx = store.plugins.findIndex((p) => p.id === pluginId)
    if (idx < 0) return null

    const existing = store.plugins[idx]
    const updated: PluginRecord = {
      ...existing,
      status: patch.status !== undefined ? patch.status : existing.status,
      tools: patch.tools !== undefined ? patch.tools : existing.tools,
      lastError: 'lastError' in patch ? patch.lastError : existing.lastError,
      lastTestedAt: patch.lastTestedAt !== undefined ? patch.lastTestedAt : existing.lastTestedAt,
      updatedAt: new Date().toISOString()
    }

    const nextPlugins = [...store.plugins]
    nextPlugins[idx] = updated
    this.writeStore(nextPlugins)
    return stripSecretsFromRecord(updated)
  }

  toggleEnabled(pluginId: string, enabled: boolean): PluginRecord {
    const store = this.readStore()
    const idx = store.plugins.findIndex((p) => p.id === pluginId)
    if (idx < 0) {
      throw new Error(`Plugin não encontrado: ${pluginId}`)
    }
    const updated: PluginRecord = {
      ...store.plugins[idx],
      enabled: Boolean(enabled),
      updatedAt: new Date().toISOString()
    }
    const nextPlugins = [...store.plugins]
    nextPlugins[idx] = updated
    this.writeStore(nextPlugins)
    return updated
  }

  toggleTool(pluginId: string, toolName: string, enabled: boolean): PluginRecord {
    const store = this.readStore()
    const idx = store.plugins.findIndex((p) => p.id === pluginId)
    if (idx < 0) {
      throw new Error(`Plugin não encontrado: ${pluginId}`)
    }

    const existing = store.plugins[idx]
    const nextTools = (existing.tools || []).map((t) =>
      t.name === toolName ? { ...t, enabled: Boolean(enabled) } : t
    )

    const updated: PluginRecord = {
      ...existing,
      tools: nextTools,
      updatedAt: new Date().toISOString()
    }
    const nextPlugins = [...store.plugins]
    nextPlugins[idx] = updated
    this.writeStore(nextPlugins)
    return updated
  }

  deletePlugin(pluginId: string): boolean {
    const store = this.readStore()
    const existing = store.plugins.find((p) => p.id === pluginId)
    if (!existing) return false

    const secretIds = Object.values(existing.secretRefs || {})
    if (secretIds.length > 0) {
      secretVault.deleteSecrets(secretIds)
    }

    const filtered = store.plugins.filter((p) => p.id !== pluginId)
    this.writeStore(filtered)
    return true
  }

  reconnectPlugin(payload: PluginReconnectPayload): PluginRecord {
    const existing = this.getPlugin(payload.pluginId)
    if (!existing) {
      throw new Error(`Plugin não encontrado: ${payload.pluginId}`)
    }

    const pendingSecrets: Record<string, string> = {}
    const nextSecretRefs: Record<string, string> = { ...(existing.secretRefs || {}) }

    if (typeof payload.authToken === 'string' && payload.authToken.trim().length > 0) {
      const secretId =
        nextSecretRefs[AUTH_TOKEN_SECRET_KEY] ||
        buildSecretId(existing.id, AUTH_TOKEN_SECRET_KEY)
      nextSecretRefs[AUTH_TOKEN_SECRET_KEY] = secretId
      pendingSecrets[secretId] = payload.authToken.trim()
    }

    if (payload.secrets) {
      for (const [key, value] of Object.entries(payload.secrets)) {
        const trimmedKey = key.trim()
        if (!trimmedKey || typeof value !== 'string' || !value.trim()) continue
        const secretId = nextSecretRefs[trimmedKey] || buildSecretId(existing.id, trimmedKey)
        nextSecretRefs[trimmedKey] = secretId
        pendingSecrets[secretId] = value.trim()
      }
    }

    if (Object.keys(pendingSecrets).length > 0) {
      secretVault.setSecrets(pendingSecrets, {
        allowBasicText: payload.allowBasicText,
        metadataBySecretId: buildPluginSecretMetadata(existing.name, nextSecretRefs)
      })
    }

    const store = this.readStore()
    const idx = store.plugins.findIndex((p) => p.id === existing.id)
    if (idx < 0) {
      throw new Error(`Plugin não encontrado: ${payload.pluginId}`)
    }

    const updated: PluginRecord = {
      ...store.plugins[idx],
      secretRefs: nextSecretRefs,
      authType:
        typeof payload.authToken === 'string' && payload.authToken.trim().length > 0
          ? 'token'
          : store.plugins[idx].authType,
      updatedAt: new Date().toISOString()
    }

    const nextPlugins = [...store.plugins]
    nextPlugins[idx] = updated
    this.writeStore(nextPlugins)
    return stripSecretsFromRecord(updated)
  }

  configureLocalMachine(payload: PluginConfigureLocalPayload): PluginRecord {
    const existing = this.getPlugin(payload.pluginId)
    if (!existing) {
      throw new Error(`Plugin não encontrado: ${payload.pluginId}`)
    }
    const machine = machineManager.getMachine()

    const nextMachineScope =
      payload.machineScope !== undefined
        ? payload.machineScope
        : existing.machineScope !== 'all'
          ? machine.id
          : 'all'

    return this.updatePlugin({
      id: existing.id,
      command: payload.command,
      args: payload.args,
      url: payload.url,
      env: payload.env,
      headers: payload.headers,
      secretKeys: payload.secretKeys,
      authToken: payload.authToken,
      machineScope: nextMachineScope,
      allowBasicText: payload.allowBasicText
    })
  }

  exportConfig(): PluginExportBundle {
    const machine = machineManager.getMachine()
    const plugins = this.listPlugins().map(stripSecretsFromRecord)
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceMachineId: machine.id,
      sourceMachineName: machine.name,
      plugins
    }
  }

  importConfig(payload: PluginImportConfigPayload): PluginImportConfigResult {
    let parsed: unknown
    try {
      parsed = JSON.parse(payload.json)
    } catch {
      return {
        ok: false,
        importedCount: 0,
        skippedCount: 0,
        pluginsNeedingSecrets: [],
        error: 'JSON inválido. Verifique a sintaxe do arquivo importado.'
      }
    }

    let rawPlugins: unknown[] = []
    if (Array.isArray(parsed)) {
      rawPlugins = parsed
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as PluginExportBundle).plugins)
    ) {
      rawPlugins = (parsed as PluginExportBundle).plugins
    } else {
      return {
        ok: false,
        importedCount: 0,
        skippedCount: 0,
        pluginsNeedingSecrets: [],
        error: 'Formato não reconhecido. Esperado um bundle de exportação do Winess (plugins.json).'
      }
    }

    const nowIso = new Date().toISOString()
    const mode = payload.mode === 'replace' ? 'replace' : 'merge'
    const currentPlugins = mode === 'replace' ? [] : this.listPlugins()
    const existingIds = new Set(currentPlugins.map((p) => p.id))

    const nextPlugins: PluginRecord[] = [...currentPlugins]
    let importedCount = 0
    let skippedCount = 0
    const pluginsNeedingSecrets: string[] = []

    for (const item of rawPlugins) {
      if (!item || typeof item !== 'object') {
        skippedCount++
        continue
      }
      const candidate = item as Partial<PluginRecord>
      if (!candidate.name || (candidate.type !== 'stdio' && candidate.type !== 'http')) {
        skippedCount++
        continue
      }

      const id =
        typeof candidate.id === 'string' && candidate.id.trim()
          ? candidate.id.trim()
          : `plugin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

      if (mode === 'merge' && existingIds.has(id)) {
        skippedCount++
        continue
      }

      const cleanRecord = stripSecretsFromRecord({
        id,
        name: candidate.name.trim(),
        icon: (candidate.icon || DEFAULT_PLUGIN_ICON).trim() || DEFAULT_PLUGIN_ICON,
        type: candidate.type,
        command: candidate.type === 'stdio' ? candidate.command : undefined,
        args: candidate.type === 'stdio' && Array.isArray(candidate.args) ? candidate.args : undefined,
        url: candidate.type === 'http' ? candidate.url : undefined,
        envNames: Array.isArray(candidate.envNames) ? candidate.envNames : [],
        envValues: candidate.envValues,
        headerNames: Array.isArray(candidate.headerNames) ? candidate.headerNames : [],
        headerValues: candidate.headerValues,
        secretRefs:
          candidate.secretRefs && typeof candidate.secretRefs === 'object'
            ? candidate.secretRefs
            : {},
        authType: candidate.authType === 'token' ? 'token' : 'none',
        availability: normalizeAvailability(candidate.availability),
        machineScope: candidate.machineScope || 'all',
        machineName: candidate.machineName,
        enabled: candidate.enabled !== undefined ? Boolean(candidate.enabled) : true,
        tools: Array.isArray(candidate.tools) ? candidate.tools : [],
        status: 'unavailable',
        createdAt: candidate.createdAt || nowIso,
        updatedAt: nowIso
      })

      nextPlugins.push(cleanRecord)
      existingIds.add(id)
      importedCount++

      if (secretVault.getMissingSecretKeys(cleanRecord).length > 0) {
        pluginsNeedingSecrets.push(id)
      }
    }

    this.writeStore(nextPlugins)
    return {
      ok: true,
      importedCount,
      skippedCount,
      pluginsNeedingSecrets,
      plugins: nextPlugins
    }
  }

  cleanupAgentReference(agentId: string): number {
    if (!agentId) return 0
    const store = this.readStore()
    let modified = 0
    const nowIso = new Date().toISOString()

    const nextPlugins = store.plugins.map((plugin) => {
      if (
        plugin.availability?.scope !== 'agents' ||
        !Array.isArray(plugin.availability.agentIds) ||
        !plugin.availability.agentIds.includes(agentId)
      ) {
        return plugin
      }
      modified++
      return {
        ...plugin,
        availability: {
          ...plugin.availability,
          agentIds: plugin.availability.agentIds.filter((id) => id !== agentId)
        },
        updatedAt: nowIso
      }
    })

    if (modified > 0) {
      this.writeStore(nextPlugins)
    }
    return modified
  }

  cleanupProjectReference(projectId: string): number {
    if (!projectId) return 0
    const store = this.readStore()
    let modified = 0
    const nowIso = new Date().toISOString()

    const nextPlugins = store.plugins.map((plugin) => {
      if (plugin.availability?.scope !== 'project' || plugin.availability.projectId !== projectId) {
        return plugin
      }
      modified++
      return {
        ...plugin,
        availability: { scope: 'all' as const },
        updatedAt: nowIso
      }
    })

    if (modified > 0) {
      this.writeStore(nextPlugins)
    }
    return modified
  }
}

export const pluginStorage = new PluginStorage()
