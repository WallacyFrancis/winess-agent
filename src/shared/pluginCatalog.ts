/**
 * Catálogo curado de servidores MCP. Módulo puro (sem Node, DOM ou React).
 */
import type { PluginDraftInput, PluginRecord } from '../renderer/src/types'

export type CatalogFieldKind = 'secret' | 'text' | 'folder' | 'toggle'

export type CatalogFieldTarget =
  | { to: 'env'; key: string }
  | { to: 'authToken' }
  | { to: 'arg' }
  | { to: 'header'; key: string; whenOn: string }
  | { to: 'argSwitch'; on: string; off: string }

export interface CatalogField {
  id: string
  label: string
  kind: CatalogFieldKind
  target: CatalogFieldTarget
  required?: boolean
  placeholder?: string
  help?: string
  pattern?: RegExp
  patternHint?: string
  defaultOn?: boolean
}

export interface CatalogPreset {
  id: string
  name: string
  icon: string
  category: string
  description: string
  type: 'stdio' | 'http'
  command?: string
  args?: readonly string[]
  url?: string
  /** Servidor HTTP em localhost: o plugin fica restrito à máquina atual. */
  localOnly?: boolean
  prerequisite?: string
  match: { packages?: readonly string[]; urls?: readonly string[] }
  fields: readonly CatalogField[]
}

export interface CatalogBuildContext {
  machineId: string
}

export type CatalogValues = Readonly<Record<string, string | boolean | undefined>>

export const PLUGIN_CATALOG: readonly CatalogPreset[] = [
  {
    id: 'github',
    name: 'GitHub',
    icon: '🐙',
    category: 'Código',
    description: 'Issues, pull requests, revisões e busca em repositórios.',
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    match: { urls: ['https://api.githubcopilot.com/mcp'] },
    fields: [
      {
        id: 'token',
        label: 'Token de acesso pessoal',
        kind: 'secret',
        target: { to: 'authToken' },
        required: true,
        placeholder: 'github_pat_…'
      },
      {
        id: 'readonly',
        label: 'Somente leitura',
        kind: 'toggle',
        target: { to: 'header', key: 'X-MCP-Readonly', whenOn: 'true' },
        defaultOn: true
      }
    ]
  },
  {
    id: 'linear',
    name: 'Linear',
    icon: '📐',
    category: 'Projetos',
    description: 'Ciclos, tarefas, comentários e triagem de bugs.',
    type: 'http',
    url: 'https://mcp.linear.app/mcp',
    match: { urls: ['https://mcp.linear.app/mcp'] },
    fields: [
      {
        id: 'token',
        label: 'API key',
        kind: 'secret',
        target: { to: 'authToken' },
        required: true,
        placeholder: 'lin_api_…',
        help: 'Linear › Settings › Security & access › API keys'
      }
    ]
  },
  {
    id: 'notion',
    name: 'Notion',
    icon: '📝',
    category: 'Documentação',
    description: 'Leitura e atualização de páginas, wikis e bancos de dados.',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    match: { packages: ['@notionhq/notion-mcp-server'] },
    fields: [
      {
        id: 'NOTION_TOKEN',
        label: 'Token da integração',
        kind: 'secret',
        target: { to: 'env', key: 'NOTION_TOKEN' },
        required: true,
        placeholder: 'ntn_…',
        help: 'Crie uma integração interna e compartilhe as páginas com ela'
      }
    ]
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    icon: '🐘',
    category: 'Dados',
    description: 'Consultas, inspeção de schemas e índices.',
    type: 'stdio',
    command: 'uvx',
    args: ['postgres-mcp'],
    prerequisite: 'Requer o uv instalado (comando uvx).',
    match: { packages: ['postgres-mcp'] },
    fields: [
      {
        id: 'DATABASE_URI',
        label: 'Connection string',
        kind: 'secret',
        target: { to: 'env', key: 'DATABASE_URI' },
        required: true,
        placeholder: 'postgresql://usuario:senha@host:5432/banco',
        pattern: /^postgres(ql)?:\/\//,
        patternHint: 'Use uma URL começando com postgres:// ou postgresql://'
      },
      {
        id: 'readonly',
        label: 'Somente leitura',
        kind: 'toggle',
        target: {
          to: 'argSwitch',
          on: '--access-mode=restricted',
          off: '--access-mode=unrestricted'
        },
        defaultOn: true
      }
    ]
  },
  {
    id: 'slack',
    name: 'Slack',
    icon: '💬',
    category: 'Comunicação',
    description: 'Busca em canais e leitura de threads. Publicar mensagens vem desligado.',
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'slack-mcp-server@latest', '--transport', 'stdio'],
    match: { packages: ['slack-mcp-server'] },
    fields: [
      {
        id: 'SLACK_MCP_XOXP_TOKEN',
        label: 'Token do Slack',
        kind: 'secret',
        target: { to: 'env', key: 'SLACK_MCP_XOXP_TOKEN' },
        required: true,
        placeholder: 'xoxp-…',
        pattern: /^xox[pb]-/,
        patternHint: 'O token deve começar com xoxp- ou xoxb-'
      }
    ]
  },
  {
    id: 'figma',
    name: 'Figma',
    icon: '🎨',
    category: 'Design',
    description: 'Inspeção de frames, tokens e especificações de interface.',
    type: 'http',
    url: 'http://127.0.0.1:3845/mcp',
    localOnly: true,
    prerequisite: 'Abra o Figma Desktop e ative o servidor MCP no Dev Mode.',
    match: { urls: ['http://127.0.0.1:3845/mcp'] },
    fields: []
  },
  {
    id: 'filesystem',
    name: 'Arquivos',
    icon: '📁',
    category: 'Arquivos',
    description: 'Leitura e edição de arquivos dentro de uma pasta escolhida.',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    match: { packages: ['@modelcontextprotocol/server-filesystem'] },
    fields: [
      {
        id: 'folder',
        label: 'Pasta permitida',
        kind: 'folder',
        target: { to: 'arg' },
        required: true,
        placeholder: '/caminho/do/projeto'
      }
    ]
  },
  {
    id: 'playwright',
    name: 'Playwright',
    icon: '🎭',
    category: 'Navegador',
    description: 'Navegação, cliques e capturas de tela em um navegador real.',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    prerequisite: 'Usa o Chrome instalado. Se faltar, rode `npx playwright install chrome`.',
    match: { packages: ['@playwright/mcp'] },
    fields: []
  }
]

