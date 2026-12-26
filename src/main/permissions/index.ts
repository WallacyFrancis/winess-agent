import {
  AgentId,
  AgentProfile,
  EffectivePermissions,
  PermissionAction,
  PermissionActionId
} from '../../renderer/src/types'
import { storageManager } from '../storage'
import {
  DEFAULT_PERMISSIONS_SETTINGS,
  PERMISSION_ACTION_IDS,
  resolveEffectivePermissions
} from '../../shared/settings'

/**
 * Resolve as permissões efetivas de uma execução (global ⊕ perfil do agente).
 * Sem agente (chat livre / chat de projeto) usa somente o padrão global.
 */
export function resolveRunEffectivePermissions(
  agent?: Pick<AgentProfile, 'mode' | 'tools' | 'permissions'> | null
): EffectivePermissions {
  let global = DEFAULT_PERMISSIONS_SETTINGS
  try {
    global = storageManager.getPermissionsSettings()
  } catch {
    // Config ilegível: cai no padrão seguro (Equilibrado).
  }
  return resolveEffectivePermissions(global, agent ?? null)
}

/**
 * Contrato para a futura aba Cofre: 'allow' = injeção automática autorizada;
 * 'ask' = não injetar silenciosamente em execução headless; 'deny' = recusar.
 */
export function getVaultCredentialPolicy(agentProfile?: AgentProfile | null): PermissionAction {
  return resolveRunEffectivePermissions(agentProfile).actions.useVault
}

/**
 * Serializa um texto como literal de dado seguro para o prompt: remove
 * caracteres de controle, escapa `&`, `<`, `>` (impede fechar/abrir tags XML)
 * e devolve uma string JSON delimitada por aspas.
 */
export function sanitizePromptLiteral(value: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = String(value).replace(/[\u0000-\u001f\u007f]/g, '')
  const escaped = cleaned.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return JSON.stringify(escaped)
}

function sanitizeLiteralList(values: readonly string[]): string {
  return `[${values.map(sanitizePromptLiteral).join(', ')}]`
}

// ---------------------------------------------------------------------------
// Flags reais por CLI (confirmadas via `<cli> --help`)
// ---------------------------------------------------------------------------

