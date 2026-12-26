import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { AgentId, AgentInfo } from '../../renderer/src/types'

interface AgentCatalogEntry {
  id: AgentId
  name: string
  binaries: string[]
  description: string
}

export const AGENT_CATALOG: AgentCatalogEntry[] = [
  {
    id: 'cursor',
    name: 'Cursor Agent',
    binaries: ['cursor-agent'],
    description: 'Local Cursor IDE CLI agent supporting headless execution (--print) and local tools.'
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    binaries: ['gemini'],
    description: 'Official Google Gemini CLI for code analysis, multimodal reasoning, and automation.'
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    binaries: ['codex'],
    description: 'OpenAI terminal coding agent with non-interactive execution mode (codex exec).'
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    binaries: ['agy', 'antigravity'],
    description: 'Google Antigravity CLI harness for advanced agentic software development.'
  },
  {
    id: 'claude',
    name: 'Claude Code',
    binaries: ['claude'],
    description: 'Official Anthropic CLI for agentic software engineering and contextual refactoring.'
  }
]

export function getEnhancedPathEnv(): string {
  const home = os.homedir()
  const extraDirs: string[] = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.bun', 'bin'),
    '/snap/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin'
  ]

  // Include NVM node bin directories if present (highest semver first)
  const nvmVersionsDir = path.join(home, '.nvm', 'versions', 'node')
  if (fs.existsSync(nvmVersionsDir)) {
    try {
      const versions = fs.readdirSync(nvmVersionsDir).sort((a, b) =>
        b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' })
      )
      const nvmBinDirs: string[] = []
      for (const ver of versions) {
        const binDir = path.join(nvmVersionsDir, ver, 'bin')
        if (fs.existsSync(binDir)) {
          nvmBinDirs.push(binDir)
        }
      }
      extraDirs.unshift(...nvmBinDirs)
    } catch {
      // ignore directory read errors
    }
  }

  const currentPath = process.env.PATH ? process.env.PATH.split(path.delimiter) : []
  const merged = Array.from(new Set([...extraDirs, ...currentPath]))
  return merged.join(path.delimiter)
}

const VERSION_ERROR_LINE_REGEX =
  /^(error|err|fatal|usage:|unknown|cannot|failed|not found|command not found|enoent|permission denied|snap-confine)/i

function isRejectedExecutablePath(agentId: AgentId, executablePath: string): boolean {
  const normalized = path.normalize(executablePath)
  if (normalized === '/snap/bin/cursor') {
    return true
  }
  if (agentId === 'cursor') {
    const base = path.basename(normalized).toLowerCase().replace(/\.(exe|cmd|bat)$/, '')
    if (base !== 'cursor-agent') {
      return true
    }
  }
  return false
}

function resolveExecutableInPath(
  binaryName: string,
  searchPath: string,
  agentId?: AgentId
): string | null {
  const dirs = searchPath.split(path.delimiter)
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']

  for (const dir of dirs) {
    if (!dir) continue
    for (const ext of extensions) {
      const fullPath = path.join(dir, binaryName + ext)
      if (agentId && isRejectedExecutablePath(agentId, fullPath)) {
        continue
      }
      try {
        const stat = fs.statSync(fullPath)
        if (stat.isFile()) {
          fs.accessSync(fullPath, fs.constants.X_OK)
          return fullPath
        }
      } catch {
        // continue searching
      }
    }
  }
  return null
}

function extractVersionLine(output: string): string | null {
  const lines = (output || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.toLowerCase().startsWith('tip:'))

  if (lines.length === 0) return null
  const first = lines[0]
  if (VERSION_ERROR_LINE_REGEX.test(first)) {
    return null
  }
  return first.slice(0, 80)
}

function checkBinaryVersion(
  executablePath: string,
  enhancedPath: string
): Promise<{ ok: boolean; version: string | null }> {
  return new Promise((resolve) => {
    execFile(
      executablePath,
      ['--version'],
      {
        timeout: 3500,
        env: {
          ...process.env,
          PATH: enhancedPath,
          CI: 'true',
          TERM: 'dumb'
        }
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            ok: false,
            version: null
          })
          return
        }

        const versionLine = extractVersionLine(stdout) || extractVersionLine(stderr)
        if (!versionLine) {
          resolve({
            ok: false,
            version: null
          })
          return
        }

        resolve({
          ok: true,
          version: versionLine
        })
      }
    )
  })
}

export async function scanLocalAgents(enabledAgentIds?: AgentId[]): Promise<AgentInfo[]> {
  const enhancedPath = getEnhancedPathEnv()

  const results = await Promise.all(
    AGENT_CATALOG.map(async (entry): Promise<AgentInfo> => {
      let foundBinary: string = entry.binaries[0]
      let resolvedPath: string | null = null
      let verifiedVersion: string | null = null

      for (const candidate of entry.binaries) {
        const candidatePath = resolveExecutableInPath(candidate, enhancedPath, entry.id)
        if (!candidatePath) continue
        if (isRejectedExecutablePath(entry.id, candidatePath)) continue

        const check = await checkBinaryVersion(candidatePath, enhancedPath)
        if (check.ok && check.version) {
          foundBinary = candidate
          resolvedPath = candidatePath
          verifiedVersion = check.version
          break
        }
      }

      if (!resolvedPath || !verifiedVersion) {
        return {
          id: entry.id,
          name: entry.name,
          command: entry.binaries[0],
          resolvedPath: null,
          available: false,
          version: null,
          description: entry.description,
          enabled: false,
          quotaStatus: 'unavailable'
        }
      }

      const isEnabled = enabledAgentIds ? enabledAgentIds.includes(entry.id) : true

      return {
        id: entry.id,
        name: entry.name,
        command: foundBinary,
        resolvedPath,
        available: true,
        version: verifiedVersion,
        description: entry.description,
        enabled: isEnabled,
        quotaStatus: 'ready'
      }
    })
  )

  return results
}
