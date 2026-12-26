import fs from 'fs'
import path from 'path'
import {
  SkillApplicabilityMode,
  SkillAuxFile,
  SkillRecord,
  SkillSavePayload,
  SkillSource,
  SkillTriggerMode
} from '../../renderer/src/types'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import { DEFAULT_SKILL_EMOJI, serializeSkillMarkdown } from './parser'

export const SKILLS_PATH = path.join(WINESS_DIR, 'skills.json')
export const SKILLS_DIR = path.join(WINESS_DIR, 'skills')
const MAX_AUX_READ_BYTES = 512 * 1024 // 512 KB

export interface SkillsStoreFile {
  version: 1
  updatedAt: string
  skills: SkillRecord[]
}

function isProbablyBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

export function sanitizeSkillId(skillId: string): string {
  const trimmed = (skillId || '').trim()
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..') || trimmed.includes('\0')) {
    throw new Error(`ID de skill inválido: "${skillId}"`)
  }
  const safe = path.basename(trimmed)
  if (!safe || safe === '.' || safe === '..') {
    throw new Error(`ID de skill inválido: "${skillId}"`)
  }
  return safe
}

export function sanitizeRelativeAuxPath(relativePath: string): string {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error('Caminho relativo de arquivo auxiliar inválido.')
  }
  if (relativePath.includes('\0')) {
    throw new Error('Caminho relativo contém caractere nulo inválido.')
  }

  const normalizedSlashes = relativePath.replace(/\\/g, '/').trim()
  if (
    !normalizedSlashes ||
    normalizedSlashes.startsWith('/') ||
    /^[A-Za-z]:/.test(normalizedSlashes) ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error(`Caminho absoluto não permitido: "${relativePath}"`)
  }

  const segments = normalizedSlashes.split('/').filter((seg) => seg.length > 0)
  if (segments.length === 0) {
    throw new Error(`Caminho relativo vazio: "${relativePath}"`)
  }

  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error(`Path traversal detectado no caminho: "${relativePath}"`)
    }
  }

  return segments.join('/')
}

function normalizeTrigger(trigger?: string): SkillTriggerMode {
  if (trigger === 'always' || trigger === 'manual' || trigger === 'auto') {
    return trigger
  }
  return 'auto'
}

export function resolveSkillApplicability(
  skill: Pick<Partial<SkillRecord>, 'appliesTo' | 'agentIds'>
): SkillApplicabilityMode {
  if (skill.appliesTo === 'all' || skill.appliesTo === 'linked') {
    return skill.appliesTo
  }
  const agentIds = Array.isArray(skill.agentIds) ? skill.agentIds : []
  return agentIds.length > 0 ? 'linked' : 'all'
}

export class SkillStorage {
  ensureDirs(): void {
    storageManager.ensureDir()
    if (!fs.existsSync(SKILLS_DIR)) {
      fs.mkdirSync(SKILLS_DIR, { recursive: true })
    }
  }

  getSkillDir(skillId: string): string {
    const safeId = sanitizeSkillId(skillId)
    return path.join(SKILLS_DIR, safeId)
  }

  resolveSkillFilePath(skillId: string, relativePath: string): {
    safeRelativePath: string
    fullPath: string
  } {
    const skillDir = path.resolve(this.getSkillDir(skillId))
    const safeRelativePath = sanitizeRelativeAuxPath(relativePath)
    const fullPath = path.resolve(skillDir, safeRelativePath)

    if (fullPath !== skillDir && !fullPath.startsWith(skillDir + path.sep)) {
      throw new Error(`Path traversal bloqueado: "${relativePath}"`)
    }

    return { safeRelativePath, fullPath }
  }

