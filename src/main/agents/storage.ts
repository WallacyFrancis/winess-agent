import fs from 'fs'
import path from 'path'
import {
  AgentEffort,
  AgentExecutionMode,
  AgentProfile,
  AgentRoutine,
  AgentRunRecord,
  AgentToolId
} from '../../renderer/src/types'
import { validateAgentVaultEnvList } from '../../shared/vault'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import { resolveFallbackAgentId } from '../../shared/agents'
import { normalizeAgentPermissionsOverride } from '../../shared/settings'

export const AGENTS_PATH = path.join(WINESS_DIR, 'agents.json')
export const AGENT_RUNS_DIR = path.join(WINESS_DIR, 'agent-runs')
export const MAX_RUN_OUTPUT_CHARS = 256 * 1024 // 262,144 chars (256 KB)
export const MAX_RUNS_PER_AGENT = 200
export const TRUNCATION_MARKER = '\n...[saída truncada pelo limite de 256 KB]...\n'

export interface AgentsStoreFile {
  version: 1
  updatedAt: string
  agents: AgentProfile[]
}

const DEFAULT_TOOLS: AgentToolId[] = ['read_files', 'write_files', 'terminal', 'git']

export function truncateRunOutput(rawOutput: string): {
  output: string
  outputTruncated: boolean
} {
  if (!rawOutput || rawOutput.length <= MAX_RUN_OUTPUT_CHARS) {
    return { output: rawOutput || '', outputTruncated: false }
  }
  const budget = MAX_RUN_OUTPUT_CHARS - TRUNCATION_MARKER.length
  const headLen = Math.floor(budget * 0.35)
  const tailLen = budget - headLen
  const truncated =
    rawOutput.slice(0, headLen) + TRUNCATION_MARKER + rawOutput.slice(rawOutput.length - tailLen)
  return {
    output: truncated,
    outputTruncated: true
  }
}

function sanitizeRunRecord(record: AgentRunRecord): AgentRunRecord {
  const { output, outputTruncated } = truncateRunOutput(record.output || '')
  const next: AgentRunRecord = {
    ...record,
    output
  }
  if (outputTruncated || record.outputTruncated) {
    next.outputTruncated = true
  }
  if (next.status === 'skipped_running') {
    delete next.finishedAt
    delete next.durationMs
  }
  return next
}

export class AgentStorage {
  ensureDirs(): void {
    storageManager.ensureDir()
    if (!fs.existsSync(AGENT_RUNS_DIR)) {
      fs.mkdirSync(AGENT_RUNS_DIR, { recursive: true })
    }
  }

