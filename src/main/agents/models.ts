import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  AgentId,
  AgentInfo,
  CliModelOption,
  CliModelsCacheEntry,
  CliModelsCacheMap
} from '../../renderer/src/types'
import { getEnhancedPathEnv, scanLocalAgents } from '../scanner'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import { isRetiredProvider } from '../../shared/agents'

export const MODELS_CACHE_PATH = path.join(WINESS_DIR, 'models-cache.json')
export const MODELS_CACHE_TTL_MS = 15 * 60 * 1000 // 15 minutes

export interface ModelsCacheFile {
  version: 1
  updatedAt: string
  entries: CliModelsCacheMap
}

const ANSI_ESCAPE_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g

const MODEL_UNAVAILABLE_PATTERNS: RegExp[] = [
  /model.*not\s+found/i,
  /unknown\s+model/i,
  /invalid\s+model/i,
  /unsupported\s+model/i,
  /model.*not\s+available/i,
  /modelo\s+indispon[ií]vel/i,
  /does\s+not\s+exist.*model/i,
  /no\s+such\s+model/i,
  /issue\s+with\s+the\s+selected\s+model/i
]

export function isModelUnavailableOutput(text: string): boolean {
  if (!text) return false
  return MODEL_UNAVAILABLE_PATTERNS.some((re) => re.test(text))
}

export function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_REGEX, '').replace(/\r/g, '')
}

export function parseCliModelsStdout(stdout: string): CliModelOption[] {
  const cleaned = stripAnsi(stdout || '').trim()
  if (!cleaned) return []

  // Check if output is a JSON array
  if (cleaned.startsWith('[')) {
    try {
      const parsed = JSON.parse(cleaned)
      if (Array.isArray(parsed)) {
        const items: CliModelOption[] = []
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) {
            items.push({ id: item.trim(), label: item.trim() })
          } else if (item && typeof item === 'object') {
            const id = String(item.id || item.slug || item.name || '').trim()
            const label = String(item.label || item.display_name || item.name || id).trim()
            if (id) {
              items.push({
                id,
                label: label || id,
                description: typeof item.description === 'string' ? item.description : undefined
              })
            }
          }
        }
        if (items.length > 0) return items
      }
    } catch {
      // fall through to line parser
    }
  }

  const lines = cleaned.split('\n')
  const models: CliModelOption[] = []
  const seen = new Set<string>()

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    // Ignore obvious decorative or header lines
    if (
      line.startsWith('---') ||
      line.startsWith('===') ||
      line.toLowerCase().startsWith('usage:') ||
      line.toLowerCase().startsWith('error:')
    ) {
      continue
    }

    let id = ''
    let label = ''

    if (line.includes('\t')) {
      const parts = line.split('\t')
      id = (parts[0] || '').trim()
      label = (parts.slice(1).join(' ').trim() || id).trim()
    } else {
      const match = line.match(/^(\S+)\s{2,}(.+)$/)
      if (match) {
        id = match[1].trim()
        label = match[2].trim()
      }
    }

    if (id && !seen.has(id) && id.toLowerCase() !== 'id' && id.toLowerCase() !== 'model') {
      seen.add(id)
      models.push({
        id,
        label: label || id
      })
    }
  }

  return models
}

export function parseCodexModelsCacheFile(filePath?: string): {
  source: 'codex-cache' | 'none'
  models: CliModelOption[]
} {
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
  const targetPath = filePath || path.join(codexHome, 'models_cache.json')
  if (!fs.existsSync(targetPath)) {
    return { source: 'none', models: [] }
  }

  try {
    const raw = fs.readFileSync(targetPath, 'utf-8')
    const parsed = JSON.parse(raw) as {
      models?: Array<{
        slug?: string
        display_name?: string
        description?: string
        visibility?: string
        supported_in_api?: boolean
      }>
    }
    if (!parsed || !Array.isArray(parsed.models)) {
      return { source: 'none', models: [] }
    }

    const models: CliModelOption[] = []
    const seen = new Set<string>()

    for (const m of parsed.models) {
      if (!m || typeof m !== 'object') continue
      if (m.visibility !== 'list') continue
      if (m.supported_in_api === false) continue
      const slug = (m.slug || '').trim()
      if (!slug || seen.has(slug)) continue
      seen.add(slug)
      models.push({
        id: slug,
        label: (m.display_name || slug).trim(),
        description: typeof m.description === 'string' ? m.description.trim() : undefined
      })
    }

    return {
      source: models.length > 0 ? 'codex-cache' : 'none',
      models
    }
  } catch (err) {
    console.warn('[Winess ModelDiscovery] Failed to parse Codex models_cache.json:', err)
    return { source: 'none', models: [] }
  }
}

