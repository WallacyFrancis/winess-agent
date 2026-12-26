import { execFile } from 'child_process'
import { app } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { getEnhancedPathEnv } from '../scanner'
import { BridgeCliId, BridgeCliRegistration, BridgeRegisterResult } from './types'

const BRIDGE_SERVER_NAME = 'winess'

function getCliConfigPath(cli: BridgeCliId): string {
  const home = os.homedir()
  if (cli === 'agy') return path.join(home, '.gemini', 'config', 'mcp_config.json')
  if (cli === 'codex') return path.join(home, '.codex', 'config.toml')
  return path.join(home, '.cursor', 'mcp.json')
}

function getCliLabel(cli: BridgeCliId): string {
  if (cli === 'agy') return 'Antigravity (agy)'
  if (cli === 'codex') return 'Codex CLI'
  return 'Cursor'
}

export function resolveBridgeScriptPath(): string {
  const candidates: string[] = []
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'winess-mcp-bridge.cjs'))
    candidates.push(path.join(process.resourcesPath, 'resources', 'winess-mcp-bridge.cjs'))
  }
  try {
    candidates.push(path.join(app.getAppPath(), 'resources', 'winess-mcp-bridge.cjs'))
  } catch {
    // app may not be initialized in unit tests
  }
  candidates.push(path.resolve(__dirname, '../../../resources/winess-mcp-bridge.cjs'))
  candidates.push(path.resolve(__dirname, '../../resources/winess-mcp-bridge.cjs'))
  candidates.push(path.resolve(process.cwd(), 'resources', 'winess-mcp-bridge.cjs'))

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate
      }
    } catch {
      // continue
    }
  }
  return candidates[0]
}

export function resolveBridgeLaunchSpec(): {
  command: string
  args: string[]
  env: Record<string, string>
} {
  const scriptPath = resolveBridgeScriptPath()
  return {
    command: process.execPath,
    args: [scriptPath],
    env: {
      ELECTRON_RUN_AS_NODE: '1'
    }
  }
}

function findExecutable(binaryNames: string[]): string | null {
  const enhancedPath = getEnhancedPathEnv()
  const dirs = enhancedPath.split(path.delimiter)
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']

  for (const binaryName of binaryNames) {
    for (const dir of dirs) {
      if (!dir) continue
      for (const ext of exts) {
        const candidate = path.join(dir, binaryName + ext)
        try {
          const stat = fs.statSync(candidate)
          if (stat.isFile()) {
            fs.accessSync(candidate, fs.constants.X_OK)
            return candidate
          }
        } catch {
          // continue
        }
      }
    }
  }
  return null
}

function isCliInstalled(cli: BridgeCliId): boolean {
  const configPath = getCliConfigPath(cli)
  const configDir = path.dirname(configPath)
  if (cli === 'agy') {
    return Boolean(findExecutable(['agy', 'antigravity'])) || fs.existsSync(configPath)
  }
  if (cli === 'codex') {
    return Boolean(findExecutable(['codex'])) || fs.existsSync(configPath)
  }
  return (
    Boolean(findExecutable(['cursor-agent', 'cursor'])) ||
    fs.existsSync(configPath) ||
    fs.existsSync(configDir)
  )
}

function writeFileAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmpPath, content, 'utf8')
  fs.renameSync(tmpPath, filePath)
}

function createBackupIfExists(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined
  const backupPath = `${filePath}.bak`
  fs.copyFileSync(filePath, backupPath)
  return backupPath
}

