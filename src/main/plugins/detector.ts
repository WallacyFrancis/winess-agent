import fs from 'fs'
import os from 'os'
import path from 'path'
import { storageManager, writeJsonAtomic } from '../storage'
import { looksLikeSecret } from './mask'
import type {
  DetectedCliMcpEntry,
  DetectedCliMcpInternal,
  DetectedCliSourceKind,
  ParseJsonImportResult,
  ParsedJsonMcpEntry,
  PluginRecord,
  PluginTransportType
} from './types'

export const AGY_MCP_CONFIG_PATH = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json')
export const CODEX_CONFIG_PATH = path.join(os.homedir(), '.codex', 'config.toml')
export const CURSOR_GLOBAL_MCP_PATH = path.join(os.homedir(), '.cursor', 'mcp.json')

const SOURCE_LABELS: Record<DetectedCliSourceKind, string> = {
  agy: 'Antigravity (agy)',
  codex: 'Codex',
  'cursor-global': 'Cursor (global)',
  'cursor-project': 'Cursor (projeto)'
}

function isIgnoredName(name: string): boolean {
  return name.trim().toLowerCase() === 'winess'
}

function classifySecretKeys(
  env: Record<string, string>,
  headers: Record<string, string>
): string[] {
  const secretKeys: string[] = []
  for (const [k, v] of Object.entries(env)) {
    if (looksLikeSecret(k, v)) {
      secretKeys.push(k)
    }
  }
  for (const [k, v] of Object.entries(headers)) {
    if (looksLikeSecret(k, v) && !secretKeys.includes(k)) {
      secretKeys.push(k)
    }
  }
  return secretKeys
}

function toStringRecord(input: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (typeof v === 'string') {
      out[k] = v
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = String(v)
    }
  }
  return out
}

function toStringArray(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined
  return input.map((v) => String(v))
}

function normalizeJsonServerEntry(
  name: string,
  raw: Record<string, unknown>
): {
  type: PluginTransportType
  command?: string
  args?: string[]
  url?: string
  env: Record<string, string>
  headers: Record<string, string>
  secretKeys: string[]
  hasPlaintextSecrets: boolean
} | null {
  const url =
    typeof raw.url === 'string' && raw.url.trim()
      ? raw.url.trim()
      : typeof raw.serverUrl === 'string' && raw.serverUrl.trim()
        ? raw.serverUrl.trim()
        : typeof raw.httpUrl === 'string' && raw.httpUrl.trim()
          ? raw.httpUrl.trim()
          : undefined

  const command =
    typeof raw.command === 'string' && raw.command.trim() ? raw.command.trim() : undefined
  const args = toStringArray(raw.args)
  const env = toStringRecord(raw.env)
  const headers = {
    ...toStringRecord(raw.headers),
    ...toStringRecord(raw.http_headers)
  }

  if (!url && !command) return null

  const type: PluginTransportType = url && !command ? 'http' : 'stdio'
  const secretKeys = classifySecretKeys(env, headers)

  return {
    type,
    command: type === 'stdio' ? command : undefined,
    args: type === 'stdio' ? args : undefined,
    url: type === 'http' ? url : undefined,
    env,
    headers,
    secretKeys,
    hasPlaintextSecrets: secretKeys.length > 0
  }
}

function readJsonMcpConfig(
  configPath: string,
  source: DetectedCliSourceKind,
  existingByName: Map<string, PluginRecord>,
  projectMeta?: { projectId: string; projectName: string; projectPath: string }
): DetectedCliMcpInternal[] {
  if (!fs.existsSync(configPath)) return []
  try {
    const raw = fs.readFileSync(configPath, 'utf-8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const servers = parsed?.mcpServers
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
      return []
    }

    const results: DetectedCliMcpInternal[] = []
    for (const [name, config] of Object.entries(servers as Record<string, unknown>)) {
      if (isIgnoredName(name)) continue
      if (!config || typeof config !== 'object' || Array.isArray(config)) continue

      const normalized = normalizeJsonServerEntry(name, config as Record<string, unknown>)
      if (!normalized) continue

      const existing = existingByName.get(name.trim().toLowerCase())
      results.push({
        id: `${source}:${projectMeta?.projectPath || ''}:${name}`,
        name,
        source,
        sourceLabel: SOURCE_LABELS[source],
        configPath,
        projectId: projectMeta?.projectId,
        projectName: projectMeta?.projectName,
        projectPath: projectMeta?.projectPath,
        type: normalized.type,
        command: normalized.command,
        args: normalized.args,
        url: normalized.url,
        envNames: Object.keys(normalized.env).sort(),
        headerNames: Object.keys(normalized.headers).sort(),
        hasPlaintextSecrets: normalized.hasPlaintextSecrets,
        secretKeys: normalized.secretKeys,
        alreadyImported: Boolean(existing),
        existingPluginId: existing?.id,
        rawEnv: normalized.env,
        rawHeaders: normalized.headers
      })
    }

    return results
  } catch (err) {
    console.warn(`[Winess PluginDetector] Failed to parse ${configPath}:`, err)
    return []
  }
}

