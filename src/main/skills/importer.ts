import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  DetectedSkillPreview,
  SkillAuxFile,
  SkillImportDetectPayload,
  SkillImportDetectResult,
  SkillImportExecutePayload,
  SkillRecord,
  SkillSource,
  SkillTriggerMode
} from '../../renderer/src/types'
import { parseSkillMarkdown } from './parser'
import { sanitizeRelativeAuxPath, skillStorage } from './storage'

const GIT_CLONE_TIMEOUT_MS = 30_000
const URL_FETCH_TIMEOUT_MS = 15_000
const IGNORED_SCAN_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'out', 'build', '.cache'])

export interface ParsedGitInput {
  cloneUrl: string
  displayRepoUrl: string
  branch?: string
  subpath?: string
}

interface ScannedSkillCandidate {
  preview: DetectedSkillPreview
  trigger: SkillTriggerMode
  skillDirAbs: string
  auxEntries: Array<{ sourcePath: string; relativePath: string; size: number }>
}

function cleanSubpath(raw?: string): string | undefined {
  if (!raw) return undefined
  let cleaned = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!cleaned) return undefined
  if (/^skill\.md$/i.test(cleaned)) return undefined
  cleaned = cleaned.replace(/\/skill\.md$/i, '')
  cleaned = cleaned.replace(/^\/+|\/+$/g, '')
  if (!cleaned) return undefined
  return sanitizeRelativeAuxPath(cleaned)
}

export function parseGitInput(repoInput: string, subpathInput?: string): ParsedGitInput {
  const raw = (repoInput || '').trim()
  if (!raw) {
    throw new Error('Informe a URL ou caminho do repositório Git.')
  }

  const explicitSubpath = cleanSubpath(subpathInput)

  // 1. Local file:// URL
  if (raw.startsWith('file://')) {
    return {
      cloneUrl: raw,
      displayRepoUrl: raw,
      subpath: explicitSubpath
    }
  }

  // 2. Local filesystem path (/..., ./..., ../..., ~/..., or existing directory)
  if (
    raw.startsWith('/') ||
    raw.startsWith('./') ||
    raw.startsWith('../') ||
    raw.startsWith('~/') ||
    /^[A-Za-z]:[\\/]/.test(raw)
  ) {
    const expanded = raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(2)) : raw
    const resolved = path.resolve(expanded)
    return {
      cloneUrl: resolved,
      displayRepoUrl: raw,
      subpath: explicitSubpath
    }
  }

  // 3. SSH Git URL (git@github.com:org/repo.git)
  if (/^git@[^:]+:.+/.test(raw) || raw.startsWith('ssh://')) {
    return {
      cloneUrl: raw,
      displayRepoUrl: raw,
      subpath: explicitSubpath
    }
  }

  // 4. Shorthand org/repo (e.g., anthropics/skills)
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(raw)) {
    const repoClean = raw.endsWith('.git') ? raw : `${raw}.git`
    return {
      cloneUrl: `https://github.com/${repoClean}`,
      displayRepoUrl: `https://github.com/${raw.replace(/\.git$/, '')}`,
      subpath: explicitSubpath
    }
  }

  // 5. HTTP(S) or host-prefixed URL (e.g. github.com/org/repo.git, https://github.com/org/repo/tree/main/skills/foo)
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  let parsedUrl: URL
  try {
    parsedUrl = new URL(withProtocol)
  } catch {
    throw new Error(`Endereço Git inválido: "${repoInput}"`)
  }

  const host = parsedUrl.host
  const pathSegments = parsedUrl.pathname.split('/').filter(Boolean)

  // GitHub / GitLab tree or blob URLs: /<org>/<repo>/tree/<branch>/<subpath...>
  if (
    pathSegments.length >= 4 &&
    (pathSegments[2] === 'tree' || pathSegments[2] === 'blob')
  ) {
    const org = pathSegments[0]
    const repo = pathSegments[1].replace(/\.git$/, '')
    const branch = pathSegments[3]
    const restPath = pathSegments.slice(4).join('/')
    const derivedSubpath = cleanSubpath(restPath)
    const cloneUrl = `${parsedUrl.protocol}//${host}/${org}/${repo}.git`
    return {
      cloneUrl,
      displayRepoUrl: `${parsedUrl.protocol}//${host}/${org}/${repo}`,
      branch,
      subpath: explicitSubpath ?? derivedSubpath
    }
  }

  if (pathSegments.length >= 2) {
    const org = pathSegments[0]
    const repoRaw = pathSegments[1]
    const repoBase = repoRaw.replace(/\.git$/, '')
    const cloneUrl =
      pathSegments.length === 2
        ? `${parsedUrl.protocol}//${host}/${org}/${repoBase}.git`
        : withProtocol
    return {
      cloneUrl,
      displayRepoUrl: `${parsedUrl.protocol}//${host}/${org}/${repoBase}`,
      subpath: explicitSubpath
    }
  }

  return {
    cloneUrl: withProtocol,
    displayRepoUrl: withProtocol,
    subpath: explicitSubpath
  }
}