/** Prefixo seguro para a gramática `Bash(<prefix> *)` do Claude Code. */
function isSafeClaudeBashPrefix(prefix: string): boolean {
  return prefix.length > 0 && !/[(),"'`\\*\u0000-\u001f\u007f]/.test(prefix)
}

function buildClaudeToolRules(
  effective: EffectivePermissions,
  mode: 'auto' | 'acceptEdits' | 'dontAsk' | 'plan'
): {
  allowed: string[]
  disallowed: string[]
} {
  const { actions } = effective
  const disallowed: string[] = []
  const allowed: string[] = []
  if (actions.readFiles === 'deny') disallowed.push('Read')
  if (actions.writeFiles === 'deny') disallowed.push('Edit', 'Write')
  if (actions.webAccess === 'deny') disallowed.push('WebFetch', 'WebSearch')
  if (actions.executeCommands === 'deny') {
    disallowed.push('Bash')
  } else {
    for (const prefix of effective.blockedCommands) {
      if (isSafeClaudeBashPrefix(prefix)) disallowed.push(`Bash(${prefix} *)`)
    }
    if (mode === 'dontAsk') {
      // Em dontAsk apenas ferramentas em --allowedTools rodam sem perguntar;
      // Edit/Write ficam fora de allowed para não habilitar escrita.
      if (actions.readFiles === 'allow') allowed.push('Read', 'Glob', 'Grep')
      if (actions.webAccess === 'allow') allowed.push('WebFetch', 'WebSearch')
      if (actions.executeCommands === 'allow') allowed.push('Bash')
    } else if (actions.executeCommands === 'ask') {
      for (const prefix of effective.allowedCommands) {
        if (isSafeClaudeBashPrefix(prefix)) allowed.push(`Bash(${prefix} *)`)
      }
    }
  }
  return { allowed, disallowed }
}

/**
 * Traduz a política efetiva em flags de permissão da CLI (sem diretórios extras,
 * que ficam a cargo do chamador). "Perguntar" nunca recebe auto-aprovação.
 * Nunca emite flags de bypass (`--dangerously-*`, `bypassPermissions`, `danger-full-access`).
 */
export function buildCliPermissionFlags(cli: AgentId, effective: EffectivePermissions): string[] {
  const write = effective.actions.writeFiles === 'allow'
  const exec = effective.actions.executeCommands === 'allow'

  switch (cli) {
    case 'antigravity': {
      if (write && exec) return ['--mode', 'auto']
      if (!write && exec) return ['--mode', 'plan']
      return ['--mode', write ? 'accept-edits' : 'plan', '--sandbox']
    }
    case 'codex': {
      // Teto workspace-write: nunca danger-full-access, mesmo sem restrictToProject.
      return ['-s', write || exec ? 'workspace-write' : 'read-only']
    }
    case 'claude': {
      // `auto` e `dontAsk` são aceitos pelo claude 2.1.x (--permission-mode: acceptEdits|auto|dontAsk|plan).
      // Quando escrita != allow e terminal = allow, `dontAsk` libera apenas o que está em --allowedTools (Bash + leitura)
      // sem habilitar Edit/Write (limitação: em dontAsk, writeFiles='ask' não abre prompt interativo, apenas bloqueia edição).
      const mode = write && exec ? 'auto' : write ? 'acceptEdits' : exec ? 'dontAsk' : 'plan'
      const rules = buildClaudeToolRules(effective, mode)
      return [
        '--permission-mode',
        mode,
        ...(rules.allowed.length > 0 ? ['--allowedTools', rules.allowed.join(',')] : []),
        ...(rules.disallowed.length > 0 ? ['--disallowedTools', rules.disallowed.join(',')] : [])
      ]
    }
    case 'gemini': {
      // Sem -s/--sandbox: exigiria Docker/Podman configurado no host.
      const mode = write && exec ? 'yolo' : write ? 'auto_edit' : exec ? 'default' : 'plan'
      return ['--approval-mode', mode]
    }
    default:
      // cursor-agent: sem flags granulares verificadas; restrição só via prompt.
      return []
  }
}

// ---------------------------------------------------------------------------
// Bloco <AGENT_CONSTRAINTS>
// ---------------------------------------------------------------------------

const ACTION_LABELS: Record<PermissionActionId, string> = {
  readFiles: 'ler arquivos do projeto',
  writeFiles: 'criar e editar arquivos',
  deleteFiles: 'apagar arquivos',
  executeCommands: 'executar comandos no terminal',
  webAccess: 'acessar a web',
  usePlugins: 'usar ferramentas de plugins',
  useVault: 'usar credenciais do Cofre'
}

const LEVEL_LABELS: Record<string, string> = {
  'always-ask': 'Sempre perguntar',
  balanced: 'Equilibrado',
  automatic: 'Automático',
  custom: 'Personalizado'
}

/** Linhas da política de permissões (sem as tags de envelope). */
export function buildPermissionsConstraintLines(
  effective: EffectivePermissions,
  cwd?: string | null
): string[] {
  const group = (action: PermissionAction): string[] =>
    PERMISSION_ACTION_IDS.filter((id) => effective.actions[id] === action).map(
      (id) => ACTION_LABELS[id]
    )
  const allowed = group('allow')
  const ask = group('ask')
  const denied = group('deny')

  const lines: string[] = [
    `Política de permissões do Winess (origem: ${
      effective.source === 'agent' ? 'agente' : 'global'
    }; nível: ${LEVEL_LABELS[effective.level] ?? effective.level}):`,
    `- Ações PERMITIDAS: ${allowed.length > 0 ? allowed.join('; ') : 'nenhuma'}`,
    `- Ações que EXIGEM CONFIRMAÇÃO: ${
      ask.length > 0
        ? `${ask.join('; ')} — NÃO execute sozinho neste turno: descreva o plano, o diff ou o comando exato na resposta e aguarde confirmação explícita do usuário no chat`
        : 'nenhuma'
    }`,
    `- Ações BLOQUEADAS: ${
      denied.length > 0 ? `${denied.join('; ')} — recuse e explique que está bloqueado nas Permissões` : 'nenhuma'
    }`
  ]

  if (effective.actions.usePlugins === 'ask') {
    lines.push(
      '- Ferramentas de plugins: apenas leitura está liberada; peça confirmação antes de qualquer ação de escrita em plugins.'
    )
  }

  if (effective.restrictToProject && cwd) {
    lines.push(
      `Raiz obrigatória do projeto: ${sanitizePromptLiteral(cwd)} — é proibido ler, criar, editar ou apagar caminhos fora dessa raiz.`
    )
  }

  if (effective.actions.executeCommands !== 'deny' && effective.allowedCommands.length > 0) {
    lines.push(
      `Comandos de terminal sempre permitidos (prefixos JSON): ${sanitizeLiteralList(effective.allowedCommands)}`
    )
  }
  if (effective.blockedCommands.length > 0) {
    lines.push(
      `Comandos de terminal SEMPRE BLOQUEADOS (prefixos JSON — NUNCA execute, mesmo em modo Automático; os bloqueios sempre prevalecem sobre os permitidos): ${sanitizeLiteralList(effective.blockedCommands)}`
    )
  }
  return lines
}

/** Bloco `<AGENT_CONSTRAINTS>` completo; `headerLines` são linhas fixas do agente. */
export function buildPermissionsConstraintsSection(
  effective: EffectivePermissions,
  options: { cwd?: string | null; headerLines?: string[] } = {}
): string {
  return [
    '<AGENT_CONSTRAINTS>',
    ...(options.headerLines ?? []),
    ...buildPermissionsConstraintLines(effective, options.cwd),
    '</AGENT_CONSTRAINTS>'
  ].join('\n')
}
