import fs from 'fs'
import path from 'path'
import {
  AgentId,
  AgentInfo,
  AgentProfile,
  AgentToolId,
  ChatAttachment
} from '../../renderer/src/types'
import { storageManager } from '../storage'
import { buildSkillsSection, getApplicableSkillDirectories } from '../skills/prompt'
import { isRetiredProvider, RETIRED_KIMIKA_ERROR_MESSAGE } from '../../shared/agents'
import {
  buildCliPermissionFlags,
  buildPermissionsConstraintsSection,
  resolveRunEffectivePermissions
} from '../permissions'

const MAX_SINGLE_FILE_BYTES = 32 * 1024 // 32 KB
const MAX_TOTAL_KNOWLEDGE_BYTES = 128 * 1024 // 128 KB

const ALL_TOOLS: Array<{ id: AgentToolId; label: string }> = [
  { id: 'read_files', label: 'Ler arquivos' },
  { id: 'write_files', label: 'Escrever arquivos' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'browser', label: 'Navegador' },
  { id: 'git', label: 'Git' }
]

function isProbablyBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

export function resolveKnowledgePath(itemPath: string, cwd: string): string {
  if (!itemPath) return cwd
  if (path.isAbsolute(itemPath)) return itemPath
  return path.resolve(cwd, itemPath)
}

export function getValidKnowledgeDirectories(agent: AgentProfile, cwd: string): string[] {
  const dirs: string[] = []
  const seen = new Set<string>()
  for (const item of agent.knowledge || []) {
    if (item.kind !== 'directory') continue
    const resolved = resolveKnowledgePath(item.path, cwd)
    if (seen.has(resolved)) continue
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        seen.add(resolved)
        dirs.push(resolved)
      }
    } catch {
      // ignore inaccessible directories
    }
  }
  return dirs
}

export function buildKnowledgeSection(agent: AgentProfile, cwd: string): string {
  if (!agent.knowledge || agent.knowledge.length === 0) return ''

  const lines: string[] = ['<AGENT_KNOWLEDGE>']
  let totalBytesUsed = 0

  for (const item of agent.knowledge) {
    const resolved = resolveKnowledgePath(item.path, cwd)
    if (item.kind === 'directory') {
      let exists = false
      try {
        exists = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
      } catch {
        exists = false
      }
      lines.push(
        `- [Diretório de referência] ${item.label || path.basename(resolved)} (${resolved})${
          exists ? '' : ' — [diretório ausente]'
        }`
      )
      continue
    }

    // kind === 'file'
    try {
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        lines.push(`- [Arquivo de referência] ${item.label || item.path} (${resolved}) — [arquivo ausente]`)
        continue
      }

      if (totalBytesUsed >= MAX_TOTAL_KNOWLEDGE_BYTES) {
        lines.push(
          `- [Arquivo de referência] ${item.label || item.path} (${resolved}) — [truncado: limite agregado de 128 KB atingido]`
        )
        continue
      }

      const rawBuf = fs.readFileSync(resolved)
      if (isProbablyBinary(rawBuf)) {
        lines.push(
          `- [Arquivo de referência] ${item.label || item.path} (${resolved}) — [arquivo binário omitido]`
        )
        continue
      }

      const remainingBudget = MAX_TOTAL_KNOWLEDGE_BYTES - totalBytesUsed
      const maxForThisFile = Math.min(MAX_SINGLE_FILE_BYTES, remainingBudget)
      const text = rawBuf.toString('utf-8')
      const isTruncated = text.length > maxForThisFile
      const slice = isTruncated ? text.slice(0, maxForThisFile) : text
      totalBytesUsed += Buffer.byteLength(slice, 'utf-8')

      lines.push(
        `### Arquivo: ${item.label || path.basename(resolved)} (${resolved})${
          isTruncated ? ' [truncado em 32 KB]' : ''
        }`
      )
      lines.push('```')
      lines.push(slice)
      lines.push('```')
    } catch {
      lines.push(
        `- [Arquivo de referência] ${item.label || item.path} (${resolved}) — [erro ao ler arquivo]`
      )
    }
  }

  lines.push('</AGENT_KNOWLEDGE>')
  return lines.join('\n')
}

