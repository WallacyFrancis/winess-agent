// Módulo puro (sem Node/DOM): catálogo, tipos e validação da aba "Dados e privacidade".

export type PrivacyCategoryId =
  | 'sessions'
  | 'agentRuns'
  | 'usage'
  | 'modelsCache'
  | 'library'
  | 'config'
  | 'memory'
  | 'projects'
  | 'agents'
  | 'skills'
  | 'plugins'
  | 'vault'
  | 'system'

export interface PrivacyCategoryDef {
  id: PrivacyCategoryId
  /** Relativos a WINESS_DIR, sem '..' nem absolutos. */
  paths: readonly string[]
  clearable: boolean
  /** Exige checkbox extra no modal. */
  destructive: boolean
  blockedWhileRunning: boolean
}

function readOnly(id: PrivacyCategoryId, paths: string[]): PrivacyCategoryDef {
  return { id, paths, clearable: false, destructive: false, blockedWhileRunning: false }
}

function clearable(
  id: PrivacyCategoryId,
  paths: string[],
  destructive: boolean,
  blockedWhileRunning: boolean
): PrivacyCategoryDef {
  return { id, paths, clearable: true, destructive, blockedWhileRunning }
}

export const PRIVACY_CATEGORIES: readonly PrivacyCategoryDef[] = [
  clearable('sessions', ['sessions.json'], true, true),
  clearable('agentRuns', ['agent-runs'], false, true),
  clearable('usage', ['usage.jsonl', 'usage-limits.jsonl'], false, true),
  clearable('modelsCache', ['models-cache.json'], false, false),
  clearable('library', ['library.json', 'library'], true, false),
  readOnly('config', ['config.json']),
  readOnly('memory', ['MEMORY.md']),
  readOnly('projects', ['projects.json', 'kanban.json', 'kanban-changes.json', 'kanban-reminders.json']),
  readOnly('agents', ['agents.json']),
  readOnly('skills', ['skills.json', 'skills']),
  readOnly('plugins', ['plugins.json']),
  readOnly('vault', ['vault.json', 'secrets.bin']),
  readOnly('system', ['machine.json', 'run'])
]

export function getPrivacyCategory(id: PrivacyCategoryId): PrivacyCategoryDef {
  return PRIVACY_CATEGORIES.find((category) => category.id === id) as PrivacyCategoryDef
}

export interface PrivacyUsageRow {
  id: PrivacyCategoryId
  bytes: number
  items: number
  exists: boolean
}

export interface PrivacyStorageUsage {
  rootPath: string
  totalBytes: number
  otherBytes: number
  rows: PrivacyUsageRow[]
  runningAgents: number
  measuredAt: string
}

export interface PrivacyExportOptions {
  includeSessions: boolean
}

export type PrivacyExportResult =
  | { ok: true; filePath: string; bytes: number }
  | { ok: false; canceled?: true; error?: string }

export interface PrivacyClearRequest {
  categories: PrivacyCategoryId[]
}

export interface PrivacyClearResult {
  cleared: PrivacyCategoryId[]
  freedBytes: number
  usage: PrivacyStorageUsage
  /** Preenchido quando a limpeza parou no meio; `cleared` lista o que já foi apagado. */
  failed?: { category: PrivacyCategoryId; error: string }
}

export interface PrivacyActionResult {
  ok: boolean
  error?: string
}

export function validatePrivacyClearRequest(raw: unknown): PrivacyClearRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Pedido de limpeza inválido.')
  }
  if (Object.keys(raw).some((key) => key !== 'categories')) {
    throw new Error('Pedido de limpeza contém campos não permitidos.')
  }
  const categories = (raw as { categories?: unknown }).categories
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new Error('Informe ao menos uma categoria para limpar.')
  }
  const clearableIds = PRIVACY_CATEGORIES.filter((c) => c.clearable).map((c) => c.id)
  if (categories.length > clearableIds.length) {
    throw new Error('Categorias demais no pedido de limpeza.')
  }
  if (new Set(categories).size !== categories.length) {
    throw new Error('Há categorias repetidas no pedido de limpeza.')
  }
  for (const id of categories) {
    if (!clearableIds.includes(id as PrivacyCategoryId)) {
      throw new Error('Categoria desconhecida ou que não pode ser apagada.')
    }
  }
  return { categories: [...(categories as PrivacyCategoryId[])] }
}

export function normalizePrivacyExportOptions(raw: unknown): PrivacyExportOptions {
  const includeSessions =
    Boolean(raw) &&
    typeof raw === 'object' &&
    (raw as { includeSessions?: unknown }).includeSessions === true
  return { includeSessions }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(1).replace('.', ',')} ${units[unit]}`
}

export function buildExportFileName(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `winess-diagnostico-${day}-${time}.json`
}