  private readStore(): SkillsStoreFile {
    this.ensureDirs()
    const nowIso = new Date().toISOString()
    if (!fs.existsSync(SKILLS_PATH)) {
      return { version: 1, updatedAt: nowIso, skills: [] }
    }
    try {
      const raw = fs.readFileSync(SKILLS_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as SkillsStoreFile
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.skills)
      ) {
        throw new Error('Malformed skills.json structure')
      }
      let migrated = false
      const normalizedSkills = parsed.skills.map((skill) => {
        if (skill.appliesTo === 'all' || skill.appliesTo === 'linked') {
          return skill
        }
        migrated = true
        return {
          ...skill,
          appliesTo: resolveSkillApplicability(skill)
        }
      })
      if (migrated) {
        try {
          this.writeStore(normalizedSkills)
        } catch (migrateErr) {
          console.warn('[Winess SkillStorage] Failed to persist appliesTo migration:', migrateErr)
        }
      }
      return {
        version: 1,
        updatedAt: parsed.updatedAt || nowIso,
        skills: normalizedSkills
      }
    } catch (err) {
      console.error('[Winess SkillStorage] Failed to read skills.json, archiving corrupt file:', err)
      try {
        const corruptPath = `${SKILLS_PATH}.corrupt-${Date.now()}`
        fs.renameSync(SKILLS_PATH, corruptPath)
      } catch (renameErr) {
        console.error('[Winess SkillStorage] Failed to rename corrupt skills.json:', renameErr)
      }
      return { version: 1, updatedAt: nowIso, skills: [] }
    }
  }

  private writeStore(skills: SkillRecord[]): SkillsStoreFile {
    this.ensureDirs()
    const store: SkillsStoreFile = {
      version: 1,
      updatedAt: new Date().toISOString(),
      skills
    }
    writeJsonAtomic(SKILLS_PATH, store)
    return store
  }

  private writeSkillMarkdownFile(skill: SkillRecord): void {
    const skillDir = this.getSkillDir(skill.id)
    if (!fs.existsSync(skillDir)) {
      fs.mkdirSync(skillDir, { recursive: true })
    }
    const mdPath = path.join(skillDir, 'SKILL.md')
    const content = serializeSkillMarkdown(skill)
    fs.writeFileSync(mdPath, content, 'utf-8')
  }

  private cleanupEmptyParentDirs(filePath: string, stopDir: string): void {
    const resolvedStop = path.resolve(stopDir)
    let current = path.dirname(path.resolve(filePath))
    while (current.startsWith(resolvedStop + path.sep)) {
      try {
        const entries = fs.readdirSync(current)
        if (entries.length === 0) {
          fs.rmdirSync(current)
          current = path.dirname(current)
        } else {
          break
        }
      } catch {
        break
      }
    }
  }

  private copyAuxEntriesToDisk(
    skillId: string,
    entries: Array<{ sourcePath: string; relativePath: string }>,
    existingFiles: SkillAuxFile[]
  ): SkillAuxFile[] {
    const skillDir = this.getSkillDir(skillId)
    if (!fs.existsSync(skillDir)) {
      fs.mkdirSync(skillDir, { recursive: true })
    }

    const fileMap = new Map<string, SkillAuxFile>()
    for (const f of existingFiles) {
      try {
        const safe = sanitizeRelativeAuxPath(f.relativePath)
        fileMap.set(safe, { relativePath: safe, size: f.size })
      } catch {
        // ignore invalid legacy entry
      }
    }

    for (const entry of entries) {
      if (!entry.sourcePath || !fs.existsSync(entry.sourcePath)) continue
      const stat = fs.statSync(entry.sourcePath)
      if (!stat.isFile()) continue

      const { safeRelativePath, fullPath } = this.resolveSkillFilePath(skillId, entry.relativePath)
      if (safeRelativePath.toLowerCase() === 'skill.md') continue

      const parentDir = path.dirname(fullPath)
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true })
      }
      fs.copyFileSync(entry.sourcePath, fullPath)
      const copiedStat = fs.statSync(fullPath)
      fileMap.set(safeRelativePath, {
        relativePath: safeRelativePath,
        size: copiedStat.size
      })
    }

    return Array.from(fileMap.values()).sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath)
    )
  }

  listSkills(): SkillRecord[] {
    return this.readStore().skills
  }

  getSkill(skillId: string): SkillRecord | null {
    if (!skillId) return null
    return this.listSkills().find((s) => s.id === skillId) || null
  }

  saveSkill(payload: SkillSavePayload): SkillRecord {
    const store = this.readStore()
    const nowIso = new Date().toISOString()
    const existingIndex = payload.id ? store.skills.findIndex((s) => s.id === payload.id) : -1
    const existing = existingIndex >= 0 ? store.skills[existingIndex] : null

    const id =
      existing?.id ||
      (payload.id ? sanitizeSkillId(payload.id) : `skill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)

    const skillDir = this.getSkillDir(id)
    if (!fs.existsSync(skillDir)) {
      fs.mkdirSync(skillDir, { recursive: true })
    }

    // Start from existing files or payload.files
    let currentFiles: SkillAuxFile[] = Array.isArray(payload.files)
      ? payload.files.map((f) => ({
          relativePath: sanitizeRelativeAuxPath(f.relativePath),
          size: f.size
        }))
      : existing?.files
        ? [...existing.files]
        : []

    // Remove requested aux files from disk and list
    if (Array.isArray(payload.removedAuxRelativePaths) && payload.removedAuxRelativePaths.length > 0) {
      const removedSet = new Set<string>()
      for (const rel of payload.removedAuxRelativePaths) {
        const { safeRelativePath, fullPath } = this.resolveSkillFilePath(id, rel)
        if (safeRelativePath.toLowerCase() === 'skill.md') continue
        removedSet.add(safeRelativePath)
        if (fs.existsSync(fullPath)) {
          try {
            fs.unlinkSync(fullPath)
            this.cleanupEmptyParentDirs(fullPath, skillDir)
          } catch (err) {
            console.warn(`[Winess SkillStorage] Failed to delete aux file ${fullPath}:`, err)
          }
        }
      }
      currentFiles = currentFiles.filter((f) => !removedSet.has(f.relativePath))
    }

    // Copy staged aux files from disk into ~/.winess/skills/<id>/
    if (Array.isArray(payload.stagedAuxFilePaths) && payload.stagedAuxFilePaths.length > 0) {
      const stagedEntries = payload.stagedAuxFilePaths
        .filter((p) => typeof p === 'string' && p.trim().length > 0)
        .map((sourcePath) => ({
          sourcePath,
          relativePath: path.basename(sourcePath)
        }))
      currentFiles = this.copyAuxEntriesToDisk(id, stagedEntries, currentFiles)
    }

    const source: SkillSource = payload.source || existing?.source || { kind: 'manual' }
    const agentIds = Array.isArray(payload.agentIds)
      ? Array.from(new Set(payload.agentIds.filter((a) => typeof a === 'string' && a.trim().length > 0)))
      : existing?.agentIds || []

    const appliesTo: SkillApplicabilityMode =
      payload.appliesTo === 'all' || payload.appliesTo === 'linked'
        ? payload.appliesTo
        : existing?.appliesTo === 'all' || existing?.appliesTo === 'linked'
          ? existing.appliesTo
          : agentIds.length > 0
            ? 'linked'
            : 'all'

    const record: SkillRecord = {
      id,
      name: (payload.name ?? existing?.name ?? 'Nova Skill').trim() || 'Nova Skill',
      emoji: (payload.emoji ?? existing?.emoji ?? DEFAULT_SKILL_EMOJI).trim() || DEFAULT_SKILL_EMOJI,
      whenToUse: (payload.whenToUse ?? existing?.whenToUse ?? '').trim(),
      scopeProjectId:
        payload.scopeProjectId !== undefined
          ? payload.scopeProjectId
          : existing?.scopeProjectId ?? null,
      trigger: normalizeTrigger(payload.trigger ?? existing?.trigger),
      appliesTo,
      enabled:
        payload.enabled !== undefined ? Boolean(payload.enabled) : existing?.enabled ?? true,
      agentIds,
      instructions: payload.instructions ?? existing?.instructions ?? '',
      files: currentFiles,
      source,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    }

    this.writeSkillMarkdownFile(record)

    const nextSkills = [...store.skills]
    if (existingIndex >= 0) {
      nextSkills[existingIndex] = record
    } else {
      nextSkills.push(record)
    }
    this.writeStore(nextSkills)
    return record
  }

  toggleSkill(skillId: string, enabled: boolean): SkillRecord {
    const store = this.readStore()
    const idx = store.skills.findIndex((s) => s.id === skillId)
    if (idx < 0) {
      throw new Error(`Skill não encontrada: ${skillId}`)
    }
    const updated: SkillRecord = {
      ...store.skills[idx],
      enabled: Boolean(enabled),
      updatedAt: new Date().toISOString()
    }
    store.skills[idx] = updated
    this.writeStore(store.skills)
    return updated
  }

  deleteSkill(skillId: string): boolean {
    const store = this.readStore()
    const filtered = store.skills.filter((s) => s.id !== skillId)
    const existed = filtered.length !== store.skills.length
    this.writeStore(filtered)

    try {
      const skillDir = this.getSkillDir(skillId)
      if (fs.existsSync(skillDir)) {
        fs.rmSync(skillDir, { recursive: true, force: true })
      }
    } catch (err) {
      console.warn(`[Winess SkillStorage] Failed to remove skill directory for ${skillId}:`, err)
    }

    return existed
  }

  addAuxFiles(skillId: string, sourceFilePaths: string[]): SkillRecord {
    const entries = (sourceFilePaths || [])
      .filter((p) => typeof p === 'string' && p.trim().length > 0)
      .map((sourcePath) => ({
        sourcePath,
        relativePath: path.basename(sourcePath)
      }))
    return this.copyAuxEntries(skillId, entries)
  }

  copyAuxEntries(
    skillId: string,
    entries: Array<{ sourcePath: string; relativePath: string }>
  ): SkillRecord {
    const store = this.readStore()
    const idx = store.skills.findIndex((s) => s.id === skillId)
    if (idx < 0) {
      throw new Error(`Skill não encontrada: ${skillId}`)
    }

    const existing = store.skills[idx]
    const nextFiles = this.copyAuxEntriesToDisk(skillId, entries, existing.files || [])
    const updated: SkillRecord = {
      ...existing,
      files: nextFiles,
      updatedAt: new Date().toISOString()
    }
    store.skills[idx] = updated
    this.writeStore(store.skills)
    return updated
  }

  removeAuxFile(skillId: string, relativePath: string): SkillRecord {
    const store = this.readStore()
    const idx = store.skills.findIndex((s) => s.id === skillId)
    if (idx < 0) {
      throw new Error(`Skill não encontrada: ${skillId}`)
    }

    const { safeRelativePath, fullPath } = this.resolveSkillFilePath(skillId, relativePath)
    if (safeRelativePath.toLowerCase() === 'skill.md') {
      throw new Error('Não é permitido remover o arquivo principal SKILL.md.')
    }

    const skillDir = this.getSkillDir(skillId)
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath)
      this.cleanupEmptyParentDirs(fullPath, skillDir)
    }

    const existing = store.skills[idx]
    const updated: SkillRecord = {
      ...existing,
      files: (existing.files || []).filter((f) => f.relativePath !== safeRelativePath),
      updatedAt: new Date().toISOString()
    }
    store.skills[idx] = updated
    this.writeStore(store.skills)
    return updated
  }

  readAuxFile(
    skillId: string,
    relativePath: string
  ): { content: string; relativePath: string; isBinary?: boolean } {
    const { safeRelativePath, fullPath } = this.resolveSkillFilePath(skillId, relativePath)
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      throw new Error(`Arquivo auxiliar não encontrado: ${safeRelativePath}`)
    }

    const buf = fs.readFileSync(fullPath)
    if (isProbablyBinary(buf)) {
      return {
        content: '',
        relativePath: safeRelativePath,
        isBinary: true
      }
    }

    const truncated = buf.length > MAX_AUX_READ_BYTES ? buf.subarray(0, MAX_AUX_READ_BYTES) : buf
    return {
      content: truncated.toString('utf-8'),
      relativePath: safeRelativePath,
      isBinary: false
    }
  }

  cleanupAgentReference(agentId: string): number {
    if (!agentId) return 0
    const store = this.readStore()
    let modified = 0
    const nowIso = new Date().toISOString()

    const nextSkills = store.skills.map((skill) => {
      if (!Array.isArray(skill.agentIds) || !skill.agentIds.includes(agentId)) {
        return skill
      }
      modified++
      return {
        ...skill,
        agentIds: skill.agentIds.filter((id) => id !== agentId),
        updatedAt: nowIso
      }
    })

    if (modified > 0) {
      this.writeStore(nextSkills)
    }
    return modified
  }
}

export const skillStorage = new SkillStorage()