export function buildConstraintsSection(agent: AgentProfile, cwd?: string | null): string {
  const enabledSet = new Set<AgentToolId>(agent.tools || [])
  const enabledLabels = ALL_TOOLS.filter((t) => enabledSet.has(t.id)).map((t) => t.label)
  const disabledLabels = ALL_TOOLS.filter((t) => !enabledSet.has(t.id)).map((t) => t.label)

  const modeDescription =
    agent.mode === 'manual'
      ? 'Manual (SOMENTE LEITURA: não altere arquivos, não crie commits nem execute comandos destrutivos)'
      : 'Auto (execução autônoma permitida conforme ferramentas habilitadas)'

  const headerLines: string[] = [
    `Agente: ${agent.emoji} ${agent.name}`,
    `Modo de execução: ${modeDescription}`,
    `Esforço de raciocínio: ${agent.effort}`,
    `Ferramentas habilitadas: ${enabledLabels.length > 0 ? enabledLabels.join(', ') : 'Nenhuma'}`,
    `Ferramentas desabilitadas: ${
      disabledLabels.length > 0
        ? `${disabledLabels.join(', ')} (NÃO utilize ferramentas desabilitadas)`
        : 'Nenhuma'
    }`
  ]
  // Política de permissões (global ⊕ agente) com literais escapados contra prompt injection.
  const effective = resolveRunEffectivePermissions(agent)
  return buildPermissionsConstraintsSection(effective, { cwd, headerLines })
}

function resolveProjectIdForAgent(
  agent: AgentProfile,
  cwd: string,
  explicitProjectId?: string | null
): string | null {
  if (explicitProjectId) return explicitProjectId
  if (agent.scopeProjectId) return agent.scopeProjectId
  if (!cwd) return null
  try {
    const resolvedCwd = path.resolve(cwd)
    const projects = storageManager.getProjects()
    const match = projects.find((p) => p.path && path.resolve(p.path) === resolvedCwd)
    return match ? match.id : null
  } catch {
    return null
  }
}

export function buildAttachmentsSection(attachments?: ChatAttachment[]): string {
  if (!attachments || attachments.length === 0) return ''

  const lines: string[] = [
    '<ATTACHED_FILES>',
    'Os arquivos abaixo foram anexados pelo usuário e estão disponíveis para leitura nos caminhos absolutos indicados:'
  ]
  for (const att of attachments) {
    if (!att || !att.storedPath) continue
    lines.push(
      `- ${att.name} (tipo: ${att.category}, mime: ${att.mimeType}, caminho: ${att.storedPath})`
    )
  }
  lines.push('</ATTACHED_FILES>')
  return lines.join('\n')
}

export function getAttachmentDirectories(attachments?: ChatAttachment[]): string[] {
  if (!attachments || attachments.length === 0) return []
  const dirs: string[] = []
  const seen = new Set<string>()
  for (const att of attachments) {
    if (!att?.storedPath) continue
    const dir = path.dirname(att.storedPath)
    if (seen.has(dir)) continue
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        seen.add(dir)
        dirs.push(dir)
      }
    } catch {
      // ignore inaccessible directories
    }
  }
  return dirs
}

export function buildAgentPrompt(options: {
  agent: AgentProfile
  userRequest: string
  cwd: string
  projectId?: string | null
  history?: Array<{ role: 'user' | 'assistant' | 'router'; content: string; agentName?: string }>
  attachments?: ChatAttachment[]
}): string {
  const { agent, userRequest, cwd, projectId, history, attachments } = options
  const sections: string[] = []

  // 1. <AGENT_INSTRUCTIONS> — always first when non-empty
  const instructions = (agent.instructions || '').trim()
  if (instructions) {
    sections.push(['<AGENT_INSTRUCTIONS>', instructions, '</AGENT_INSTRUCTIONS>'].join('\n'))
  }

  const effectivePermissions = resolveRunEffectivePermissions(agent)
  const canReadFiles = effectivePermissions.actions.readFiles !== 'deny'

  // 2. <AGENT_KNOWLEDGE> (omitido quando a leitura de arquivos está bloqueada)
  if (canReadFiles && agent.knowledge && agent.knowledge.length > 0) {
    const knowledgeSection = buildKnowledgeSection(agent, cwd)
    if (knowledgeSection) {
      sections.push(knowledgeSection)
    }
  }

  // 3. <AGENT_CONSTRAINTS>
  sections.push(buildConstraintsSection(agent, cwd))

  // 3.5 <WINESS_SKILLS>
  const resolvedProjectId = resolveProjectIdForAgent(agent, cwd, projectId)
  const skillsSection = buildSkillsSection({
    projectId: resolvedProjectId,
    agentProfileId: agent.id
  })
  if (skillsSection) {
    sections.push(skillsSection)
  }

  // 4. <WINESS_LONG_TERM_MEMORY>
  const memoryContent = storageManager.getMemory().trim()
  sections.push(
    ['<WINESS_LONG_TERM_MEMORY>', memoryContent, '</WINESS_LONG_TERM_MEMORY>'].join('\n')
  )

  // 5. <WINESS_SESSION_HISTORY> (when in chat or Kanban session)
  if (history && history.length > 0) {
    const recentHistory = history.slice(-10)
    const historyLines = recentHistory
      .map((msg) => {
        if (msg.role === 'user') return `User: ${msg.content}`
        if (msg.role === 'router') return `System (Router): ${msg.content}`
        return `Assistant (${msg.agentName || agent.name || 'Agent'}): ${msg.content}`
      })
      .join('\n\n')
    sections.push(
      ['<WINESS_SESSION_HISTORY>', historyLines, '</WINESS_SESSION_HISTORY>'].join('\n')
    )
  }

  // 5.5 <ATTACHED_FILES>
  const attachmentsSection = canReadFiles ? buildAttachmentsSection(attachments) : ''
  if (attachmentsSection) {
    sections.push(attachmentsSection)
  }

  // 6. <USER_REQUEST>
  sections.push(['<USER_REQUEST>', userRequest, '</USER_REQUEST>'].join('\n'))

  return sections.join('\n\n')
}