function findSkillMdInDir(dirPath: string): string | null {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
    const exact = entries.find((e) => e.isFile() && e.name === 'SKILL.md')
    if (exact) return path.join(dirPath, exact.name)
    const caseInsensitive = entries.find((e) => e.isFile() && e.name.toLowerCase() === 'skill.md')
    if (caseInsensitive) return path.join(dirPath, caseInsensitive.name)
    return null
  } catch {
    return null
  }
}

function collectAuxFilesRecursively(
  skillDirAbs: string,
  currentDirAbs = skillDirAbs,
  relPrefix = ''
): Array<{ sourcePath: string; relativePath: string; size: number }> {
  const results: Array<{ sourcePath: string; relativePath: string; size: number }> = []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(currentDirAbs, { withFileTypes: true })
  } catch {
    return results
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED_SCAN_DIRS.has(entry.name)) continue
    if (entry.isSymbolicLink()) continue

    const absPath = path.join(currentDirAbs, entry.name)
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name

    if (entry.isDirectory()) {
      results.push(...collectAuxFilesRecursively(skillDirAbs, absPath, relPath))
    } else if (entry.isFile()) {
      if (!relPrefix && entry.name.toLowerCase() === 'skill.md') {
        continue
      }
      try {
        const safeRel = sanitizeRelativeAuxPath(relPath)
        const stat = fs.statSync(absPath)
        results.push({
          sourcePath: absPath,
          relativePath: safeRel,
          size: stat.size
        })
      } catch {
        // skip unsafe or unreadable files
      }
    }
  }

  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}

function buildCandidateFromDir(
  skillDirAbs: string,
  skillMdPath: string,
  subpath: string | undefined,
  baseSource: SkillSource
): ScannedSkillCandidate {
  const raw = fs.readFileSync(skillMdPath, 'utf-8')
  const fallbackName = path.basename(skillDirAbs) || 'Imported Skill'
  const parsed = parseSkillMarkdown(raw, fallbackName)
  const auxEntries = collectAuxFilesRecursively(skillDirAbs)
  const files: SkillAuxFile[] = auxEntries.map((e) => ({
    relativePath: e.relativePath,
    size: e.size
  }))

  const source: SkillSource = {
    ...baseSource,
    subpath: subpath ?? baseSource.subpath
  }

  return {
    preview: {
      name: parsed.name,
      emoji: parsed.emoji,
      whenToUse: parsed.whenToUse,
      instructions: parsed.instructions,
      files,
      subpath,
      source
    },
    trigger: parsed.trigger,
    skillDirAbs,
    auxEntries
  }
}

