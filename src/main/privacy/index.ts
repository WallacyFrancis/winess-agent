// Serviço da aba "Dados e privacidade". Não importa electron nem os donos dos arquivos:
// tudo é injetado, para ser testável com HOME temporário.
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import {
  getPrivacyCategory,
  PRIVACY_CATEGORIES,
  PrivacyCategoryId,
  PrivacyClearResult,
  PrivacyExportOptions,
  PrivacyStorageUsage,
  PrivacyUsageRow,
  validatePrivacyClearRequest
} from '../../shared/privacy'
import { migrateWinessConfig } from '../../shared/agents'
import { looksLikeSecret, maskSecrets } from '../vault/mask'

const MASK = '••••'
const UNREADABLE = { error: 'arquivo ilegível' }

export interface PrivacyServiceDeps {
  winessDir: string
  getRunningCount: () => number
  getKnownSecrets: () => string[]
  getAppInfo: () => { version: string; platform: string; arch: string; electron: string }
  /** Cada categoria limpável é apagada pelo dono do arquivo. */
  owners: Partial<Record<PrivacyCategoryId, () => void | Promise<void>>>
}

/** Resolve `rel` dentro de `winessDir`, recusando traversal e symlinks do pai para fora. */
export function resolveInsideWinessDir(winessDir: string, rel: string): string {
  if (!rel || path.isAbsolute(rel) || rel.split(/[/\\]+/).includes('..') || rel.includes('\0')) {
    throw new Error(`Caminho não permitido: "${rel}"`)
  }
  const target = path.join(winessDir, rel)
  const root = fs.realpathSync(winessDir)
  let parent = path.dirname(target)
  while (!fs.existsSync(parent)) {
    parent = path.dirname(parent)
  }
  const real = fs.realpathSync(parent)
  if (real !== root && !real.startsWith(root + path.sep)) {
    throw new Error(`Caminho fora da pasta do Winess: "${rel}"`)
  }
  return target
}