// ---------------------------------------------------------------------------
// Minimal, resilient TOML parser for Codex ~/.codex/config.toml [mcp_servers.*]
// ---------------------------------------------------------------------------

function stripTomlComment(line: string): string {
  let inSingle = false
  let inDouble = false
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (inDouble && ch === '\\') {
      escaped = true
      continue
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble
      continue
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle
      continue
    }
    if (!inSingle && !inDouble && ch === '#') {
      return line.slice(0, i)
    }
  }
  return line
}

function unquoteTomlString(raw: string): string {
  const s = raw.trim()
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as string
    } catch {
      return s.slice(1, -1)
    }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1)
  }
  return s
}

function parseTomlKeyPath(headerInner: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false

  for (let i = 0; i < headerInner.length; i++) {
    const ch = headerInner[i]
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (quote === '"' && ch === '\\') {
      escaped = true
      current += ch
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      }
      current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '.') {
      if (current.trim()) parts.push(unquoteTomlString(current.trim()))
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) parts.push(unquoteTomlString(current.trim()))
  return parts
}

function splitTopLevelCommas(content: string): string[] {
  const items: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false
  let depth = 0

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (quote === '"' && ch === '\\') {
      escaped = true
      current += ch
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      if (current.trim()) items.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) items.push(current.trim())
  return items
}

function parseTomlValue(rawValue: string): unknown {
  const v = rawValue.trim()
  if (!v) return ''
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return unquoteTomlString(v)
  }
  if (v === 'true') return true
  if (v === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim()
    if (!inner) return []
    return splitTopLevelCommas(inner).map((item) => parseTomlValue(item))
  }
  if (v.startsWith('{') && v.endsWith('}')) {
    const inner = v.slice(1, -1).trim()
    const obj: Record<string, unknown> = {}
    if (!inner) return obj
    for (const pair of splitTopLevelCommas(inner)) {
      const eqIdx = pair.indexOf('=')
      if (eqIdx <= 0) continue
      const key = unquoteTomlString(pair.slice(0, eqIdx).trim())
      const val = parseTomlValue(pair.slice(eqIdx + 1))
      obj[key] = val
    }
    return obj
  }
  return v
}

function hasBalancedDelimiters(text: string): boolean {
  let quote: '"' | "'" | null = null
  let escaped = false
  let brackets = 0
  let braces = 0

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (quote === '"' && ch === '\\') {
      escaped = true
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '[') brackets++
    else if (ch === ']') brackets--
    else if (ch === '{') braces++
    else if (ch === '}') braces--
  }
  return quote === null && brackets <= 0 && braces <= 0
}

interface ParsedCodexServer {
  command?: string
  args?: string[]
  url?: string
  env: Record<string, string>
  http_headers: Record<string, string>
  bearer_token_env_var?: string
}

function parseCodexMcpServers(tomlContent: string): Record<string, ParsedCodexServer> {
  const servers: Record<string, ParsedCodexServer> = {}
  const lines = tomlContent.split(/\r?\n/)

  let currentServer: string | null = null
  let currentSubTable: string | null = null

  const ensureServer = (name: string): ParsedCodexServer => {
    if (!servers[name]) {
      servers[name] = { env: {}, http_headers: {} }
    }
    return servers[name]
  }

  for (let i = 0; i < lines.length; i++) {
    const clean = stripTomlComment(lines[i]).trim()
    if (!clean) continue

    // Array-of-tables header ([[...]]) ends any current [mcp_servers.*] table
    if (clean.startsWith('[[')) {
      currentServer = null
      currentSubTable = null
      continue
    }

    // Section header
    if (clean.startsWith('[')) {
      const endIdx = clean.lastIndexOf(']')
      if (endIdx > 1) {
        const pathParts = parseTomlKeyPath(clean.slice(1, endIdx).trim())
        if (pathParts[0] === 'mcp_servers' && pathParts.length >= 2) {
          currentServer = pathParts[1]
          currentSubTable = pathParts.length >= 3 ? pathParts[2] : null
          ensureServer(currentServer)
        } else {
          currentServer = null
          currentSubTable = null
        }
      }
      continue
    }

    if (!currentServer) continue

    const eqIdx = clean.indexOf('=')
    if (eqIdx <= 0) continue

    const key = unquoteTomlString(clean.slice(0, eqIdx).trim())
    let rawVal = clean.slice(eqIdx + 1).trim()

    // Support multiline arrays / inline tables
    while (!hasBalancedDelimiters(rawVal) && i + 1 < lines.length) {
      i++
      rawVal += ' ' + stripTomlComment(lines[i]).trim()
    }

    const parsedVal = parseTomlValue(rawVal)
    const server = ensureServer(currentServer)

    if (currentSubTable === 'env') {
      server.env[key] = String(parsedVal ?? '')
    } else if (currentSubTable === 'http_headers' || currentSubTable === 'headers') {
      server.http_headers[key] = String(parsedVal ?? '')
    } else if (!currentSubTable) {
      if (key === 'command' && typeof parsedVal === 'string') {
        server.command = parsedVal
      } else if (key === 'args' && Array.isArray(parsedVal)) {
        server.args = parsedVal.map((v) => String(v))
      } else if (key === 'url' && typeof parsedVal === 'string') {
        server.url = parsedVal
      } else if (key === 'bearer_token_env_var' && typeof parsedVal === 'string') {
        server.bearer_token_env_var = parsedVal
      } else if (key === 'env' && parsedVal && typeof parsedVal === 'object' && !Array.isArray(parsedVal)) {
        Object.assign(server.env, toStringRecord(parsedVal))
      } else if (
        (key === 'http_headers' || key === 'headers') &&
        parsedVal &&
        typeof parsedVal === 'object' &&
        !Array.isArray(parsedVal)
      ) {
        Object.assign(server.http_headers, toStringRecord(parsedVal))
      }
    }
  }

  return servers
}