function scanDirectoryForSkills(
  rootDir: string,
  baseSource: SkillSource,
  explicitSubpath?: string
): ScannedSkillCandidate[] {
  const resolvedRoot = path.resolve(rootDir)

  if (explicitSubpath) {
    const safeSub = sanitizeRelativeAuxPath(explicitSubpath)
    const targetDir = path.resolve(resolvedRoot, safeSub)
    if (targetDir !== resolvedRoot && !targetDir.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`Subpath inválido: "${explicitSubpath}"`)
    }
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      throw new Error(`Subpath não encontrado no repositório: "${safeSub}"`)
    }
    const mdPath = findSkillMdInDir(targetDir)
    if (!mdPath) {
      throw new Error(`Arquivo SKILL.md não encontrado em "${safeSub}".`)
    }
    return [buildCandidateFromDir(targetDir, mdPath, safeSub, baseSource)]
  }

  // 1. Check root SKILL.md first
  const rootMd = findSkillMdInDir(resolvedRoot)
  if (rootMd) {
    return [buildCandidateFromDir(resolvedRoot, rootMd, undefined, baseSource)]
  }

  // 2. Scan subdirectories up to depth 2
  const candidates: ScannedSkillCandidate[] = []

  const scanLevel = (dirAbs: string, relPrefix: string, depth: number): void => {
    if (depth > 2) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('.') || IGNORED_SCAN_DIRS.has(entry.name)) continue

      const childAbs = path.join(dirAbs, entry.name)
      const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      const mdPath = findSkillMdInDir(childAbs)
      if (mdPath) {
        candidates.push(buildCandidateFromDir(childAbs, mdPath, childRel, baseSource))
        // Do not descend into a matched skill dir; its children are aux files
      } else if (depth < 2) {
        scanLevel(childAbs, childRel, depth + 1)
      }
    }
  }

  scanLevel(resolvedRoot, '', 1)

  if (candidates.length === 0) {
    throw new Error('Nenhum arquivo SKILL.md encontrado na raiz ou subpastas (até profundidade 2).')
  }

  return candidates.sort((a, b) => (a.preview.subpath || '').localeCompare(b.preview.subpath || ''))
}

function runGitClone(cloneUrl: string, targetDir: string, branch?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = ['clone', '--depth', '1']
    if (branch) {
      args.push('--branch', branch)
    }
    args.push(cloneUrl, targetDir)

    execFile(
      'git',
      args,
      {
        timeout: GIT_CLONE_TIMEOUT_MS,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0'
        }
      },
      (error, _stdout, stderr) => {
        if (error) {
          const detail = (stderr || error.message || 'Falha ao clonar repositório Git.').trim()
          reject(new Error(`Erro ao clonar repositório Git: ${detail}`))
          return
        }
        resolve()
      }
    )
  })
}

function filterCandidatesBySelection(
  candidates: ScannedSkillCandidate[],
  selectedSubpaths?: string[]
): ScannedSkillCandidate[] {
  if (!Array.isArray(selectedSubpaths) || selectedSubpaths.length === 0) {
    return candidates
  }
  const selectedSet = new Set(selectedSubpaths.map((s) => (s || '').trim()))
  const filtered = candidates.filter((c) => selectedSet.has(c.preview.subpath || ''))
  return filtered.length > 0 ? filtered : candidates
}

function persistCandidates(
  candidates: ScannedSkillCandidate[],
  scopeProjectId: string | null
): SkillRecord[] {
  const importedAt = new Date().toISOString()
  const savedSkills: SkillRecord[] = []

  for (const candidate of candidates) {
    const saved = skillStorage.saveSkill({
      name: candidate.preview.name,
      emoji: candidate.preview.emoji,
      whenToUse: candidate.preview.whenToUse,
      scopeProjectId,
      trigger: candidate.trigger,
      appliesTo: 'all',
      enabled: true,
      agentIds: [],
      instructions: candidate.preview.instructions,
      source: {
        ...candidate.preview.source,
        importedAt
      }
    })

    if (candidate.auxEntries.length > 0) {
      const withAux = skillStorage.copyAuxEntries(
        saved.id,
        candidate.auxEntries.map((e) => ({
          sourcePath: e.sourcePath,
          relativePath: e.relativePath
        }))
      )
      savedSkills.push(withAux)
    } else {
      savedSkills.push(saved)
    }
  }

  return savedSkills
}

