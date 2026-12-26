import fs from 'fs'
import {
  ActiveUsageExecution,
  UsageByAgentItem,
  UsageByProjectItem,
  UsageDashboardData,
  UsageDashboardFilter,
  UsageGranularity,
  UsageHistoryItem,
  UsageLimitByCliItem,
  UsageLimitEvent,
  UsageOrigin,
  UsageRecord,
  UsageTimeSeriesBucket,
  UsageTopModelItem
} from '../../renderer/src/types/usage'
import {
  getModelPrice,
  getPricingTable,
  ModelPriceEntry,
  PricingTable
} from './pricing'
import { USAGE_LIMITS_PATH, USAGE_LOG_PATH, usageStore } from './store'

const NO_PROJECT_LABEL = 'Sem projeto'
const UNKNOWN_MODEL_LABEL = 'Não informado'
const DEFAULT_KNOWN_CLIS = ['codex', 'cursor', 'antigravity'] as const
const MS_PER_DAY = 86_400_000

interface ParsedUsageEntry {
  record: UsageRecord
  startedAtMs: number
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  effectiveTotalTokens: number | null
  costUsd: number | null
  projectLabel: string
  isProjectNone: boolean
  agentOrChat: string
}

interface CachedUsageFile {
  size: number
  mtimeMs: number
  entries: ParsedUsageEntry[]
  allClis: string[]
  allProjects: string[]
  projectNameToIds: Map<string, Set<string>>
}

interface ParsedLimitEntry {
  event: UsageLimitEvent
  timestampMs: number
}

interface CachedLimitsFile {
  size: number
  mtimeMs: number
  entries: ParsedLimitEntry[]
  allClis: string[]
}

export interface AggregatorOptions {
  usageFilePath?: string
  limitsFilePath?: string
  now?: Date
  activeExecutions?: ActiveUsageExecution[]
}

const usageFileCache = new Map<string, CachedUsageFile>()
const limitsFileCache = new Map<string, CachedLimitsFile>()

let cachedPricingSnapshot: PricingTable | null = null

function getCachedPricingTable(): PricingTable {
  if (!cachedPricingSnapshot) {
    cachedPricingSnapshot = getPricingTable()
  }
  return cachedPricingSnapshot
}

function isValidUsageRecord(obj: unknown): obj is UsageRecord {
  if (!obj || typeof obj !== 'object') return false
  const rec = obj as Record<string, unknown>
  return (
    typeof rec.id === 'string' &&
    typeof rec.cli === 'string' &&
    typeof rec.origin === 'string' &&
    typeof rec.status === 'string' &&
    typeof rec.quality === 'string' &&
    typeof rec.startedAt === 'string'
  )
}

function isValidLimitEvent(obj: unknown): obj is UsageLimitEvent {
  if (!obj || typeof obj !== 'object') return false
  const rec = obj as Record<string, unknown>
  return (
    typeof rec.id === 'string' &&
    typeof rec.cli === 'string' &&
    typeof rec.timestamp === 'string' &&
    typeof rec.message === 'string'
  )
}

function toFiniteNonNeg(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return value
}

function resolveAgentOrChatLabel(
  origin: UsageOrigin,
  agentProfileName?: string | null
): string {
  const trimmed = agentProfileName?.trim()
  if (trimmed) return trimmed
  switch (origin) {
    case 'kanban':
      return 'Kanban'
    case 'rotina':
      return 'Rotina'
    case 'agente':
      return 'Agente'
    case 'chat':
    default:
      return 'Chat'
  }
}

function resolveProjectInfo(projectName?: string | null): {
  label: string
  isNone: boolean
} {
  const trimmed = projectName?.trim()
  if (!trimmed) {
    return { label: NO_PROJECT_LABEL, isNone: true }
  }
  return { label: trimmed, isNone: false }
}