export function parseClaudeModelsCacheFile(cacheDirOrFile?: string): {
  source: 'claude-cache' | 'none'
  models: CliModelOption[]
} {
  const claudeConfigDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const targetPath = cacheDirOrFile || path.join(claudeConfigDir, 'cache', 'model-catalog')
  if (!fs.existsSync(targetPath)) {
    return { source: 'none', models: [] }
  }

  try {
    const stat = fs.statSync(targetPath)
    let candidateFiles: string[] = []

    if (stat.isFile()) {
      candidateFiles = [targetPath]
    } else if (stat.isDirectory()) {
      const entries = fs.readdirSync(targetPath)
      const withMtime: Array<{ filePath: string; mtimeMs: number }> = []
      for (const name of entries) {
        if (!name.endsWith('-cc.json') || name.endsWith('.badges.json')) {
          continue
        }
        const fullPath = path.join(targetPath, name)
        try {
          const entryStat = fs.statSync(fullPath)
          if (entryStat.isFile()) {
            withMtime.push({ filePath: fullPath, mtimeMs: entryStat.mtimeMs })
          }
        } catch {
          // ignore unreadable entry
        }
      }
      withMtime.sort((a, b) => b.mtimeMs - a.mtimeMs)
      candidateFiles = withMtime.map((item) => item.filePath)
    }

    for (const filePath of candidateFiles) {
      try {
        const raw = fs.readFileSync(filePath, 'utf-8')
        const parsed = JSON.parse(raw) as {
          catalog?: {
            config?: {
              models?: Array<{
                id?: string
                name?: string
                short_name?: string
                description?: string
              }>
            }
          }
        }
        const catalogModels = parsed?.catalog?.config?.models
        if (!Array.isArray(catalogModels)) {
          continue
        }

        const models: CliModelOption[] = []
        const seen = new Set<string>()
        for (const m of catalogModels) {
          if (!m || typeof m !== 'object') continue
          const id = typeof m.id === 'string' ? m.id.trim() : ''
          if (!id || seen.has(id)) continue
          seen.add(id)
          const labelSource =
            (typeof m.name === 'string' && m.name.trim()) ||
            (typeof m.short_name === 'string' && m.short_name.trim()) ||
            id
          const description =
            typeof m.description === 'string' && m.description.trim()
              ? m.description.trim()
              : undefined
          models.push({
            id,
            label: labelSource.trim(),
            description
          })
        }

        return {
          source: models.length > 0 ? 'claude-cache' : 'none',
          models
        }
      } catch {
        // try next candidate file if JSON parsing fails
      }
    }

    return { source: 'none', models: [] }
  } catch (err) {
    console.warn('[Winess ModelDiscovery] Failed to parse Claude model-catalog:', err)
    return { source: 'none', models: [] }
  }
}

export class ModelDiscoveryService {
  private inFlightByAgent = new Map<AgentId, Promise<CliModelsCacheEntry>>()
  private inFlightAll: Promise<CliModelsCacheMap> | null = null
  // Incrementado a cada limpeza para que descobertas em andamento não regravem o cache apagado.
  private cacheGeneration = 0

  clearCache(): void {
    this.cacheGeneration += 1
    this.inFlightByAgent.clear()
    this.inFlightAll = null
    fs.rmSync(MODELS_CACHE_PATH, { force: true })
  }

  private readCacheFile(): ModelsCacheFile {
    storageManager.ensureDir()
    const nowIso = new Date().toISOString()
    if (!fs.existsSync(MODELS_CACHE_PATH)) {
      return { version: 1, updatedAt: nowIso, entries: {} }
    }
    try {
      const raw = fs.readFileSync(MODELS_CACHE_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as ModelsCacheFile
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !parsed.entries ||
        typeof parsed.entries !== 'object'
      ) {
        return { version: 1, updatedAt: nowIso, entries: {} }
      }
      return parsed
    } catch {
      return { version: 1, updatedAt: nowIso, entries: {} }
    }
  }

