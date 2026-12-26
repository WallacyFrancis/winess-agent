// Serviço da aba "Sobre". Não importa electron: todas as dependências são injetadas
// para permitir testes isolados com HOME temporário.
import fs from 'fs'
import path from 'path'
import type { AgentInfo } from '../../renderer/src/types'
import {
  ABOUT_PATHS,
  AboutActionResult,
  AboutAppMetadata,
  AboutCopyDiagnosticResult,
  AboutInfoSnapshot,
  AboutPathEntry,
  extractPackageExternalLinks,
  getAboutPathDef,
  validateAboutOpenExternalRequest,
  validateAboutOpenPathRequest
} from '../../shared/about'
import { ActiveAgentId, DEFAULT_AGENT_PRIORITY, isActiveAgentId } from '../../shared/agents'
import { resolveInsideWinessDir } from '../privacy'
import { maskSecrets } from '../vault/mask'

const DEFAULT_CLI_META: Record<ActiveAgentId, { name: string; command: string }> = {
  cursor: { name: 'Cursor Agent', command: 'cursor-agent' },
  codex: { name: 'OpenAI Codex CLI', command: 'codex' },
  antigravity: { name: 'Antigravity CLI', command: 'agy' },
  gemini: { name: 'Gemini CLI', command: 'gemini' },
  claude: { name: 'Claude Code', command: 'claude' }
}

const PATH_DIAGNOSTIC_LABELS: Record<'winessDir' | 'config' | 'memory', string> = {
  winessDir: 'Pasta de dados',
  config: 'Configuração',
  memory: 'Memória'
}

export interface AboutServiceDeps {
  winessDir: string
  appPath: string
  appVersion: string
  isPackaged: boolean
  versions: {
    electron: string
    chrome: string
    node: string
    v8: string
  }
  platform: string
  arch: string
  osRelease: string
  getAgents: () => readonly AgentInfo[]
  getKnownSecrets: () => string[]
  openPath: (targetPath: string) => Promise<string>
  openExternal: (url: string) => Promise<void>
  writeClipboard: (text: string) => void
}