function computeFastCostUsd(
  model: string | null | undefined,
  inputTokens: number | null,
  outputTokens: number | null,
  cacheReadTokens: number | null,
  priceMemo: Map<string, ModelPriceEntry | null>
): number | null {
  if (!model) return null
  if (inputTokens === null && outputTokens === null && cacheReadTokens === null) {
    return null
  }

  let entry = priceMemo.get(model)
  if (entry === undefined) {
    const match = getModelPrice(model)
    entry = match ? match.entry : null
    priceMemo.set(model, entry)
  }
  if (!entry) return null

  return (
    ((inputTokens ?? 0) / 1_000_000) * entry.inputPer1M +
    ((outputTokens ?? 0) / 1_000_000) * entry.outputPer1M +
    ((cacheReadTokens ?? 0) / 1_000_000) * entry.cacheReadPer1M
  )
}

function loadUsageFileCached(filePath: string): CachedUsageFile {
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch {
    usageFileCache.delete(filePath)
    return {
      size: 0,
      mtimeMs: 0,
      entries: [],
      allClis: [],
      allProjects: [],
      projectNameToIds: new Map()
    }
  }

  const cached = usageFileCache.get(filePath)
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached
  }

  let raw = ''
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      entries: [],
      allClis: [],
      allProjects: [],
      projectNameToIds: new Map()
    }
  }

  const entries: ParsedUsageEntry[] = []
  const cliSet = new Set<string>()
  const projectSet = new Set<string>()
  const projectNameToIds = new Map<string, Set<string>>()
  const priceMemo = new Map<string, ModelPriceEntry | null>()

  const len = raw.length
  let pos = 0

  while (pos < len) {
    let end = raw.indexOf('\n', pos)
    if (end === -1) end = len

    let lineEnd = end
    if (lineEnd > pos && raw.charCodeAt(lineEnd - 1) === 13) {
      lineEnd--
    }

    if (lineEnd > pos) {
      const line = raw.slice(pos, lineEnd).trim()
      if (line.length > 0) {
        try {
          const parsed: unknown = JSON.parse(line)
          if (isValidUsageRecord(parsed)) {
            const startedAtMs = Date.parse(parsed.startedAt)
            if (!Number.isNaN(startedAtMs)) {
              const isUnreported = parsed.quality === 'nao_informado'
              const inputTokens = isUnreported ? null : toFiniteNonNeg(parsed.inputTokens)
              const outputTokens = isUnreported ? null : toFiniteNonNeg(parsed.outputTokens)
              const cacheReadTokens = isUnreported ? null : toFiniteNonNeg(parsed.cacheReadTokens)

              let effectiveTotalTokens: number | null = null
              if (!isUnreported) {
                const rawTotal = toFiniteNonNeg(parsed.totalTokens)
                if (rawTotal !== null) {
                  effectiveTotalTokens = rawTotal
                } else if (inputTokens !== null || outputTokens !== null) {
                  effectiveTotalTokens = (inputTokens ?? 0) + (outputTokens ?? 0)
                }
              }

              const costUsd = isUnreported
                ? null
                : computeFastCostUsd(
                    parsed.model,
                    inputTokens,
                    outputTokens,
                    cacheReadTokens,
                    priceMemo
                  )

              const proj = resolveProjectInfo(parsed.projectName)
              const agentOrChat = resolveAgentOrChatLabel(parsed.origin, parsed.agentProfileName)

              cliSet.add(parsed.cli)
              if (!proj.isNone) {
                projectSet.add(proj.label)
                if (parsed.projectId) {
                  let idSet = projectNameToIds.get(proj.label)
                  if (!idSet) {
                    idSet = new Set<string>()
                    projectNameToIds.set(proj.label, idSet)
                  }
                  idSet.add(parsed.projectId)
                }
              }

              entries.push({
                record: parsed,
                startedAtMs,
                inputTokens,
                outputTokens,
                cacheReadTokens,
                effectiveTotalTokens,
                costUsd,
                projectLabel: proj.label,
                isProjectNone: proj.isNone,
                agentOrChat
              })
            }
          }
        } catch {
          // Tolerant JSONL reader: ignore corrupted/truncated lines without throwing.
        }
      }
    }

    pos = end + 1
  }

  const nextCached: CachedUsageFile = {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    entries,
    allClis: Array.from(cliSet).sort(),
    allProjects: Array.from(projectSet).sort((a, b) => a.localeCompare(b)),
    projectNameToIds
  }
  usageFileCache.set(filePath, nextCached)
  return nextCached
}