  private writeCacheFile(entries: CliModelsCacheMap): ModelsCacheFile {
    storageManager.ensureDir()
    const store: ModelsCacheFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      entries
    }
    writeJsonAtomic(MODELS_CACHE_PATH, store)
    return store
  }

  getCachedEntries(): CliModelsCacheMap {
    return this.readCacheFile().entries
  }

  private isEntryExpired(entry?: CliModelsCacheEntry): boolean {
    if (!entry || !entry.fetchedAt) return true
    const fetchedMs = Date.parse(entry.fetchedAt)
    if (Number.isNaN(fetchedMs)) return true
    return Date.now() - fetchedMs > MODELS_CACHE_TTL_MS
  }

  private execModelsSubcommand(
    executablePath: string,
    timeoutMs: number
  ): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
    const enhancedPath = getEnhancedPathEnv()
    return new Promise((resolve) => {
      execFile(
        executablePath,
        ['models'],
        {
          timeout: timeoutMs,
          env: {
            ...process.env,
            PATH: enhancedPath,
            CI: 'true',
            TERM: 'dumb',
            FORCE_COLOR: '0',
            NO_COLOR: '1'
          }
        },
        (error, stdout, stderr) => {
          if (error) {
            resolve({
              ok: false,
              stdout: stdout || '',
              stderr: stderr || '',
              error: error.message
            })
            return
          }
          resolve({
            ok: true,
            stdout: stdout || '',
            stderr: stderr || ''
          })
        }
      )
    })
  }

  private async discoverForAgentInternal(
    agentId: AgentId,
    agentInfo?: AgentInfo
  ): Promise<CliModelsCacheEntry> {
    const nowIso = new Date().toISOString()

    if (isRetiredProvider(agentId)) {
      return {
        agentId,
        fetchedAt: nowIso,
        source: 'none',
        models: []
      }
    }

    if (agentId === 'codex') {
      const codexRes = parseCodexModelsCacheFile()
      if (codexRes.models.length > 0) {
        return {
          agentId: 'codex',
          fetchedAt: nowIso,
          source: 'codex-cache',
          models: codexRes.models
        }
      }
      return {
        agentId: 'codex',
        fetchedAt: nowIso,
        source: 'none',
        models: []
      }
    }

    let resolvedPath = agentInfo?.resolvedPath || null
    let available = agentInfo?.available ?? false

    if (!agentInfo) {
      const config = storageManager.getConfig()
      const scanned = await scanLocalAgents(config?.enabledAgents)
      const found = scanned.find((a) => a.id === agentId)
      resolvedPath = found?.resolvedPath || null
      available = Boolean(found?.available)
    }

    if (!available || !resolvedPath) {
      return {
        agentId,
        fetchedAt: nowIso,
        source: 'none',
        models: []
      }
    }

    if (agentId === 'claude') {
      const claudeRes = parseClaudeModelsCacheFile()
      return {
        agentId: 'claude',
        fetchedAt: nowIso,
        source: claudeRes.source,
        models: claudeRes.models
      }
    }

    const baseName = path.basename(resolvedPath).toLowerCase()

    // Guard for Cursor desktop IDE binary (/usr/bin/cursor) vs headless CLI (cursor-agent / agent)
    if (agentId === 'cursor') {
      if (baseName !== 'cursor-agent' && baseName !== 'agent') {
        return {
          agentId,
          fetchedAt: nowIso,
          source: 'none',
          models: []
        }
      }
    }

    const timeoutMs = agentId === 'antigravity' ? 10000 : 5000
    const res = await this.execModelsSubcommand(resolvedPath, timeoutMs)

    if (!res.ok) {
      if (agentId === 'antigravity') {
        // Still try parsing stdout if partial lines were emitted before non-zero exit
        const fallbackModels = parseCliModelsStdout(res.stdout)
        if (fallbackModels.length > 0) {
          return {
            agentId,
            fetchedAt: nowIso,
            source: 'cli',
            models: fallbackModels
          }
        }
        return {
          agentId,
          fetchedAt: nowIso,
          source: 'error',
          models: [],
          error: res.error || 'Falha ao consultar agy models'
        }
      }
      return {
        agentId,
        fetchedAt: nowIso,
        source: 'none',
        models: []
      }
    }

    const parsedModels = parseCliModelsStdout(res.stdout)
    return {
      agentId,
      fetchedAt: nowIso,
      source: parsedModels.length > 0 || agentId === 'antigravity' ? 'cli' : 'none',
      models: parsedModels
    }
  }

  private async discoverSingleAgent(
    agentId: AgentId,
    agentInfo?: AgentInfo
  ): Promise<CliModelsCacheEntry> {
    const existingPromise = this.inFlightByAgent.get(agentId)
    if (existingPromise) {
      return existingPromise
    }

    const promise = this.discoverForAgentInternal(agentId, agentInfo).finally(() => {
      this.inFlightByAgent.delete(agentId)
    })
    this.inFlightByAgent.set(agentId, promise)
    return promise
  }

  async getAllModels(): Promise<CliModelsCacheMap> {
    const generation = this.cacheGeneration
    const cacheFile = this.readCacheFile()
    const entries: CliModelsCacheMap = { ...cacheFile.entries }

    const config = storageManager.getConfig()
    const scanned = await scanLocalAgents(config?.enabledAgents)
    const agentsToRefresh = scanned.filter((a) => {
      if (!a.available && a.id !== 'codex') return false
      const existing = entries[a.id]
      return !existing || this.isEntryExpired(existing)
    })

    if (agentsToRefresh.length === 0) {
      return entries
    }

    let changed = false
    await Promise.all(
      agentsToRefresh.map(async (agentInfo) => {
        const prev = entries[agentInfo.id]
        const fresh = await this.discoverSingleAgent(agentInfo.id, agentInfo)
        if (fresh.source === 'error' && prev && prev.models.length > 0) {
          entries[agentInfo.id] = {
            ...prev,
            fetchedAt: fresh.fetchedAt,
            error: fresh.error
          }
        } else {
          entries[agentInfo.id] = fresh
        }
        changed = true
      })
    )

    if (changed && generation === this.cacheGeneration) {
      this.writeCacheFile(entries)
    }

    return entries
  }

  async refreshModels(agentId?: AgentId): Promise<CliModelsCacheMap> {
    if (!agentId && this.inFlightAll) {
      return this.inFlightAll
    }

    const runRefresh = async (): Promise<CliModelsCacheMap> => {
      const generation = this.cacheGeneration
      const cacheFile = this.readCacheFile()
      const entries: CliModelsCacheMap = { ...cacheFile.entries }
      const config = storageManager.getConfig()
      const scanned = await scanLocalAgents(config?.enabledAgents)

      const targets: AgentInfo[] = agentId
        ? [
            scanned.find((a) => a.id === agentId) || {
              id: agentId,
              name: agentId,
              command: agentId,
              resolvedPath: null,
              available: false,
              version: null,
              description: '',
              enabled: false,
              quotaStatus: 'unavailable'
            }
          ]
        : scanned

      await Promise.all(
        targets.map(async (info) => {
          const prev = entries[info.id]
          const fresh = await this.discoverSingleAgent(info.id, info)
          if (fresh.source === 'error' && prev && prev.models.length > 0) {
            entries[info.id] = {
              ...prev,
              fetchedAt: fresh.fetchedAt,
              error: fresh.error
            }
          } else {
            entries[info.id] = fresh
          }
        })
      )

      if (generation === this.cacheGeneration) {
        this.writeCacheFile(entries)
      }
      return entries
    }

    if (!agentId) {
      this.inFlightAll = runRefresh().finally(() => {
        this.inFlightAll = null
      })
      return this.inFlightAll
    }

    return runRefresh()
  }

  /**
   * Validates if a specific modelId is available for the given CLI agent.
   * Implements Section 6.4 strict "Modelo indisponível" policy without fallback.
   */
  async validateModelForAgent(
    agentId: AgentId,
    modelId?: string,
    options?: { refreshIfMissing?: boolean }
  ): Promise<{
    valid: boolean
    error?: string
    resolvedLabel: string
  }> {
    if (!modelId || modelId === 'default') {
      return {
        valid: true,
        resolvedLabel: 'Padrão da CLI'
      }
    }

    const cache = this.readCacheFile().entries
    let entry = cache[agentId]
    if (!entry && options?.refreshIfMissing !== false) {
      const updated = await this.refreshModels(agentId)
      entry = updated[agentId]
    }

    if (
      entry &&
      (entry.source === 'cli' ||
        entry.source === 'codex-cache' ||
        entry.source === 'claude-cache') &&
      entry.models.length > 0
    ) {
      const match = entry.models.find((m) => m.id === modelId)
      if (!match) {
        return {
          valid: false,
          error: `Modelo indisponível: ${modelId}`,
          resolvedLabel: modelId
        }
      }
      return {
        valid: true,
        resolvedLabel: match.label || match.id
      }
    }

    return {
      valid: true,
      resolvedLabel: modelId
    }
  }
}

export const modelDiscoveryService = new ModelDiscoveryService()