export function writeDiagnosticFile(destination: string, data: string): number {
  const tmpPath = `${destination}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmpPath, data, { encoding: 'utf-8', mode: 0o600, flag: 'wx' })
    fs.renameSync(tmpPath, destination)
  } catch (err) {
    fs.rmSync(tmpPath, { force: true })
    throw err
  }
  return Buffer.byteLength(data)
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

/** Soma arquivos regulares; symlinks nunca são seguidos nem contados. */
function measure(target: string): { bytes: number; files: string[] } {
  const stat = lstatOrNull(target)
  if (!stat || stat.isSymbolicLink()) return { bytes: 0, files: [] }
  if (stat.isFile()) return { bytes: stat.size, files: [target] }
  if (!stat.isDirectory()) return { bytes: 0, files: [] }

  let bytes = 0
  const files: string[] = []
  let names: string[] = []
  try {
    names = fs.readdirSync(target)
  } catch {
    return { bytes: 0, files: [] }
  }
  for (const name of names) {
    const child = measure(path.join(target, name))
    bytes += child.bytes
    for (const file of child.files) files.push(file)
  }
  return { bytes, files }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export class PrivacyService {
  private clearing = false

  constructor(private readonly deps: PrivacyServiceDeps) {}

  private ensureDir(): void {
    fs.mkdirSync(this.deps.winessDir, { recursive: true })
  }

  /** Leitura defensiva: nunca escreve, renomeia nem segue symlinks. */
  private readFile(rel: string): string | null {
    const target = resolveInsideWinessDir(this.deps.winessDir, rel)
    if (!lstatOrNull(target)?.isFile()) return null
    return fs.readFileSync(target, 'utf-8')
  }

  private readJson(rel: string): unknown {
    try {
      const raw = this.readFile(rel)
      return raw === null ? null : JSON.parse(raw)
    } catch {
      return UNREADABLE
    }
  }

  private readList(rel: string, key?: string): unknown[] | typeof UNREADABLE {
    const parsed = this.readJson(rel)
    if (parsed === UNREADABLE) return UNREADABLE
    const list = key ? asRecord(parsed)[key] : parsed
    return Array.isArray(list) ? list : []
  }

  private countItems(id: PrivacyCategoryId, files: string[]): number {
    try {
      if (id === 'sessions') {
        const list = this.readList('sessions.json')
        return Array.isArray(list) ? list.length : 0
      }
      if (id === 'library') {
        const list = this.readList('library.json', 'items')
        return Array.isArray(list) ? list.length : 0
      }
      if (id === 'agentRuns') {
        return files.filter((file) => file.endsWith('.jsonl')).length
      }
      if (id === 'usage') {
        return files.reduce(
          (total, file) =>
            total +
            fs
              .readFileSync(file, 'utf-8')
              .split('\n')
              .filter((line) => line.trim()).length,
          0
        )
      }
    } catch {
      return 0
    }
    return files.length
  }

  getStorageUsage(): PrivacyStorageUsage {
    this.ensureDir()
    const root = fs.realpathSync(this.deps.winessDir)
    const totalBytes = measure(root).bytes

    const rows: PrivacyUsageRow[] = PRIVACY_CATEGORIES.map((category) => {
      let bytes = 0
      let exists = false
      const files: string[] = []
      for (const rel of category.paths) {
        const target = path.join(root, rel)
        const stat = lstatOrNull(target)
        if (!stat || stat.isSymbolicLink()) continue
        exists = true
        const measured = measure(target)
        bytes += measured.bytes
        for (const file of measured.files) files.push(file)
      }
      return { id: category.id, bytes, exists, items: this.countItems(category.id, files) }
    })

    const categorized = rows.reduce((sum, row) => sum + row.bytes, 0)
    return {
      rootPath: this.deps.winessDir,
      totalBytes,
      otherBytes: Math.max(0, totalBytes - categorized),
      rows,
      runningAgents: this.deps.getRunningCount(),
      measuredAt: new Date().toISOString()
    }
  }

  async clearCategories(raw: unknown): Promise<PrivacyClearResult> {
    const { categories } = validatePrivacyClearRequest(raw)
    if (this.clearing) {
      throw new Error('Limpeza já em andamento.')
    }
    if (
      categories.some((id) => getPrivacyCategory(id).blockedWhileRunning) &&
      this.deps.getRunningCount() > 0
    ) {
      throw new Error('Aguarde os agentes em execução terminarem antes de limpar estes dados.')
    }

    this.clearing = true
    try {
      const before = this.getStorageUsage()
      const cleared: PrivacyCategoryId[] = []
      let failed: PrivacyClearResult['failed']

      for (const id of categories) {
        try {
          for (const rel of getPrivacyCategory(id).paths) {
            resolveInsideWinessDir(this.deps.winessDir, rel)
          }
          const owner = this.deps.owners[id]
          if (!owner) throw new Error('Limpeza indisponível para esta categoria.')
          await owner()
          cleared.push(id)
        } catch (err) {
          failed = { category: id, error: err instanceof Error ? err.message : String(err) }
          break
        }
      }

      const usage = this.getStorageUsage()
      const bytesOf = (source: PrivacyStorageUsage): number =>
        source.rows
          .filter((row) => categories.includes(row.id))
          .reduce((sum, row) => sum + row.bytes, 0)

      return {
        cleared,
        freedBytes: Math.max(0, bytesOf(before) - bytesOf(usage)),
        usage,
        ...(failed ? { failed } : {})
      }
    } finally {
      this.clearing = false
    }
  }

  private knownSecrets(): string[] | null {
    try {
      return this.deps.getKnownSecrets()
    } catch {
      return null
    }
  }

  /**
   * Monta o diagnóstico. Nunca lê vault.json, secrets.bin, machine.json nem run/.
   * O mascaramento é feito por chave/valor e de novo sobre o texto final.
   */
  buildDiagnostic(options: PrivacyExportOptions): Record<string, unknown> {
    this.ensureDir()
    const known = this.knownSecrets()
    const secrets = known ?? []
    const home = path.dirname(this.deps.winessDir)
    const homePattern = new RegExp(`${escapeRegExp(home)}(?=$|[/\\\\"'\\s:,;)])`, 'g')

    const maskString = (value: string): string =>
      maskSecrets(value, secrets).replace(homePattern, '~')

    const deepMask = (value: unknown, key = ''): unknown => {
      if (typeof value === 'string') {
        return value && looksLikeSecret(key, value) ? MASK : maskString(value)
      }
      if (Array.isArray(value)) return value.map((item) => deepMask(item, key))
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([k, v]) => [maskString(k), deepMask(v, k)])
        )
      }
      return value
    }

    const pick = (
      list: unknown[] | typeof UNREADABLE,
      map: (item: Record<string, unknown>) => unknown
    ): unknown => (Array.isArray(list) ? list.map((item) => map(asRecord(item))) : list)

    const rawConfig = this.readJson('config.json')
    let config: unknown = rawConfig
    if (rawConfig && rawConfig !== UNREADABLE) {
      try {
        config = migrateWinessConfig(structuredClone(rawConfig), home)?.config ?? rawConfig
      } catch {
        config = rawConfig
      }
    }
    // O nome do usuário não sai no diagnóstico, nem quando a migração falha.
    if (config && typeof config === 'object' && config !== UNREADABLE) {
      const withoutUserName = { ...(config as Record<string, unknown>) }
      delete withoutUserName.userDisplayName
      config = withoutUserName
    }

    const library = this.readList('library.json', 'items')
    const usage = this.getStorageUsage()

    const report: Record<string, unknown> = {
      format: 'winess-diagnostic',
      version: 1,
      generatedAt: new Date().toISOString(),
      app: this.deps.getAppInfo(),
      storage: { ...usage, rootPath: `~/${path.basename(this.deps.winessDir)}` },
      config,
      projects: pick(this.readList('projects.json'), ({ id, name, path: dir }) => ({
        id,
        name,
        path: dir
      })),
      agents: pick(this.readList('agents.json', 'agents'), (agent) => ({
        id: agent.id,
        name: agent.name,
        cliId: agent.cliId,
        modelId: agent.modelId,
        mode: agent.mode,
        effort: agent.effort,
        tools: agent.tools,
        routineEnabled: Boolean(asRecord(agent.routine).enabled)
      })),
      skills: pick(this.readList('skills.json', 'skills'), ({ id, name, enabled }) => ({
        id,
        name,
        enabled
      })),
      plugins: pick(this.readList('plugins.json', 'plugins'), (plugin) => {
        const envKeys = new Set<string>([
          ...(Array.isArray(plugin.envNames) ? (plugin.envNames as string[]) : []),
          ...Object.keys(asRecord(plugin.envValues))
        ])
        return {
          id: plugin.id,
          name: plugin.name,
          enabled: plugin.enabled,
          env: Object.fromEntries(Array.from(envKeys, (envKey) => [envKey, MASK]))
        }
      }),
      library: {
        items: Array.isArray(library) ? library.length : 0,
        totalBytes: usage.rows.find((row) => row.id === 'library')?.bytes ?? 0
      },
      vault: { secrets: known ? known.length : null },
      ...(options.includeSessions ? { sessions: this.readList('sessions.json') } : {})
    }

    // `plugins.env` já vem mascarado e `vault` só tem a contagem: não passam pelo deepMask por chave.
    const masked = Object.fromEntries(
      Object.entries(report).map(([key, value]) => [
        key,
        key === 'plugins' || key === 'vault' ? deepMask(value) : deepMask(value, key)
      ])
    )

    const text = maskSecrets(JSON.stringify(masked), secrets)
    try {
      return JSON.parse(text) as Record<string, unknown>
    } catch {
      // A máscara sobre o texto quebrou o JSON; as folhas já estão mascaradas.
      return masked
    }
  }

  exportDiagnostic(
    destination: string,
    options: PrivacyExportOptions
  ): { filePath: string; bytes: number } {
    const data = JSON.stringify(this.buildDiagnostic(options), null, 2)
    return { filePath: destination, bytes: writeDiagnosticFile(destination, data) }
  }
}