function loadLimitsFileCached(filePath: string): CachedLimitsFile {
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch {
    limitsFileCache.delete(filePath)
    return {
      size: 0,
      mtimeMs: 0,
      entries: [],
      allClis: []
    }
  }

  const cached = limitsFileCache.get(filePath)
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached
  }

  let raw = ''
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      entries: [],
      allClis: []
    }
  }

  const entries: ParsedLimitEntry[] = []
  const cliSet = new Set<string>()

  const len = raw.length
  let pos = 0

  while (pos < len) {
    let end = raw.indexOf('\n', pos)
    if (end === -1) end = len

    let lineEnd = end
    if (lineEnd > pos && raw.charCodeAt(lineEnd - 1) === 13) {
      lineEnd--
    }

    if (lineEnd > pos) {
      const line = raw.slice(pos, lineEnd).trim()
      if (line.length > 0) {
        try {
          const parsed: unknown = JSON.parse(line)
          if (isValidLimitEvent(parsed)) {
            const timestampMs = Date.parse(parsed.timestamp)
            if (!Number.isNaN(timestampMs)) {
              cliSet.add(parsed.cli)
              entries.push({ event: parsed, timestampMs })
            }
          }
        } catch {
          // Tolerant JSONL reader: ignore malformed/truncated lines.
        }
      }
    }

    pos = end + 1
  }

  const nextCached: CachedLimitsFile = {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    entries,
    allClis: Array.from(cliSet).sort()
  }
  limitsFileCache.set(filePath, nextCached)
  return nextCached
}

export function clearUsageAggregatorCache(): void {
  usageFileCache.clear()
  limitsFileCache.clear()
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
}

function endOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)
}

function addLocalDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, 0, 0, 0)
}

function parseLocalYmd(ymd?: string): Date | null {
  if (!ymd || typeof ymd !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day, 0, 0, 0, 0)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

function dateIntKey(d: Date): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}