export async function detectFromGit(payload: {
  repoUrl: string
  subpath?: string
}): Promise<SkillImportDetectResult> {
  let tempDir: string | null = null
  try {
    const parsed = parseGitInput(payload.repoUrl, payload.subpath)
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-skill-'))
    await runGitClone(parsed.cloneUrl, tempDir, parsed.branch)

    const baseSource: SkillSource = {
      kind: 'git',
      repoUrl: parsed.displayRepoUrl,
      branch: parsed.branch,
      subpath: parsed.subpath
    }
    const candidates = scanDirectoryForSkills(tempDir, baseSource, parsed.subpath)
    return {
      ok: true,
      skills: candidates.map((c) => c.preview)
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (tempDir && fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true })
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

export async function importFromGit(payload: {
  repoUrl: string
  subpath?: string
  scopeProjectId?: string | null
  selectedSubpaths?: string[]
}): Promise<{ ok: boolean; skills?: SkillRecord[]; error?: string }> {
  let tempDir: string | null = null
  try {
    const parsed = parseGitInput(payload.repoUrl, payload.subpath)
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-skill-'))
    await runGitClone(parsed.cloneUrl, tempDir, parsed.branch)

    const baseSource: SkillSource = {
      kind: 'git',
      repoUrl: parsed.displayRepoUrl,
      branch: parsed.branch,
      subpath: parsed.subpath
    }
    const candidates = scanDirectoryForSkills(tempDir, baseSource, parsed.subpath)
    const selected = filterCandidatesBySelection(candidates, payload.selectedSubpaths)
    const saved = persistCandidates(selected, payload.scopeProjectId ?? null)

    return {
      ok: true,
      skills: saved
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (tempDir && fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true })
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

export function convertToRawUrl(inputUrl: string): string {
  const trimmed = (inputUrl || '').trim()
  if (!trimmed) {
    throw new Error('Informe uma URL válida para o arquivo SKILL.md.')
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`URL inválida: "${inputUrl}"`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('A URL deve usar protocolo http:// ou https://.')
  }

  // Convert github.com/<org>/<repo>/blob/<branch>/<path> -> raw.githubusercontent.com/<org>/<repo>/<branch>/<path>
  if (parsed.hostname === 'github.com' || parsed.hostname === 'www.github.com') {
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length >= 5 && segments[2] === 'blob') {
      const org = segments[0]
      const repo = segments[1]
      const branch = segments[3]
      const filePath = segments.slice(4).join('/')
      return `https://raw.githubusercontent.com/${org}/${repo}/${branch}/${filePath}`
    }
  }

  return parsed.toString()
}

function deriveFallbackNameFromUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr)
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length === 0) return 'Imported Skill'
    const last = segments[segments.length - 1]
    if (last.toLowerCase() === 'skill.md' && segments.length >= 2) {
      return decodeURIComponent(segments[segments.length - 2])
    }
    return decodeURIComponent(last.replace(/\.md$/i, '')) || 'Imported Skill'
  } catch {
    return 'Imported Skill'
  }
}

export async function detectFromUrl(payload: { url: string }): Promise<SkillImportDetectResult> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), URL_FETCH_TIMEOUT_MS)

  try {
    const rawUrl = convertToRawUrl(payload.url)
    const response = await fetch(rawUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'text/plain, text/markdown, */*'
      }
    })

    if (!response.ok) {
      return {
        ok: false,
        error: `Falha ao baixar URL (HTTP ${response.status} ${response.statusText}).`
      }
    }

    const content = await response.text()
    if (!content.trim()) {
      return {
        ok: false,
        error: 'O conteúdo retornado pela URL está vazio.'
      }
    }

    const fallbackName = deriveFallbackNameFromUrl(rawUrl)
    const parsed = parseSkillMarkdown(content, fallbackName)
    const preview: DetectedSkillPreview = {
      name: parsed.name,
      emoji: parsed.emoji,
      whenToUse: parsed.whenToUse,
      instructions: parsed.instructions,
      files: [],
      source: {
        kind: 'url',
        url: rawUrl
      }
    }

    return {
      ok: true,
      skills: [preview]
    }
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Tempo limite excedido ao baixar a URL (15s).'
        : err instanceof Error
          ? err.message
          : String(err)
    return {
      ok: false,
      error: message
    }
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function importFromUrl(payload: {
  url: string
  scopeProjectId?: string | null
}): Promise<{ ok: boolean; skills?: SkillRecord[]; error?: string }> {
  const detected = await detectFromUrl({ url: payload.url })
  if (!detected.ok || !detected.skills || detected.skills.length === 0) {
    return {
      ok: false,
      error: detected.error || 'Não foi possível importar skill da URL.'
    }
  }

  const preview = detected.skills[0]
  const saved = skillStorage.saveSkill({
    name: preview.name,
    emoji: preview.emoji,
    whenToUse: preview.whenToUse,
    scopeProjectId: payload.scopeProjectId ?? null,
    trigger: 'auto',
    appliesTo: 'all',
    enabled: true,
    agentIds: [],
    instructions: preview.instructions,
    source: {
      ...preview.source,
      importedAt: new Date().toISOString()
    }
  })

  return {
    ok: true,
    skills: [saved]
  }
}