  /** Remove o histórico de execuções (agent-runs/*.jsonl); agents.json permanece. */
  clearAllRuns(): void {
    let stat: fs.Stats
    try {
      stat = fs.lstatSync(AGENT_RUNS_DIR)
    } catch {
      return
    }
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(AGENT_RUNS_DIR)
      return
    }
    for (const entry of fs.readdirSync(AGENT_RUNS_DIR, { withFileTypes: true })) {
      if (entry.name.endsWith('.jsonl') && !entry.isDirectory()) {
        fs.unlinkSync(path.join(AGENT_RUNS_DIR, entry.name))
      }
    }
  }

  private readAgentsStore(): AgentsStoreFile {
    this.ensureDirs()
    const nowIso = new Date().toISOString()
    if (!fs.existsSync(AGENTS_PATH)) {
      return { version: 1, updatedAt: nowIso, agents: [] }
    }
    try {
      const raw = fs.readFileSync(AGENTS_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as AgentsStoreFile
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.agents)
      ) {
        throw new Error('Malformed agents.json structure')
      }
      return {
        version: 1,
        updatedAt: parsed.updatedAt || nowIso,
        agents: parsed.agents
      }
    } catch (err) {
      console.error('[Winess AgentStorage] Failed to read agents.json, archiving corrupt file:', err)
      try {
        const corruptPath = `${AGENTS_PATH}.corrupt-${Date.now()}`
        fs.renameSync(AGENTS_PATH, corruptPath)
      } catch (renameErr) {
        console.error('[Winess AgentStorage] Failed to rename corrupt agents.json:', renameErr)
      }
      return { version: 1, updatedAt: nowIso, agents: [] }
    }
  }

  private writeAgentsStore(agents: AgentProfile[]): AgentsStoreFile {
    this.ensureDirs()
    const store: AgentsStoreFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      agents
    }
    writeJsonAtomic(AGENTS_PATH, store)
    return store
  }

  listAgents(): AgentProfile[] {
    return this.readAgentsStore().agents
  }

  getAgent(agentId: string): AgentProfile | null {
    if (!agentId) return null
    const agents = this.listAgents()
    return agents.find((a) => a.id === agentId) || null
  }

  saveAllAgents(agents: AgentProfile[]): AgentProfile[] {
    return this.writeAgentsStore(agents).agents
  }

  saveAgent(
    input: Partial<AgentProfile> & { id?: string },
    computeNextRunAtFn?: (routine: AgentRoutine, fromDate?: Date) => string
  ): AgentProfile {
    const store = this.readAgentsStore()
    const nowIso = new Date().toISOString()
    const existingIndex = input.id ? store.agents.findIndex((a) => a.id === input.id) : -1
    const existing = existingIndex >= 0 ? store.agents[existingIndex] : null

    const id =
      existing?.id ||
      input.id ||
      `agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

    let routine: AgentRoutine | null =
      input.routine !== undefined ? input.routine : existing?.routine ?? null

    if (routine) {
      routine = {
        enabled: Boolean(routine.enabled),
        frequency: routine.frequency || 'daily',
        intervalValue:
          routine.frequency === 'interval'
            ? Math.max(1, Number(routine.intervalValue) || 1)
            : routine.intervalValue,
        intervalUnit:
          routine.frequency === 'interval'
            ? routine.intervalUnit || 'minutes'
            : routine.intervalUnit,
        timeOfDay: routine.timeOfDay || '09:00',
        weekday:
          routine.frequency === 'weekly'
            ? typeof routine.weekday === 'number'
              ? routine.weekday
              : 1
            : routine.weekday,
        missedPolicy: routine.missedPolicy === 'skip' ? 'skip' : 'run-on-open',
        prompt: routine.prompt ?? '',
        lastRunAt: routine.lastRunAt ?? existing?.routine?.lastRunAt,
        nextRunAt: routine.nextRunAt
      }

      if (routine.enabled && computeNextRunAtFn) {
        routine.nextRunAt = computeNextRunAtFn(routine, new Date())
      }
    }

    const mode: AgentExecutionMode =
      input.mode === 'manual' || input.mode === 'auto'
        ? input.mode
        : existing?.mode || 'auto'

    const effort: AgentEffort =
      input.effort === 'low' || input.effort === 'medium' || input.effort === 'high'
        ? input.effort
        : existing?.effort || 'medium'

    const vaultEnv =
      input.vaultEnv !== undefined
        ? validateAgentVaultEnvList(input.vaultEnv)
        : existing?.vaultEnv

    const profile: AgentProfile = {
      id,
      name: (input.name ?? existing?.name ?? 'Novo agente').trim() || 'Novo agente',
      emoji: (input.emoji ?? existing?.emoji ?? '🤖').trim() || '🤖',
      description:
        input.description !== undefined
          ? input.description.trim() || undefined
          : existing?.description,
      cliId: input.cliId || existing?.cliId || resolveFallbackAgentId(storageManager.getConfig()),
      modelId: (input.modelId ?? existing?.modelId ?? 'default').trim() || 'default',
      modelLabel:
        input.modelLabel !== undefined ? input.modelLabel : existing?.modelLabel,
      mode,
      effort,
      scopeProjectId:
        input.scopeProjectId !== undefined
          ? input.scopeProjectId
          : existing?.scopeProjectId ?? null,
      tools: Array.isArray(input.tools)
        ? input.tools
        : existing?.tools || [...DEFAULT_TOOLS],
      pluginIds: Array.isArray(input.pluginIds)
        ? Array.from(
            new Set(input.pluginIds.filter((pid) => typeof pid === 'string' && pid.trim().length > 0))
          )
        : existing?.pluginIds,
      ...(vaultEnv && vaultEnv.length > 0 ? { vaultEnv } : {}),
      instructions: input.instructions ?? existing?.instructions ?? '',
      knowledge: Array.isArray(input.knowledge)
        ? input.knowledge
        : existing?.knowledge || [],
      routine,
      createdAt: existing?.createdAt || input.createdAt || nowIso,
      updatedAt: nowIso
    }

    // undefined preserva o override existente; null/vazio remove (herda o global).
    const permissionsOverride =
      input.permissions === undefined
        ? normalizeAgentPermissionsOverride(existing?.permissions)
        : normalizeAgentPermissionsOverride(input.permissions)
    if (permissionsOverride) {
      profile.permissions = permissionsOverride
    }

    const nextAgents = [...store.agents]
    if (existingIndex >= 0) {
      nextAgents[existingIndex] = profile
    } else {
      nextAgents.push(profile)
    }

    this.writeAgentsStore(nextAgents)
    return profile
  }

  deleteAgent(agentId: string): boolean {
    const store = this.readAgentsStore()
    const filtered = store.agents.filter((a) => a.id !== agentId)
    const existed = filtered.length !== store.agents.length
    this.writeAgentsStore(filtered)

    const runFilePath = this.getRunFilePath(agentId)
    if (fs.existsSync(runFilePath)) {
      try {
        fs.unlinkSync(runFilePath)
      } catch (err) {
        console.warn(`[Winess AgentStorage] Failed to delete run file ${runFilePath}:`, err)
      }
    }

    // Remove exclusive agent sessions (not linked to a Kanban card)
    try {
      const sessions = storageManager.getSessions()
      const remainingSessions = sessions.filter(
        (s) => !(s.agentProfileId === agentId && !s.kanbanCardId)
      )
      if (remainingSessions.length !== sessions.length) {
        storageManager.saveSessions(remainingSessions)
      }
    } catch (err) {
      console.warn('[Winess AgentStorage] Failed to clean up agent sessions:', err)
    }

    return existed
  }

  getRunFilePath(agentId: string): string {
    const safeId = path.basename(agentId)
    return path.join(AGENT_RUNS_DIR, `${safeId}.jsonl`)
  }

  private readRunRecordsChronological(agentId: string): AgentRunRecord[] {
    this.ensureDirs()
    const filePath = this.getRunFilePath(agentId)
    if (!fs.existsSync(filePath)) {
      return []
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf-8')
      const lines = raw.split(/\r?\n/)
      const records: AgentRunRecord[] = []
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim()
        if (!line) continue
        try {
          const parsed = JSON.parse(line) as AgentRunRecord
          if (parsed && typeof parsed === 'object' && parsed.id && parsed.agentId) {
            records.push(parsed)
          } else {
            console.warn(
              `[Winess AgentStorage] Ignoring malformed JSONL line ${i + 1} in ${filePath}`
            )
          }
        } catch (parseErr) {
          console.warn(
            `[Winess AgentStorage] Ignoring corrupt JSONL line ${i + 1} in ${filePath}:`,
            parseErr
          )
        }
      }
      return records
    } catch (err) {
      console.error(`[Winess AgentStorage] Failed to read runs from ${filePath}:`, err)
      return []
    }
  }

  private writeRunRecordsAtomic(agentId: string, chronologicalRecords: AgentRunRecord[]): void {
    this.ensureDirs()
    const filePath = this.getRunFilePath(agentId)
    const tmpPath = `${filePath}.tmp`

    // Sort chronologically ascending by startedAt and rotate to keep at most MAX_RUNS_PER_AGENT
    const sorted = [...chronologicalRecords].sort(
      (a, b) => Date.parse(a.startedAt || '') - Date.parse(b.startedAt || '')
    )
    const rotated =
      sorted.length > MAX_RUNS_PER_AGENT
        ? sorted.slice(sorted.length - MAX_RUNS_PER_AGENT)
        : sorted

    const payload =
      rotated.map((r) => JSON.stringify(sanitizeRunRecord(r))).join('\n') +
      (rotated.length > 0 ? '\n' : '')

    fs.writeFileSync(tmpPath, payload, 'utf-8')
    fs.renameSync(tmpPath, filePath)
  }

  /**
   * Lists run records for an agent ordered from most recent to oldest.
   */
  listRuns(agentId: string, limit?: number): AgentRunRecord[] {
    const records = this.readRunRecordsChronological(agentId)
    const descending = [...records].sort(
      (a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || '')
    )
    if (typeof limit === 'number' && limit > 0) {
      return descending.slice(0, limit)
    }
    return descending
  }

  getRun(agentId: string, runId: string): AgentRunRecord | null {
    const records = this.readRunRecordsChronological(agentId)
    return records.find((r) => r.id === runId) || null
  }

  upsertRun(record: AgentRunRecord): AgentRunRecord {
    const sanitized = sanitizeRunRecord(record)
    const records = this.readRunRecordsChronological(record.agentId)
    const idx = records.findIndex((r) => r.id === sanitized.id)
    if (idx >= 0) {
      records[idx] = sanitized
    } else {
      records.push(sanitized)
    }
    this.writeRunRecordsAtomic(record.agentId, records)
    return sanitized
  }

  updateRun(
    agentId: string,
    runId: string,
    updater: (prev: AgentRunRecord) => AgentRunRecord
  ): AgentRunRecord | null {
    const records = this.readRunRecordsChronological(agentId)
    const idx = records.findIndex((r) => r.id === runId)
    if (idx < 0) return null
    const updated = sanitizeRunRecord(updater(records[idx]))
    records[idx] = updated
    this.writeRunRecordsAtomic(agentId, records)
    return updated
  }

  /**
   * Startup recovery: converts any orphan 'running' records across all *.jsonl files to 'interrupted'.
   */
  reconcileOrphanRunningRuns(nowIso = new Date().toISOString()): AgentRunRecord[] {
    this.ensureDirs()
    const recovered: AgentRunRecord[] = []
    if (!fs.existsSync(AGENT_RUNS_DIR)) return recovered

    let files: string[] = []
    try {
      files = fs.readdirSync(AGENT_RUNS_DIR).filter((f) => f.endsWith('.jsonl'))
    } catch {
      return recovered
    }

    for (const file of files) {
      const agentId = file.slice(0, -'.jsonl'.length)
      const records = this.readRunRecordsChronological(agentId)
      let changed = false

      const nextRecords = records.map((run) => {
        if (run.status !== 'running') return run
        changed = true
        const startedMs = Date.parse(run.startedAt)
        const nowMs = Date.parse(nowIso)
        const durationMs =
          !Number.isNaN(startedMs) && !Number.isNaN(nowMs)
            ? Math.max(0, nowMs - startedMs)
            : undefined
        const interruptedRun: AgentRunRecord = {
          ...run,
          status: 'interrupted',
          finishedAt: nowIso,
          durationMs,
          summary: 'Interrompido ao fechar o app.',
          error: 'Interrompido ao fechar o app.'
        }
        recovered.push(interruptedRun)
        return interruptedRun
      })

      if (changed) {
        this.writeRunRecordsAtomic(agentId, nextRecords)
      }
    }

    return recovered
  }
}

export const agentStorage = new AgentStorage()