export function buildAgentCliInvocation(
  agentInfo: AgentInfo,
  profile: AgentProfile,
  fullPrompt: string,
  cwd: string,
  projectId?: string | null,
  attachments?: ChatAttachment[]
): {
  ok: boolean
  executable: string
  args: string[]
  error?: string
} {
  const executable = agentInfo.resolvedPath || agentInfo.command
  if (isRetiredProvider(profile.cliId, executable)) {
    return {
      ok: false,
      executable,
      args: [],
      error: RETIRED_KIMIKA_ERROR_MESSAGE
    }
  }
  const baseName = path.basename(executable).toLowerCase()
  const modelId = profile.modelId?.trim()
  const hasCustomModel = Boolean(modelId && modelId !== 'default')
  const effective = resolveRunEffectivePermissions(profile)
  const flagsFor = (cli: AgentId): string[] => buildCliPermissionFlags(cli, effective)
  const canReadFiles = effective.actions.readFiles !== 'deny'
  const knowledgeDirs = getValidKnowledgeDirectories(profile, cwd)
  const resolvedProjectId = resolveProjectIdForAgent(profile, cwd, projectId)
  const skillDirs = getApplicableSkillDirectories({
    projectId: resolvedProjectId,
    agentProfileId: profile.id
  })
  const attachmentDirs = getAttachmentDirectories(attachments)
  // Sem permissão de leitura nenhum diretório extra é exposto à CLI.
  const validDirs = canReadFiles
    ? Array.from(new Set([...knowledgeDirs, ...skillDirs, ...attachmentDirs]))
    : []

  if (profile.cliId === 'antigravity' || baseName === 'agy' || baseName.startsWith('antigravity')) {
    const args: string[] = ['-p', fullPrompt]
    if (hasCustomModel && modelId) {
      args.push('--model', modelId)
    }
    args.push('--effort', profile.effort || 'medium')
    args.push(...flagsFor('antigravity'))
    for (const dirPath of validDirs) {
      args.push('--add-dir', dirPath)
    }
    return { ok: true, executable, args }
  }

  if (profile.cliId === 'codex' || baseName.startsWith('codex')) {
    const args: string[] = ['exec', '--skip-git-repo-check']
    if (hasCustomModel && modelId) {
      args.push('--model', modelId)
    }
    args.push('-c', `model_reasoning_effort="${profile.effort || 'medium'}"`)
    args.push(...flagsFor('codex'))
    for (const dirPath of validDirs) {
      args.push('--add-dir', dirPath)
    }
    args.push(fullPrompt)
    return { ok: true, executable, args }
  }

  if (profile.cliId === 'gemini' || baseName.startsWith('gemini')) {
    const args: string[] = ['-p', fullPrompt]
    if (hasCustomModel && modelId) {
      args.push('--model', modelId)
    }
    args.push(...flagsFor('gemini'))
    for (const dirPath of validDirs) {
      args.push('--include-directories', dirPath)
    }
    return { ok: true, executable, args }
  }

  if (profile.cliId === 'cursor') {
    if (baseName.includes('cursor-agent') || baseName === 'agent') {
      const args: string[] = ['-p', fullPrompt]
      if (hasCustomModel && modelId && modelId !== 'auto') {
        args.push('--model', modelId)
      }
      return { ok: true, executable, args }
    }
    return {
      ok: false,
      executable,
      args: [],
      error: 'CLI Cursor headless (cursor-agent) não encontrado no PATH.'
    }
  }

  if (profile.cliId === 'claude' || baseName.startsWith('claude')) {
    const args: string[] = ['-p', fullPrompt]
    if (hasCustomModel && modelId) {
      args.push('--model', modelId)
    }
    // --add-dir é variádico: as flags de ferramentas vêm depois, cada uma abre nova opção.
    const [modeFlag, modeValue, ...toolFlags] = flagsFor('claude')
    args.push(modeFlag, modeValue)
    for (const dirPath of validDirs) {
      args.push('--add-dir', dirPath)
    }
    args.push(...toolFlags)
    return { ok: true, executable, args }
  }

  const args: string[] = []
  if (hasCustomModel && modelId) {
    args.push('--model', modelId)
  }
  args.push(fullPrompt)
  return { ok: true, executable, args }
}