function lstatOrNull(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function readPackageJson(appPath: string): Record<string, unknown> {
  try {
    const pkgPath = path.join(appPath, 'package.json')
    const stat = lstatOrNull(pkgPath)
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return {}
    const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function parseAuthor(raw: unknown): string {
  const direct = nonEmptyString(raw)
  if (direct) return direct
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const name = nonEmptyString((raw as { name?: unknown }).name)
    if (name) return name
  }
  return 'Winess'
}

function formatCliStatusPtBr(agent: AgentInfo | undefined): string {
  if (!agent || !agent.available || agent.quotaStatus === 'unavailable') {
    return 'não encontrado'
  }
  if (agent.quotaStatus === 'exhausted') {
    return 'cota atingida'
  }
  if (!agent.enabled) {
    return 'desativado'
  }
  return 'ativo'
}

function formatCliVersion(version: string | null | undefined): string | null {
  const trimmed = nonEmptyString(version)
  if (!trimmed) return null
  const stripped = trimmed.replace(/^v+/i, '').trim()
  return stripped ? `v${stripped}` : null
}

export class AboutService {
  constructor(private readonly deps: AboutServiceDeps) {}

  private checkPathEntry(id: (typeof ABOUT_PATHS)[number]['id']): AboutPathEntry {
    const def = getAboutPathDef(id)
    if (def.id === 'winessDir') {
      const stat = lstatOrNull(this.deps.winessDir)
      const exists = Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory())
      return { id: def.id, path: this.deps.winessDir, exists, kind: def.kind }
    }

    const fullPath = path.join(this.deps.winessDir, def.relPath)
    const rootStat = lstatOrNull(this.deps.winessDir)
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { id: def.id, path: fullPath, exists: false, kind: def.kind }
    }

    try {
      const resolved = resolveInsideWinessDir(this.deps.winessDir, def.relPath)
      const stat = lstatOrNull(resolved)
      const exists = Boolean(stat && !stat.isSymbolicLink() && stat.isFile())
      return { id: def.id, path: resolved, exists, kind: def.kind }
    } catch {
      return { id: def.id, path: fullPath, exists: false, kind: def.kind }
    }
  }

  getInfo(): AboutInfoSnapshot {
    const pkg = readPackageJson(this.deps.appPath)
    const appMeta: AboutAppMetadata = {
      name: nonEmptyString(pkg.productName) || nonEmptyString(pkg.name) || 'Winess Agent',
      version: this.deps.appVersion,
      license: nonEmptyString(pkg.license) || 'Não informada',
      author: parseAuthor(pkg.author),
      isPackaged: this.deps.isPackaged
    }

    return {
      app: appMeta,
      environment: {
        electron: this.deps.versions.electron,
        chrome: this.deps.versions.chrome,
        node: this.deps.versions.node,
        v8: this.deps.versions.v8,
        platform: this.deps.platform,
        arch: this.deps.arch,
        osRelease: this.deps.osRelease
      },
      paths: ABOUT_PATHS.map((def) => this.checkPathEntry(def.id)),
      links: extractPackageExternalLinks(pkg)
    }
  }

  async openPath(raw: unknown): Promise<AboutActionResult> {
    let targetId: (typeof ABOUT_PATHS)[number]['id']
    try {
      targetId = validateAboutOpenPathRequest(raw).target
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }

    const def = getAboutPathDef(targetId)

    if (def.id === 'winessDir') {
      const existingStat = lstatOrNull(this.deps.winessDir)
      if (existingStat?.isSymbolicLink()) {
        return { ok: false, error: 'Caminho inválido ou link simbólico não permitido.' }
      }
      try {
        fs.mkdirSync(this.deps.winessDir, { recursive: true })
        const dirStat = lstatOrNull(this.deps.winessDir)
        if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
          return { ok: false, error: 'Caminho inválido ou link simbólico não permitido.' }
        }
        const errText = await this.deps.openPath(this.deps.winessDir)
        return errText ? { ok: false, error: errText } : { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }

    const rootStat = lstatOrNull(this.deps.winessDir)
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { ok: false, error: 'Arquivo não encontrado.' }
    }

    let resolved: string
    try {
      resolved = resolveInsideWinessDir(this.deps.winessDir, def.relPath)
    } catch {
      return { ok: false, error: 'Caminho inválido ou link simbólico não permitido.' }
    }

    const stat = lstatOrNull(resolved)
    if (!stat) {
      return { ok: false, error: 'Arquivo não encontrado.' }
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, error: 'Caminho inválido ou link simbólico não permitido.' }
    }

    try {
      const errText = await this.deps.openPath(resolved)
      return errText ? { ok: false, error: errText } : { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  async openExternal(raw: unknown): Promise<AboutActionResult> {
    let url: string
    try {
      url = validateAboutOpenExternalRequest(raw).url
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }

    const allowed = this.getInfo().links.some((link) => link.url === url)
    if (!allowed) {
      return { ok: false, error: 'Link externo não está na lista permitida.' }
    }

    try {
      await this.deps.openExternal(url)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  private knownSecrets(): string[] {
    try {
      return this.deps.getKnownSecrets()
    } catch {
      return []
    }
  }

  buildDiagnosticText(): string {
    const info = this.getInfo()
    const secrets = this.knownSecrets()
    const home = path.dirname(this.deps.winessDir)
    const homePattern = new RegExp(`${escapeRegExp(home)}(?=$|[/\\\\"'\\s:,;)])`, 'g')

    const agentsById = new Map<ActiveAgentId, AgentInfo>()
    for (const agent of this.deps.getAgents()) {
      if (isActiveAgentId(agent.id)) {
        agentsById.set(agent.id, agent)
      }
    }

    const cliLines = DEFAULT_AGENT_PRIORITY.map((id) => {
      const meta = DEFAULT_CLI_META[id]
      const agent = agentsById.get(id)
      const name = nonEmptyString(agent?.name) || meta.name
      const command = nonEmptyString(agent?.command) || meta.command
      const status = formatCliStatusPtBr(agent)
      const parts = [status]
      if (agent?.available) {
        const version = formatCliVersion(agent.version)
        if (version) parts.push(version)
        const resolvedPath = nonEmptyString(agent.resolvedPath)
        if (resolvedPath) parts.push(resolvedPath)
      }
      return `- ${name} (${command}): ${parts.join(' · ')}`
    })

    const pathLines = info.paths.map((entry) => {
      const label = PATH_DIAGNOSTIC_LABELS[entry.id]
      const status = entry.exists ? 'presente' : 'ausente'
      return `- ${label}: ${entry.path} (${status})`
    })

    const lines = [
      `${info.app.name} v${info.app.version} (${info.app.isPackaged ? 'Empacotado' : 'Desenvolvimento'} · Licença ${info.app.license})`,
      `Gerado em: ${new Date().toISOString()}`,
      '',
      'Ambiente:',
      `- Sistema: ${info.environment.platform} (${info.environment.arch}) · ${info.environment.osRelease}`,
      `- Electron: ${info.environment.electron} | Chromium: ${info.environment.chrome} | Node.js: ${info.environment.node} | V8: ${info.environment.v8}`,
      '',
      'CLIs de IA:',
      ...cliLines,
      '',
      'Caminhos locais:',
      ...pathLines
    ]

    const sanitizedHome = lines.join('\n').replace(homePattern, '~')
    return maskSecrets(sanitizedHome, secrets)
  }

  copyDiagnostic(): AboutCopyDiagnosticResult {
    try {
      const text = this.buildDiagnosticText()
      this.deps.writeClipboard(text)
      return { ok: true, text }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
}
