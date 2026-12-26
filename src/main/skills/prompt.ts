import fs from 'fs'
import path from 'path'
import { SkillRecord } from '../../renderer/src/types'
import { resolveSkillApplicability, skillStorage } from './storage'

const MAX_SINGLE_SKILL_CHARS = 16 * 1024 // 16 KB per skill instructions
const MAX_TOTAL_SKILLS_CHARS = 64 * 1024 // 64 KB total skills budget

export interface SkillResolutionContext {
  projectId?: string | null
  agentProfileId?: string | null
}

export function resolveApplicableSkills(context: SkillResolutionContext = {}): SkillRecord[] {
  const { projectId, agentProfileId } = context
  const allSkills = skillStorage.listSkills()

  return allSkills.filter((skill) => {
    if (!skill.enabled) return false

    // Scope check: global (null) OR matches active projectId
    const matchesScope =
      skill.scopeProjectId === null ||
      (Boolean(projectId) && skill.scopeProjectId === projectId)
    if (!matchesScope) return false

    // Applicability check:
    // - 'all': applies to all agents and general chat within scope.
    // - 'linked': applies ONLY to explicitly linked agent profiles (never to general chat,
    //   and never to any agent if agentIds is empty).
    const applicability = resolveSkillApplicability(skill)
    if (applicability === 'all') {
      return true
    }

    const boundAgents = Array.isArray(skill.agentIds) ? skill.agentIds : []
    if (!agentProfileId) return false
    return boundAgents.includes(agentProfileId)
  })
}

export function buildSkillsSection(context: SkillResolutionContext = {}): string {
  const skills = resolveApplicableSkills(context)
  if (skills.length === 0) return ''

  const lines: string[] = ['<WINESS_SKILLS>']
  let totalCharsUsed = 0

  for (const skill of skills) {
    const header = `### ${skill.emoji || '✨'} ${skill.name} [trigger: ${skill.trigger}]`
    const whenLine = skill.whenToUse ? `Quando usar: ${skill.whenToUse}` : ''
    const rawInstructions = (skill.instructions || '').trim()

    let instructionBlock = ''
    if (rawInstructions) {
      const remaining = MAX_TOTAL_SKILLS_CHARS - totalCharsUsed
      if (remaining <= 0) {
        instructionBlock = '[instruções omitidas: limite agregado de 64 KB atingido]'
      } else {
        const limit = Math.min(MAX_SINGLE_SKILL_CHARS, remaining)
        if (rawInstructions.length > limit) {
          instructionBlock = `${rawInstructions.slice(0, limit)}\n...[truncado]`
          totalCharsUsed += limit
        } else {
          instructionBlock = rawInstructions
          totalCharsUsed += rawInstructions.length
        }
      }
    }

    lines.push(header)
    if (whenLine) {
      lines.push(whenLine)
    }
    if (instructionBlock) {
      lines.push(instructionBlock)
    }

    if (Array.isArray(skill.files) && skill.files.length > 0) {
      const skillDir = skillStorage.getSkillDir(skill.id)
      lines.push('Arquivos auxiliares:')
      for (const file of skill.files) {
        const absPath = path.join(skillDir, file.relativePath)
        lines.push(`- ${file.relativePath} (${absPath})`)
      }
    }

    lines.push('')
  }

  lines.push('</WINESS_SKILLS>')
  return lines.join('\n')
}

export function getApplicableSkillDirectories(context: SkillResolutionContext = {}): string[] {
  const skills = resolveApplicableSkills(context)
  const dirs: string[] = []
  const seen = new Set<string>()

  for (const skill of skills) {
    if (!Array.isArray(skill.files) || skill.files.length === 0) continue
    try {
      const skillDir = skillStorage.getSkillDir(skill.id)
      if (seen.has(skillDir)) continue
      if (fs.existsSync(skillDir) && fs.statSync(skillDir).isDirectory()) {
        seen.add(skillDir)
        dirs.push(skillDir)
      }
    } catch {
      // ignore inaccessible directories
    }
  }

  return dirs
}