function formatYmd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDayLabel(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0')
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${day}/${m}`
}

interface ResolvedDateWindow {
  startDate: Date
  endDate: Date
  startMs: number
  endMs: number
  prevStartMs: number
  prevEndMs: number
  granularity: UsageGranularity
}

function resolveDateWindow(filter: UsageDashboardFilter, now: Date): ResolvedDateWindow {
  const todayStart = startOfLocalDay(now)

  switch (filter.period) {
    case 'today': {
      const startDate = todayStart
      const endDate = endOfLocalDay(todayStart)
      const prevDay = addLocalDays(todayStart, -1)
      return {
        startDate,
        endDate,
        startMs: startDate.getTime(),
        endMs: endDate.getTime(),
        prevStartMs: startOfLocalDay(prevDay).getTime(),
        prevEndMs: endOfLocalDay(prevDay).getTime(),
        granularity: 'hour'
      }
    }

    case '7d': {
      const startDate = addLocalDays(todayStart, -6)
      const endDate = endOfLocalDay(todayStart)
      const prevStart = addLocalDays(startDate, -7)
      const prevEnd = endOfLocalDay(addLocalDays(startDate, -1))
      return {
        startDate,
        endDate,
        startMs: startDate.getTime(),
        endMs: endDate.getTime(),
        prevStartMs: prevStart.getTime(),
        prevEndMs: prevEnd.getTime(),
        granularity: 'day'
      }
    }

    case '30d': {
      const startDate = addLocalDays(todayStart, -29)
      const endDate = endOfLocalDay(todayStart)
      const prevStart = addLocalDays(startDate, -30)
      const prevEnd = endOfLocalDay(addLocalDays(startDate, -1))
      return {
        startDate,
        endDate,
        startMs: startDate.getTime(),
        endMs: endDate.getTime(),
        prevStartMs: prevStart.getTime(),
        prevEndMs: prevEnd.getTime(),
        granularity: 'day'
      }
    }

    case 'this_month': {
      const startDate = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1, 0, 0, 0, 0)
      const endDate = endOfLocalDay(todayStart)
      const prevMonthStart = new Date(
        todayStart.getFullYear(),
        todayStart.getMonth() - 1,
        1,
        0,
        0,
        0,
        0
      )
      const lastDayPrevMonth = new Date(
        todayStart.getFullYear(),
        todayStart.getMonth(),
        0
      ).getDate()
      const prevEndDay = Math.min(todayStart.getDate(), lastDayPrevMonth)
      const prevMonthEnd = new Date(
        prevMonthStart.getFullYear(),
        prevMonthStart.getMonth(),
        prevEndDay,
        23,
        59,
        59,
        999
      )
      return {
        startDate,
        endDate,
        startMs: startDate.getTime(),
        endMs: endDate.getTime(),
        prevStartMs: prevMonthStart.getTime(),
        prevEndMs: prevMonthEnd.getTime(),
        granularity: 'day'
      }
    }

    case 'custom': {
      let startDay = parseLocalYmd(filter.customStart) ?? todayStart
      let endDay = parseLocalYmd(filter.customEnd) ?? startDay
      if (startDay.getTime() > endDay.getTime()) {
        const tmp = startDay
        startDay = endDay
        endDay = tmp
      }
      const startDate = startOfLocalDay(startDay)
      const endDate = endOfLocalDay(endDay)
      const spanDays = Math.max(
        1,
        Math.round((startOfLocalDay(endDay).getTime() - startDate.getTime()) / MS_PER_DAY) + 1
      )
      const prevStart = addLocalDays(startDate, -spanDays)
      const prevEnd = endOfLocalDay(addLocalDays(startDate, -1))
      return {
        startDate,
        endDate,
        startMs: startDate.getTime(),
        endMs: endDate.getTime(),
        prevStartMs: prevStart.getTime(),
        prevEndMs: prevEnd.getTime(),
        granularity: spanDays === 1 ? 'hour' : 'day'
      }
    }
  }
}

function matchesProjectFilter(
  projectFilter: string,
  projectLabel: string,
  isProjectNone: boolean,
  projectId?: string | null
): boolean {
  if (!projectFilter || projectFilter === 'all') return true
  if (projectFilter === '__none__') return isProjectNone
  if (isProjectNone) return false
  return projectLabel === projectFilter || (Boolean(projectId) && projectId === projectFilter)
}

function buildTimeSeriesBuckets(window: ResolvedDateWindow): {
  buckets: UsageTimeSeriesBucket[]
  dayLookup: Map<number, UsageTimeSeriesBucket> | null
} {
  if (window.granularity === 'hour') {
    const buckets: UsageTimeSeriesBucket[] = new Array(24)
    for (let h = 0; h < 24; h++) {
      const hh = String(h).padStart(2, '0')
      buckets[h] = {
        key: hh,
        label: `${hh}h`,
        total: 0,
        byCli: {}
      }
    }
    return { buckets, dayLookup: null }
  }

  const buckets: UsageTimeSeriesBucket[] = []
  const dayLookup = new Map<number, UsageTimeSeriesBucket>()
  let cursor = startOfLocalDay(window.startDate)
  const endDayStartMs = startOfLocalDay(window.endDate).getTime()

  // Safety guard against huge custom ranges (max 3660 days = ~10 years)
  let safety = 0
  while (cursor.getTime() <= endDayStartMs && safety < 3660) {
    const bucket: UsageTimeSeriesBucket = {
      key: formatYmd(cursor),
      label: formatDayLabel(cursor),
      total: 0,
      byCli: {}
    }
    buckets.push(bucket)
    dayLookup.set(dateIntKey(cursor), bucket)
    cursor = addLocalDays(cursor, 1)
    safety++
  }

  return { buckets, dayLookup }
}

interface ModelAcc {
  model: string
  tokens: number
  costUsdSum: number
  hasPricedCost: boolean
  clis: Set<string>
  executions: number
}

interface AgentAcc {
  name: string
  tokens: number
  costUsdSum: number
  hasPricedCost: boolean
  executions: number
}

interface ProjectAcc {
  project: string
  isNone: boolean
  tokens: number
  costUsdSum: number
  hasPricedCost: boolean
  executions: number
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

function mapActiveToHistoryItem(
  active: ActiveUsageExecution,
  nowMs: number,
  priceMemo: Map<string, ModelPriceEntry | null>
): UsageHistoryItem {
  const startedAtMs = Date.parse(active.startedAt)
  const durationMs = Number.isNaN(startedAtMs) ? null : Math.max(0, nowMs - startedAtMs)
  const proj = resolveProjectInfo(active.projectName)
  const inputTokens = toFiniteNonNeg(active.liveInputTokens)
  const outputTokens = toFiniteNonNeg(active.liveOutputTokens)
  const cacheReadTokens = toFiniteNonNeg(active.liveCacheReadTokens)
  const hasLiveTokens = inputTokens !== null || outputTokens !== null
  const totalTokens = hasLiveTokens ? (inputTokens ?? 0) + (outputTokens ?? 0) : null
  const costUsd = hasLiveTokens
    ? computeFastCostUsd(active.model, inputTokens, outputTokens, cacheReadTokens, priceMemo)
    : null

  return {
    id: active.id,
    startedAt: active.startedAt,
    finishedAt: null,
    durationMs,
    origin: active.origin,
    agentOrChat: resolveAgentOrChatLabel(active.origin, active.agentProfileName),
    project: proj.label,
    isProjectNone: proj.isNone,
    cli: active.cli,
    model: active.model ?? active.requestedModel ?? null,
    status: 'running',
    quality: hasLiveTokens ? 'reportado' : 'nao_informado',
    inputTokens,
    outputTokens,
    cacheReadTokens,
    totalTokens,
    costUsd,
    internalCalls: [],
    promptPreview: active.promptPreview,
    error: null
  }
}

export function getUsageDashboard(
  filter: UsageDashboardFilter,
  options?: AggregatorOptions
): UsageDashboardData {
  const usageFilePath = options?.usageFilePath ?? USAGE_LOG_PATH
  const limitsFilePath = options?.limitsFilePath ?? USAGE_LIMITS_PATH
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()

  const usageCache = loadUsageFileCached(usageFilePath)
  const limitsCache = loadLimitsFileCached(limitsFilePath)
  const activeExecutions = options?.activeExecutions ?? usageStore.getActiveExecutions()
  const pricingTable = getCachedPricingTable()

  const hasAnyRecords = usageCache.entries.length > 0 || activeExecutions.length > 0

  // Build global filterOptions (persisted + active)
  const cliOptionsSet = new Set<string>(usageCache.allClis)
  const projectOptionsSet = new Set<string>(usageCache.allProjects)
  for (const active of activeExecutions) {
    cliOptionsSet.add(active.cli)
    const proj = resolveProjectInfo(active.projectName)
    if (!proj.isNone) projectOptionsSet.add(proj.label)
  }

  const window = resolveDateWindow(filter, now)
  const { buckets: timeSeries, dayLookup } = buildTimeSeriesBuckets(window)

  const cliFilter = filter.cli || 'all'
  const projectFilter = filter.project || 'all'

  // Single-pass aggregation accumulators
  let totalTokens = 0
  let totalInput = 0
  let totalOutput = 0
  let totalCache = 0
  let reportedTotal = 0
  let estimatedTotal = 0
  let previousPeriodTotal = 0

  let totalCostUsdSum = 0
  let hasAnyPricedCost = false
  let unpricedCount = 0

  let executionsTotal = 0
  let unreportedTokensCount = 0

  const modelMap = new Map<string, ModelAcc>()
  const agentMap = new Map<string, AgentAcc>()
  const projectMap = new Map<string, ProjectAcc>()
  const matchedEntries: ParsedUsageEntry[] = []

  const entries = usageCache.entries
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const rec = entry.record

    if (cliFilter !== 'all' && rec.cli !== cliFilter) continue
    if (!matchesProjectFilter(projectFilter, entry.projectLabel, entry.isProjectNone, rec.projectId)) {
      continue
    }

    const ts = entry.startedAtMs
    const inCurrent = ts >= window.startMs && ts <= window.endMs
    const inPrevious = !inCurrent && ts >= window.prevStartMs && ts <= window.prevEndMs

    if (!inCurrent && !inPrevious) continue

    if (inPrevious) {
      // Exclude nao_informado from previous period total as well
      if (rec.quality !== 'nao_informado' && entry.effectiveTotalTokens !== null) {
        previousPeriodTotal += entry.effectiveTotalTokens
      }
      continue
    }

    // Current period record
    executionsTotal++
    matchedEntries.push(entry)

    const isUnreported = rec.quality === 'nao_informado'
    const recTokens = isUnreported ? null : entry.effectiveTotalTokens

    if (isUnreported) {
      unreportedTokensCount++
    } else {
      const inp = entry.inputTokens ?? 0
      const out = entry.outputTokens ?? 0
      const cache = entry.cacheReadTokens ?? 0
      const tot = recTokens ?? 0

      totalTokens += tot
      totalInput += inp
      totalOutput += out
      totalCache += cache

      if (rec.quality === 'reportado') {
        reportedTotal += tot
      } else if (rec.quality === 'estimado') {
        estimatedTotal += tot
      }

      if (entry.costUsd !== null) {
        totalCostUsdSum += entry.costUsd
        hasAnyPricedCost = true
      } else {
        unpricedCount++
      }

      // Time series bucket
      if (tot > 0) {
        const d = new Date(ts)
        const bucket =
          window.granularity === 'hour'
            ? timeSeries[d.getHours()]
            : dayLookup?.get(dateIntKey(d))
        if (bucket) {
          bucket.total += tot
          bucket.byCli[rec.cli] = (bucket.byCli[rec.cli] ?? 0) + tot
        }
      }
    }

    // Model grouping
    const modelKey = rec.model?.trim() || UNKNOWN_MODEL_LABEL
    let mAcc = modelMap.get(modelKey)
    if (!mAcc) {
      mAcc = {
        model: modelKey,
        tokens: 0,
        costUsdSum: 0,
        hasPricedCost: false,
        clis: new Set<string>(),
        executions: 0
      }
      modelMap.set(modelKey, mAcc)
    }
    mAcc.executions++
    mAcc.clis.add(rec.cli)
    if (!isUnreported && recTokens !== null) {
      mAcc.tokens += recTokens
    }
    if (!isUnreported && entry.costUsd !== null) {
      mAcc.costUsdSum += entry.costUsd
      mAcc.hasPricedCost = true
    }

    // Agent grouping
    let aAcc = agentMap.get(entry.agentOrChat)
    if (!aAcc) {
      aAcc = {
        name: entry.agentOrChat,
        tokens: 0,
        costUsdSum: 0,
        hasPricedCost: false,
        executions: 0
      }
      agentMap.set(entry.agentOrChat, aAcc)
    }
    aAcc.executions++
    if (!isUnreported && recTokens !== null) {
      aAcc.tokens += recTokens
    }
    if (!isUnreported && entry.costUsd !== null) {
      aAcc.costUsdSum += entry.costUsd
      aAcc.hasPricedCost = true
    }

    // Project grouping
    const projKey = entry.isProjectNone ? '__none__' : entry.projectLabel
    let pAcc = projectMap.get(projKey)
    if (!pAcc) {
      pAcc = {
        project: entry.projectLabel,
        isNone: entry.isProjectNone,
        tokens: 0,
        costUsdSum: 0,
        hasPricedCost: false,
        executions: 0
      }
      projectMap.set(projKey, pAcc)
    }
    pAcc.executions++
    if (!isUnreported && recTokens !== null) {
      pAcc.tokens += recTokens
    }
    if (!isUnreported && entry.costUsd !== null) {
      pAcc.costUsdSum += entry.costUsd
      pAcc.hasPricedCost = true
    }
  }

  // Filter active executions by CLI & project
  const activePriceMemo = new Map<string, ModelPriceEntry | null>()
  const filteredActiveItems: UsageHistoryItem[] = []
  for (const active of activeExecutions) {
    if (cliFilter !== 'all' && active.cli !== cliFilter) continue
    const proj = resolveProjectInfo(active.projectName)
    if (!matchesProjectFilter(projectFilter, proj.label, proj.isNone, active.projectId)) continue
    filteredActiveItems.push(mapActiveToHistoryItem(active, nowMs, activePriceMemo))
  }
  filteredActiveItems.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))

  // Sort persisted matched entries newest-first
  matchedEntries.sort((a, b) => b.startedAtMs - a.startedAtMs)

  const history: UsageHistoryItem[] = new Array(
    filteredActiveItems.length + matchedEntries.length
  )
  for (let i = 0; i < filteredActiveItems.length; i++) {
    history[i] = filteredActiveItems[i]
  }
  for (let i = 0; i < matchedEntries.length; i++) {
    const entry = matchedEntries[i]
    const rec = entry.record
    history[filteredActiveItems.length + i] = {
      id: rec.id,
      startedAt: rec.startedAt,
      finishedAt: rec.finishedAt,
      durationMs: rec.durationMs,
      origin: rec.origin,
      agentOrChat: entry.agentOrChat,
      project: entry.projectLabel,
      isProjectNone: entry.isProjectNone,
      cli: rec.cli,
      model: rec.model,
      status: rec.status,
      quality: rec.quality,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cacheReadTokens: entry.cacheReadTokens,
      totalTokens: entry.effectiveTotalTokens,
      costUsd: entry.costUsd,
      internalCalls: Array.isArray(rec.internalCalls) ? rec.internalCalls : [],
      promptPreview: rec.promptPreview,
      error: rec.error ?? null
    }
  }

  // Finalize topModels, byAgent, byProject
  const topModels: UsageTopModelItem[] = Array.from(modelMap.values())
    .map((m) => ({
      model: m.model,
      sharePercent: totalTokens > 0 ? roundOneDecimal((m.tokens / totalTokens) * 100) : 0,
      tokens: m.tokens,
      costUsd: m.hasPricedCost ? m.costUsdSum : null,
      clis: Array.from(m.clis).sort(),
      executions: m.executions
    }))
    .sort((a, b) => b.tokens - a.tokens || b.executions - a.executions || a.model.localeCompare(b.model))

  const byAgent: UsageByAgentItem[] = Array.from(agentMap.values())
    .map((a) => ({
      name: a.name,
      tokens: a.tokens,
      costUsd: a.hasPricedCost ? a.costUsdSum : null,
      executions: a.executions
    }))
    .sort((a, b) => b.tokens - a.tokens || b.executions - a.executions || a.name.localeCompare(b.name))

  const byProject: UsageByProjectItem[] = Array.from(projectMap.values())
    .map((p) => ({
      project: p.project,
      isNone: p.isNone,
      tokens: p.tokens,
      costUsd: p.hasPricedCost ? p.costUsdSum : null,
      executions: p.executions
    }))
    .sort(
      (a, b) =>
        b.tokens - a.tokens || b.executions - a.executions || a.project.localeCompare(b.project)
    )

  const topModelItem =
    topModels.find((m) => m.model !== UNKNOWN_MODEL_LABEL) ?? topModels[0] ?? null

  const deltaPercent =
    previousPeriodTotal > 0
      ? roundOneDecimal(((totalTokens - previousPeriodTotal) / previousPeriodTotal) * 100)
      : null

  // Limits by CLI
  const limitsCliSet = new Set<string>()
  if (cliFilter !== 'all') {
    limitsCliSet.add(cliFilter)
  } else {
    for (const c of DEFAULT_KNOWN_CLIS) limitsCliSet.add(c)
    for (const c of cliOptionsSet) limitsCliSet.add(c)
    for (const c of limitsCache.allClis) limitsCliSet.add(c)
  }

  const limitAccMap = new Map<
    string,
    {
      limitHitsInPeriod: number
      lastHitMs: number
      lastHitAt: string | null
      resetsAt: string | null
      lastMessage: string | null
    }
  >()
  for (const c of limitsCliSet) {
    limitAccMap.set(c, {
      limitHitsInPeriod: 0,
      lastHitMs: -1,
      lastHitAt: null,
      resetsAt: null,
      lastMessage: null
    })
  }

  const projectIdsForFilter =
    projectFilter !== 'all' && projectFilter !== '__none__'
      ? usageCache.projectNameToIds.get(projectFilter)
      : undefined

  for (let i = 0; i < limitsCache.entries.length; i++) {
    const item = limitsCache.entries[i]
    const ev = item.event
    if (cliFilter !== 'all' && ev.cli !== cliFilter) continue
    if (item.timestampMs < window.startMs || item.timestampMs > window.endMs) continue

    if (projectFilter === '__none__') {
      if (ev.projectId) continue
    } else if (projectFilter !== 'all') {
      const matchesId =
        ev.projectId === projectFilter ||
        Boolean(ev.projectId && projectIdsForFilter?.has(ev.projectId))
      if (!matchesId) continue
    }

    let acc = limitAccMap.get(ev.cli)
    if (!acc) {
      acc = {
        limitHitsInPeriod: 0,
        lastHitMs: -1,
        lastHitAt: null,
        resetsAt: null,
        lastMessage: null
      }
      limitAccMap.set(ev.cli, acc)
    }

    acc.limitHitsInPeriod++
    if (item.timestampMs >= acc.lastHitMs) {
      acc.lastHitMs = item.timestampMs
      acc.lastHitAt = ev.timestamp
      acc.resetsAt = ev.renewalAt || ev.renewalText || null
      acc.lastMessage = ev.message || null
    }
  }

  const limitsByCli: UsageLimitByCliItem[] = Array.from(limitAccMap.entries())
    .map(([cli, acc]) => ({
      cli,
      limitHitsInPeriod: acc.limitHitsInPeriod,
      lastHitAt: acc.lastHitAt,
      resetsAt: acc.resetsAt,
      lastMessage: acc.lastMessage
    }))
    .sort((a, b) => b.limitHitsInPeriod - a.limitHitsInPeriod || a.cli.localeCompare(b.cli))

  return {
    hasAnyRecords,
    filterOptions: {
      clis: Array.from(cliOptionsSet).sort(),
      projects: Array.from(projectOptionsSet).sort((a, b) => a.localeCompare(b))
    },
    granularity: window.granularity,
    cards: {
      tokens: {
        total: totalTokens,
        input: totalInput,
        output: totalOutput,
        cache: totalCache,
        reportedTotal,
        estimatedTotal,
        previousPeriodTotal,
        deltaPercent
      },
      apiEquivalent: {
        totalUsd: hasAnyPricedCost ? totalCostUsdSum : null,
        unpricedCount,
        pricingUpdatedAt: pricingTable.updatedAt,
        pricingSources: pricingTable.sources
      },
      executions: {
        total: executionsTotal,
        activeCount: filteredActiveItems.length,
        unreportedTokensCount
      },
      topModel: topModelItem
        ? {
            model: topModelItem.model,
            tokens: topModelItem.tokens,
            sharePercent: topModelItem.sharePercent,
            executions: topModelItem.executions
          }
        : null
    },
    timeSeries,
    topModels,
    byAgent,
    byProject,
    byTokenType: {
      input: totalInput,
      output: totalOutput,
      cache: totalCache,
      total: totalInput + totalOutput + totalCache
    },
    limitsByCli,
    history
  }
}

function escapeCsvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/**
 * Generates an RFC 4180 CSV string (UTF-8 with BOM for Excel compatibility)
 * for the exact current period and filters.
 */
export function generateUsageCsv(
  filter: UsageDashboardFilter,
  options?: AggregatorOptions
): { csv: string; rowCount: number } {
  const dashboard = getUsageDashboard(filter, options)
  const rows = dashboard.history.filter((item) => item.status !== 'running')

  const headers = [
    'Data',
    'Origem',
    'Agente ou chat',
    'Projeto',
    'CLI',
    'Modelo',
    'Qualidade',
    'Tokens entrada',
    'Tokens saída',
    'Tokens cache',
    'Tokens totais',
    'Custo estimado (USD)',
    'Duração (ms)',
    'Status'
  ]

  const lines: string[] = [headers.map(escapeCsvField).join(',')]

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const isUnreported = row.quality === 'nao_informado'
    lines.push(
      [
        escapeCsvField(row.startedAt),
        escapeCsvField(row.origin),
        escapeCsvField(row.agentOrChat),
        escapeCsvField(row.project),
        escapeCsvField(row.cli),
        escapeCsvField(row.model ?? ''),
        escapeCsvField(row.quality),
        escapeCsvField(isUnreported ? '' : row.inputTokens),
        escapeCsvField(isUnreported ? '' : row.outputTokens),
        escapeCsvField(isUnreported ? '' : row.cacheReadTokens),
        escapeCsvField(isUnreported ? '' : row.totalTokens),
        escapeCsvField(row.costUsd !== null ? row.costUsd.toFixed(6) : ''),
        escapeCsvField(row.durationMs),
        escapeCsvField(row.status)
      ].join(',')
    )
  }

  return {
    csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    rowCount: rows.length
  }
}