function readCodexMcpConfig(
  configPath: string,
  existingByName: Map<string, PluginRecord>
): DetectedCliMcpInternal[] {
  if (!fs.existsSync(configPath)) return []
  try {
    const raw = fs.readFileSync(configPath, 'utf-8')
    const servers = parseCodexMcpServers(raw)
    const results: DetectedCliMcpInternal[] = []

    for (const [name, srv] of Object.entries(servers)) {
      if (isIgnoredName(name)) continue
      if (!srv.command && !srv.url) continue

      const type: PluginTransportType = srv.url && !srv.command ? 'http' : 'stdio'
      const secretKeys = classifySecretKeys(srv.env, srv.http_headers)
      const existing = existingByName.get(name.trim().toLowerCase())

      results.push({
        id: `codex::${name}`,
        name,
        source: 'codex',
        sourceLabel: SOURCE_LABELS.codex,
        configPath,
        type,
        command: type === 'stdio' ? srv.command : undefined,
        args: type === 'stdio' ? srv.args : undefined,
        url: type === 'http' ? srv.url : undefined,
        envNames: Object.keys(srv.env).sort(),
        headerNames: Object.keys(srv.http_headers).sort(),
        hasPlaintextSecrets: secretKeys.length > 0,
        secretKeys,
        alreadyImported: Boolean(existing),
        existingPluginId: existing?.id,
        rawEnv: srv.env,
        rawHeaders: srv.http_headers,
        bearerTokenEnvVar: srv.bearer_token_env_var
      })
    }

    return results
  } catch (err) {
    console.warn(`[Winess PluginDetector] Failed to parse ${configPath}:`, err)
    return []
  }
}

function detectAllInternal(existingPlugins: PluginRecord[] = []): DetectedCliMcpInternal[] {
  const existingByName = new Map<string, PluginRecord>()
  for (const p of existingPlugins) {
    existingByName.set(p.name.trim().toLowerCase(), p)
  }

  const detected: DetectedCliMcpInternal[] = []

  // 1. Antigravity (agy)
  detected.push(...readJsonMcpConfig(AGY_MCP_CONFIG_PATH, 'agy', existingByName))

  // 2. Codex
  detected.push(...readCodexMcpConfig(CODEX_CONFIG_PATH, existingByName))

  // 3. Cursor global
  detected.push(...readJsonMcpConfig(CURSOR_GLOBAL_MCP_PATH, 'cursor-global', existingByName))

  // 4. Cursor per-project
  const projects = storageManager.getProjects()
  const seenPaths = new Set<string>([path.resolve(CURSOR_GLOBAL_MCP_PATH)])
  for (const proj of projects) {
    if (!proj.path || proj.missing) continue
    const projMcpPath = path.join(proj.path, '.cursor', 'mcp.json')
    const resolved = path.resolve(projMcpPath)
    if (seenPaths.has(resolved)) continue
    seenPaths.add(resolved)
    detected.push(
      ...readJsonMcpConfig(projMcpPath, 'cursor-project', existingByName, {
        projectId: proj.id,
        projectName: proj.name,
        projectPath: proj.path
      })
    )
  }

  return detected
}

/**
 * Lists detected CLI MCP entries across agy, Codex, Cursor global, and Cursor projects.
 * Strips raw secret values so the result is safe to return to the renderer.
 */
