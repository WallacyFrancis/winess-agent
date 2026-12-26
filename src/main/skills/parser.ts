import { SkillTriggerMode } from '../../renderer/src/types'

export const DEFAULT_SKILL_EMOJI = '✨'

export interface ParsedSkillMarkdown {
  name: string
  emoji: string
  whenToUse: string
  trigger: SkillTriggerMode
  instructions: string
}

function unquoteYamlValue(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        return JSON.parse(trimmed)
      } catch {
        return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n')
      }
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'")
    }
  }
  return trimmed
}

function parseSimpleYamlFrontmatter(yamlBlock: string): Record<string, string> {
  const result: Record<string, string> = {}
  const lines = yamlBlock.replace(/\r\n/g, '\n').split('\n')

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      i++
      continue
    }

    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!match) {
      i++
      continue
    }

    const key = match[1].trim()
    const rawRest = match[2].trim()

    // Support YAML multiline block scalars (|, |-, >, >-)
    if (rawRest === '|' || rawRest === '|-' || rawRest === '>' || rawRest === '>-') {
      const isFolded = rawRest.startsWith('>')
      const blockLines: string[] = []
      i++
      let baseIndent: number | null = null
      while (i < lines.length) {
        const nextLine = lines[i]
        if (nextLine.trim() === '') {
          blockLines.push('')
          i++
          continue
        }
        const indentMatch = nextLine.match(/^(\s+)/)
        if (!indentMatch) break
        const indentLen = indentMatch[1].length
        if (baseIndent === null) baseIndent = indentLen
        if (indentLen < baseIndent) break
        blockLines.push(nextLine.slice(baseIndent))
        i++
      }
      const joined = isFolded
        ? blockLines
            .join('\n')
            .replace(/([^\n])\n([^\n])/g, '$1 $2')
            .trim()
        : blockLines.join('\n').trim()
      result[key] = joined
      continue
    }

    result[key] = unquoteYamlValue(rawRest)
    i++
  }

  return result
}

function normalizeTriggerMode(value?: string): SkillTriggerMode {
  const lower = (value || '').trim().toLowerCase()
  if (lower === 'always' || lower === 'manual' || lower === 'auto') {
    return lower
  }
  return 'auto'
}

function extractFirstHeading(markdown: string): string | null {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let inCodeFence = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence) continue
    const headingMatch = trimmed.match(/^#\s+(.+?)\s*#*$/)
    if (headingMatch && headingMatch[1].trim()) {
      return headingMatch[1].trim()
    }
  }
  return null
}

function extractFirstParagraph(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let inCodeFence = false
  const paragraphLines: string[] = []

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeFence = !inCodeFence
      if (paragraphLines.length > 0) break
      continue
    }
    if (inCodeFence) continue

    if (!trimmed) {
      if (paragraphLines.length > 0) break
      continue
    }

    // Skip headings, horizontal rules, and HTML comments when looking for the first paragraph
    if (
      /^#{1,6}\s+/.test(trimmed) ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
      /^<!--.*-->$/.test(trimmed)
    ) {
      if (paragraphLines.length > 0) break
      continue
    }

    paragraphLines.push(trimmed)
  }

  const paragraph = paragraphLines.join(' ').trim()
  return paragraph.length > 300 ? `${paragraph.slice(0, 297)}...` : paragraph
}

export function parseSkillMarkdown(raw: string, fallbackName: string): ParsedSkillMarkdown {
  const normalized = (raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  let frontmatter: Record<string, string> = {}
  let body = normalized

  const fmMatch = normalized.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/)
  if (fmMatch) {
    frontmatter = parseSimpleYamlFrontmatter(fmMatch[1])
    body = fmMatch[2]
  } else {
    // Handle empty frontmatter `---\n---`
    const emptyFmMatch = normalized.match(/^---[ \t]*\n---[ \t]*(?:\n|$)([\s\S]*)$/)
    if (emptyFmMatch) {
      body = emptyFmMatch[1]
    }
  }

  const trimmedBody = body.trim()
  const fallbackClean = (fallbackName || 'Nova Skill').trim() || 'Nova Skill'

  const name = (
    frontmatter.name ||
    frontmatter.title ||
    extractFirstHeading(trimmedBody) ||
    fallbackClean
  ).trim()

  const whenToUse = (
    frontmatter.description ||
    frontmatter.whenToUse ||
    frontmatter.when_to_use ||
    extractFirstParagraph(trimmedBody) ||
    ''
  ).trim()

  const emoji = (frontmatter.emoji || DEFAULT_SKILL_EMOJI).trim() || DEFAULT_SKILL_EMOJI
  const trigger = normalizeTriggerMode(frontmatter.trigger)

  return {
    name,
    emoji,
    whenToUse,
    trigger,
    instructions: trimmedBody
  }
}

function formatYamlScalar(value: string): string {
  const clean = (value || '').replace(/\r\n/g, '\n')
  // Use JSON double-quoted string when value contains special YAML characters, newlines, or leading/trailing whitespace
  if (
    clean === '' ||
    /[:#\[\]{}&*!|>'"%@`\n]/.test(clean) ||
    /^\s|\s$/.test(clean) ||
    /^(true|false|null|~|\d+(\.\d+)?)$/i.test(clean)
  ) {
    return JSON.stringify(clean)
  }
  return clean
}

export function serializeSkillMarkdown(skill: {
  name: string
  emoji?: string
  whenToUse?: string
  trigger?: SkillTriggerMode
  instructions: string
}): string {
  const name = (skill.name || 'Nova Skill').trim() || 'Nova Skill'
  const description = (skill.whenToUse || '').trim()
  const emoji = (skill.emoji || DEFAULT_SKILL_EMOJI).trim() || DEFAULT_SKILL_EMOJI
  const trigger = normalizeTriggerMode(skill.trigger)
  const body = (skill.instructions || '').replace(/\r\n/g, '\n').trim()

  const fmLines = [
    '---',
    `name: ${formatYamlScalar(name)}`,
    `description: ${formatYamlScalar(description)}`,
    `emoji: ${formatYamlScalar(emoji)}`,
    `trigger: ${trigger}`,
    '---'
  ]

  if (!body) {
    return `${fmLines.join('\n')}\n`
  }

  return `${fmLines.join('\n')}\n\n${body}\n`
}