function readJsonObjectSafe(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) return {}
  const raw = fs.readFileSync(filePath, 'utf8').trim()
  if (!raw) return {}
  const parsed = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Formato JSON inválido em ${filePath}`)
  }
  return parsed as Record<string, unknown>
}

function hasJsonWinessEntry(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false
    const parsed = readJsonObjectSafe(filePath)
    const servers = parsed.mcpServers
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return false
    return Object.prototype.hasOwnProperty.call(servers, BRIDGE_SERVER_NAME)
  } catch {
    return false
  }
}

function tomlEscapeString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Remove ONLY [mcp_servers.winess] and any sub-tables like [mcp_servers.winess.env]
 * from a TOML document while preserving all other sections, comments, and formatting.
 */
export function removeWinessFromToml(content: string): { updated: string; removed: boolean } {
  const lines = content.split(/\r?\n/)
  const out: string[] = []
  let skipping = false
  let removed = false

  const arrayTableRegex = /^\s*\[\[/
  const headerRegex = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/
  const isWinessHeader = (headerText: string): boolean => {
    const normalized = headerText.trim().replace(/["']/g, '')
    return (
      normalized === `mcp_servers.${BRIDGE_SERVER_NAME}` ||
      normalized.startsWith(`mcp_servers.${BRIDGE_SERVER_NAME}.`)
    )
  }

  for (const line of lines) {
    if (arrayTableRegex.test(line)) {
      skipping = false
    } else {
      const match = line.match(headerRegex)
      if (match) {
        if (isWinessHeader(match[1])) {
          skipping = true
          removed = true
          continue
        } else {
          skipping = false
        }
      }
    }
    if (!skipping) {
      out.push(line)
    }
  }

  // Collapse excess trailing blank lines introduced by removal
  while (out.length >= 2 && out[out.length - 1] === '' && out[out.length - 2] === '') {
    out.pop()
  }

  return { updated: out.join('\n'), removed }
}

function hasTomlWinessEntry(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false
    const content = fs.readFileSync(filePath, 'utf8')
    return /^\s*\[mcp_servers\.["']?winess["']?\]\s*(?:#.*)?$/m.test(content)
  } catch {
    return false
  }
}

function buildCodexWinessTomlBlock(spec: {
  command: string
  args: string[]
  env: Record<string, string>
}): string {
  const escapedCmd = tomlEscapeString(spec.command)
  const escapedArgs = spec.args.map((a) => `"${tomlEscapeString(a)}"`).join(', ')
  const lines: string[] = [
    `[mcp_servers.${BRIDGE_SERVER_NAME}]`,
    `command = "${escapedCmd}"`,
    `args = [${escapedArgs}]`
  ]
  const envEntries = Object.entries(spec.env)
  if (envEntries.length > 0) {
    lines.push('')
    lines.push(`[mcp_servers.${BRIDGE_SERVER_NAME}.env]`)
    for (const [k, v] of envEntries) {
      lines.push(`${k} = "${tomlEscapeString(v)}"`)
    }
  }
  return lines.join('\n')
}

function runCliCommand(
  executable: string,
  args: string[],
  timeoutMs = 10000
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    execFile(
      executable,
      args,
      {
        timeout: timeoutMs,
        env: {
          ...process.env,
          PATH: getEnhancedPathEnv()
        }
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            stdout: stdout || '',
            stderr: stderr || '',
            error: (stderr || err.message || String(err)).trim()
          })
          return
        }
        resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' })
      }
    )
  })
}

export async function getCliBridgeRegistrations(): Promise<BridgeCliRegistration[]> {
  const clis: BridgeCliId[] = ['agy', 'codex', 'cursor']
  const results: BridgeCliRegistration[] = []

  for (const cli of clis) {
    const configPath = getCliConfigPath(cli)
    const installed = isCliInstalled(cli)
    if (!installed) continue

    const configExists = fs.existsSync(configPath)
    let registered = false
    if (cli === 'codex') {
      registered = hasTomlWinessEntry(configPath)
    } else {
      registered = hasJsonWinessEntry(configPath)
    }

    results.push({
      cli,
      label: getCliLabel(cli),
      configPath,
      configExists,
      registered
    })
  }

  return results
}

function upsertJsonWinessEntry(
  configPath: string,
  spec: { command: string; args: string[]; env: Record<string, string> }
): { backupPath?: string } {
  const backupPath = createBackupIfExists(configPath)
  const doc = readJsonObjectSafe(configPath)
  const existingServers =
    doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
      ? { ...(doc.mcpServers as Record<string, unknown>) }
      : {}

  existingServers[BRIDGE_SERVER_NAME] = {
    command: spec.command,
    args: spec.args,
    env: spec.env
  }

  doc.mcpServers = existingServers
  writeFileAtomic(configPath, `${JSON.stringify(doc, null, 2)}\n`)
  return { backupPath }
}

function removeJsonWinessEntry(configPath: string): { backupPath?: string; removed: boolean } {
  if (!fs.existsSync(configPath)) {
    return { removed: false }
  }
  const backupPath = createBackupIfExists(configPath)
  const doc = readJsonObjectSafe(configPath)
  const existingServers =
    doc.mcpServers && typeof doc.mcpServers === 'object' && !Array.isArray(doc.mcpServers)
      ? { ...(doc.mcpServers as Record<string, unknown>) }
      : null

  if (!existingServers || !Object.prototype.hasOwnProperty.call(existingServers, BRIDGE_SERVER_NAME)) {
    return { backupPath, removed: false }
  }

  delete existingServers[BRIDGE_SERVER_NAME]
  doc.mcpServers = existingServers
  writeFileAtomic(configPath, `${JSON.stringify(doc, null, 2)}\n`)
  return { backupPath, removed: true }
}

export async function registerCliBridge(cli: BridgeCliId): Promise<BridgeRegisterResult> {
  const configPath = getCliConfigPath(cli)
  const spec = resolveBridgeLaunchSpec()

  if (!fs.existsSync(spec.args[0])) {
    return {
      ok: false,
      cli,
      configPath,
      error: `Script da ponte MCP não encontrado em ${spec.args[0]}`
    }
  }

  try {
    if (cli === 'agy') {
      const backupPath = createBackupIfExists(configPath)
      const agyBin = findExecutable(['agy'])
      if (agyBin) {
        const res = await runCliCommand(agyBin, [
          'mcp',
          'add',
          '--env',
          'ELECTRON_RUN_AS_NODE=1',
          BRIDGE_SERVER_NAME,
          spec.command,
          ...spec.args
        ])
        if (res.ok) {
          return { ok: true, cli, configPath, backupPath }
        }
      }
      // Fallback: safely update ~/.gemini/config/mcp_config.json touching only "winess"
      const fallback = upsertJsonWinessEntry(configPath, spec)
      return { ok: true, cli, configPath, backupPath: backupPath || fallback.backupPath }
    }

    if (cli === 'codex') {
      const backupPath = createBackupIfExists(configPath)
      const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : ''
      const { updated } = removeWinessFromToml(existing)
      const trimmed = updated.trimEnd()
      const block = buildCodexWinessTomlBlock(spec)
      const nextContent = trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`
      writeFileAtomic(configPath, nextContent)
      return { ok: true, cli, configPath, backupPath }
    }

    // cursor
    const { backupPath } = upsertJsonWinessEntry(configPath, spec)
    return { ok: true, cli, configPath, backupPath }
  } catch (err) {
    return {
      ok: false,
      cli,
      configPath,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function unregisterCliBridge(cli: BridgeCliId): Promise<BridgeRegisterResult> {
  const configPath = getCliConfigPath(cli)

  try {
    if (cli === 'agy') {
      const backupPath = createBackupIfExists(configPath)
      const agyBin = findExecutable(['agy'])
      if (agyBin) {
        const res = await runCliCommand(agyBin, ['mcp', 'remove', BRIDGE_SERVER_NAME])
        if (res.ok) {
          return { ok: true, cli, configPath, backupPath }
        }
      }
      const fallback = removeJsonWinessEntry(configPath)
      return { ok: true, cli, configPath, backupPath: backupPath || fallback.backupPath }
    }

    if (cli === 'codex') {
      if (!fs.existsSync(configPath)) {
        return { ok: true, cli, configPath }
      }
      const backupPath = createBackupIfExists(configPath)
      const existing = fs.readFileSync(configPath, 'utf8')
      const { updated } = removeWinessFromToml(existing)
      const nextContent = updated.trimEnd() ? `${updated.trimEnd()}\n` : ''
      writeFileAtomic(configPath, nextContent)
      return { ok: true, cli, configPath, backupPath }
    }

    // cursor
    const { backupPath } = removeJsonWinessEntry(configPath)
    return { ok: true, cli, configPath, backupPath }
  } catch (err) {
    return {
      ok: false,
      cli,
      configPath,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