export function detectCliMcps(existingPlugins: PluginRecord[] = []): DetectedCliMcpEntry[] {
  return detectAllInternal(existingPlugins).map(
    ({ rawEnv: _rawEnv, rawHeaders: _rawHeaders, bearerTokenEnvVar: _bearer, ...publicEntry }) =>
      publicEntry
  )
}

/**
 * Internal helper for main process import: retrieves a single detected entry including raw env/headers.
 */
export function getDetectedCliMcpInternal(
  source: DetectedCliSourceKind,
  name: string,
  configPath: string,
  existingPlugins: PluginRecord[] = []
): DetectedCliMcpInternal | null {
  const all = detectAllInternal(existingPlugins)
  const resolvedTarget = path.resolve(configPath)
  return (
    all.find(
      (item) =>
        item.source === source &&
        item.name === name &&
        path.resolve(item.configPath) === resolvedTarget
    ) || null
  )
}

/**
 * Removes a single MCP server entry from its CLI config file after creating a clean `.bak` backup.
 */
export function removeDetectedEntry(
  source: DetectedCliSourceKind,
  name: string,
  configPath?: string
): { removed: boolean; backupPath: string } {
  const targetPath =
    configPath ||
    (source === 'agy'
      ? AGY_MCP_CONFIG_PATH
      : source === 'codex'
        ? CODEX_CONFIG_PATH
        : source === 'cursor-global'
          ? CURSOR_GLOBAL_MCP_PATH
          : '')

  if (!targetPath || !fs.existsSync(targetPath)) {
    throw new Error(`Arquivo de configuração não encontrado: ${targetPath || source}`)
  }

  const backupPath = `${targetPath}.bak`
  fs.copyFileSync(targetPath, backupPath)

  if (source === 'codex') {
    const raw = fs.readFileSync(targetPath, 'utf-8')
    const lines = raw.split(/\r?\n/)
    const outLines: string[] = []
    let skipping = false
    let removed = false

    for (let i = 0; i < lines.length; i++) {
      const clean = stripTomlComment(lines[i]).trim()
      if (clean.startsWith('[[')) {
        skipping = false
      } else if (clean.startsWith('[')) {
        const endIdx = clean.lastIndexOf(']')
        if (endIdx > 1) {
          const parts = parseTomlKeyPath(clean.slice(1, endIdx).trim())
          if (parts[0] === 'mcp_servers' && parts[1] === name) {
            skipping = true
            removed = true
            continue
          } else {
            skipping = false
          }
        }
      }
      if (!skipping) {
        outLines.push(lines[i])
      }
    }

    if (removed) {
      const tmpPath = `${targetPath}.tmp`
      fs.writeFileSync(tmpPath, outLines.join('\n'), 'utf-8')
      fs.renameSync(tmpPath, targetPath)
    }
    return { removed, backupPath }
  }

  // JSON configs (agy, cursor-global, cursor-project)
  const raw = fs.readFileSync(targetPath, 'utf-8')
  const parsed = JSON.parse(raw) as Record<string, unknown>
  const servers = parsed?.mcpServers
  if (servers && typeof servers === 'object' && !Array.isArray(servers) && name in servers) {
    delete (servers as Record<string, unknown>)[name]
    writeJsonAtomic(targetPath, parsed)
    return { removed: true, backupPath }
  }

  return { removed: false, backupPath }
}

/**
 * Parses pasted JSON in `{"mcpServers": {...}}` format (or direct server map) and classifies secrets.
 */
export function parseJsonMcpImport(rawJson: string): ParseJsonImportResult {
  const trimmed = (rawJson || '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Cole um JSON válido no formato {"mcpServers": {...}}.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: 'JSON inválido. Verifique chaves, aspas e vírgulas.' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Esperado um objeto JSON contendo "mcpServers".' }
  }

  const root = parsed as Record<string, unknown>
  const serversObj =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root

  const entries: ParsedJsonMcpEntry[] = []
  for (const [name, config] of Object.entries(serversObj)) {
    if (isIgnoredName(name)) continue
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue

    const normalized = normalizeJsonServerEntry(name, config as Record<string, unknown>)
    if (!normalized) continue

    entries.push({
      name,
      type: normalized.type,
      command: normalized.command,
      args: normalized.args,
      url: normalized.url,
      env: normalized.env,
      headers: normalized.headers,
      secretKeys: normalized.secretKeys,
      hasPlaintextSecrets: normalized.hasPlaintextSecrets
    })
  }

  if (entries.length === 0) {
    return {
      ok: false,
      error:
        'Nenhum servidor MCP válido encontrado. Use o formato {"mcpServers": {"nome": {"command": "...", "args": [...]}}} ou {"url": "..."}.'
    }
  }

  return { ok: true, entries }
}