export async function detectFromFolder(payload: {
  folderPath: string
}): Promise<SkillImportDetectResult> {
  try {
    const folder = (payload.folderPath || '').trim()
    if (!folder) {
      return { ok: false, error: 'Selecione uma pasta local.' }
    }
    const resolved = path.resolve(folder)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return { ok: false, error: `Pasta não encontrada: "${resolved}"` }
    }

    const baseSource: SkillSource = {
      kind: 'folder',
      originalPath: resolved
    }
    const candidates = scanDirectoryForSkills(resolved, baseSource)
    return {
      ok: true,
      skills: candidates.map((c) => c.preview)
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function importFromFolder(payload: {
  folderPath: string
  scopeProjectId?: string | null
  selectedSubpaths?: string[]
}): Promise<{ ok: boolean; skills?: SkillRecord[]; error?: string }> {
  try {
    const folder = (payload.folderPath || '').trim()
    if (!folder) {
      return { ok: false, error: 'Selecione uma pasta local.' }
    }
    const resolved = path.resolve(folder)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return { ok: false, error: `Pasta não encontrada: "${resolved}"` }
    }

    const baseSource: SkillSource = {
      kind: 'folder',
      originalPath: resolved
    }
    const candidates = scanDirectoryForSkills(resolved, baseSource)
    const selected = filterCandidatesBySelection(candidates, payload.selectedSubpaths)
    const saved = persistCandidates(selected, payload.scopeProjectId ?? null)

    return {
      ok: true,
      skills: saved
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function detectSkillImport(
  payload: SkillImportDetectPayload
): Promise<SkillImportDetectResult> {
  if (payload.kind === 'git') {
    return detectFromGit({ repoUrl: payload.repoUrl || '', subpath: payload.subpath })
  }
  if (payload.kind === 'url') {
    return detectFromUrl({ url: payload.url || '' })
  }
  if (payload.kind === 'folder') {
    return detectFromFolder({ folderPath: payload.folderPath || '' })
  }
  return { ok: false, error: `Tipo de importação não suportado: ${String(payload.kind)}` }
}

export async function executeSkillImport(
  payload: SkillImportExecutePayload
): Promise<{ ok: boolean; skills?: SkillRecord[]; error?: string }> {
  if (payload.kind === 'git') {
    return importFromGit({
      repoUrl: payload.repoUrl || '',
      subpath: payload.subpath,
      scopeProjectId: payload.scopeProjectId,
      selectedSubpaths: payload.selectedSubpaths
    })
  }
  if (payload.kind === 'url') {
    return importFromUrl({
      url: payload.url || '',
      scopeProjectId: payload.scopeProjectId
    })
  }
  if (payload.kind === 'folder') {
    return importFromFolder({
      folderPath: payload.folderPath || '',
      scopeProjectId: payload.scopeProjectId,
      selectedSubpaths: payload.selectedSubpaths
    })
  }
  return { ok: false, error: `Tipo de importação não suportado: ${String(payload.kind)}` }
}