const ABSOLUTE_PATH_RE = /^(\/|[A-Za-z]:[\\/]|\\\\)/

function textValue(values: CatalogValues, fieldId: string): string {
  const value = values[fieldId]
  return typeof value === 'string' ? value.trim() : ''
}

export function isCatalogToggleOn(field: CatalogField, values: CatalogValues): boolean {
  const value = values[field.id]
  return typeof value === 'boolean' ? value : Boolean(field.defaultOn)
}

export function validateCatalogValues(
  preset: CatalogPreset,
  values: CatalogValues
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of preset.fields) {
    if (field.kind === 'toggle') continue
    const value = textValue(values, field.id)
    if (!value) {
      if (field.required) errors[field.id] = 'Campo obrigatório'
    } else if (field.pattern && !field.pattern.test(value)) {
      errors[field.id] = field.patternHint || 'Formato inválido'
    } else if (field.kind === 'folder' && !ABSOLUTE_PATH_RE.test(value)) {
      errors[field.id] = 'Informe um caminho absoluto'
    }
  }
  return errors
}

export function buildCatalogDraft(
  preset: CatalogPreset,
  values: CatalogValues,
  ctx: CatalogBuildContext
): PluginDraftInput {
  const args = [...(preset.args || [])]
  const env: Record<string, string> = {}
  const headers: Record<string, string> = {}
  const secretKeys = new Set<string>()
  let authToken: string | undefined

  for (const field of preset.fields) {
    const target = field.target
    const value = textValue(values, field.id)
    if (target.to === 'header') {
      if (isCatalogToggleOn(field, values)) headers[target.key] = target.whenOn
    } else if (target.to === 'argSwitch') {
      args.push(isCatalogToggleOn(field, values) ? target.on : target.off)
    } else if (!value) {
      continue
    } else if (target.to === 'env') {
      env[target.key] = value
      if (field.kind === 'secret') secretKeys.add(target.key)
    } else if (target.to === 'authToken') {
      authToken = value
    } else {
      args.push(value)
    }
  }

  const isStdio = preset.type === 'stdio'
  return {
    name: preset.name,
    icon: preset.icon,
    type: preset.type,
    command: preset.command,
    args: isStdio ? args : undefined,
    url: preset.url,
    env: Object.keys(env).length > 0 ? env : undefined,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    secretKeys: secretKeys.size > 0 ? Array.from(secretKeys) : undefined,
    authType: authToken ? 'token' : undefined,
    authToken,
    availability: { scope: 'all' },
    machineScope: isStdio || preset.localOnly ? ctx.machineId : 'all',
    enabled: true
  }
}

/** Host em minúsculas, sem barra final, query ou hash. Vazio quando a URL é inválida. */
export function normalizeUrl(raw: string): string {
  try {
    const url = new URL(raw.trim())
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}

/** Remove o sufixo `@versão`, preservando o `@` inicial de pacotes com escopo. */
function stripVersion(token: string): string {
  const at = token.lastIndexOf('@')
  return at > 0 ? token.slice(0, at) : token
}

function commandBaseName(command: string): string {
  const base = command.split(/[\\/]/).pop() || ''
  return base.replace(/\.(exe|cmd|bat|ps1)$/i, '')
}

export function findCatalogMatch(
  preset: CatalogPreset,
  plugins: readonly PluginRecord[]
): PluginRecord | null {
  const packages = preset.match.packages || []
  const urls = preset.match.urls || []

  const matches = (plugin: PluginRecord): boolean => {
    if (plugin.type !== preset.type) return false
    if (preset.type === 'http') {
      return urls.includes(normalizeUrl(plugin.url || ''))
    }
    const tokens = [commandBaseName(plugin.command || ''), ...(plugin.args || [])]
    return tokens.some((token) => packages.includes(stripVersion(token)))
  }

  return plugins.find(matches) || null
}

export function explainCatalogTestError(preset: CatalogPreset, error: string): string {
  const command = preset.command
  if (command) {
    const missingCommand =
      /\bENOENT\b|command not found|comando não encontrado/i.test(error) ||
      error.includes(`${command}: not found`)
    if (missingCommand) {
      return `Comando \`${command}\` não encontrado. Instale-o e tente de novo.`
    }
  }
  const usesCredential = preset.fields.some((field) => field.kind === 'secret')
  if (usesCredential && /\b(401|403)\b|unauthorized|forbidden/i.test(error)) {
    return 'Token recusado pelo servidor. Confira o token e as permissões.'
  }
  if (preset.localOnly && /ECONNREFUSED|conexão recusada/i.test(error)) {
    return `Servidor local não respondeu. Abra o ${preset.name} Desktop e ative o servidor MCP.`
  }
  return error
}
