import type {
  AgentId,
  AgentVaultEnvMapping,
  VaultCreatePayload,
  VaultDeletePayload,
  VaultReplaceValuePayload,
  VaultSecretType,
  VaultUpdateMetaPayload
} from '../renderer/src/types'

export const VAULT_SECRET_TYPES = ['api-key', 'token', 'password', 'login'] as const

const VAULT_SECRET_TYPE_SET: ReadonlySet<string> = new Set<VaultSecretType>(VAULT_SECRET_TYPES)

export const VAULT_SLUG_MAX_LENGTH = 80
export const VAULT_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const VAULT_NAME_MAX_LENGTH = 120
export const VAULT_USERNAME_MAX_LENGTH = 180
export const VAULT_URL_MAX_LENGTH = 500
export const VAULT_DESCRIPTION_MAX_LENGTH = 500
export const VAULT_VALUE_MAX_LENGTH = 32_768

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/
const EMBEDDED_URL_CREDS_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]*@/i
const GENERIC_USER_PASS_AT_RE = /^[^/\s:@]+:[^/\s@]+@/

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const VAULT_CREATE_KEYS = new Set([
  'type',
  'name',
  'slug',
  'value',
  'username',
  'url',
  'description',
  'allowBasicText'
])

const VAULT_UPDATE_META_KEYS = new Set([
  'id',
  'type',
  'name',
  'username',
  'url',
  'description'
])

const VAULT_REPLACE_VALUE_KEYS = new Set(['id', 'value', 'allowBasicText'])
const VAULT_DELETE_KEYS = new Set(['id'])

export const AGENT_ENV_NAME_REGEX = /^[A-Z_][A-Z0-9_]*$/

const DANGEROUS_ENV_EXACT = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PWD',
  'OLDPWD',
  'TERM',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'IFS',
  'ENV',
  'BASH_ENV',
  'ZDOTDIR',
  'NODE_OPTIONS',
  'NODE_PATH',
  'NODE_EXTRA_CA_CERTS',
  'PYTHONHOME',
  'PYTHONPATH',
  'RUBYOPT',
  'PERL5OPT',
  'GIT_SSH_COMMAND',
  'GIT_EXEC_PATH',
  'OPENSSL_CONF',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR'
])

const DANGEROUS_ENV_PREFIXES = [
  'LD_',
  'DYLD_',
  'ELECTRON_',
  'NPM_CONFIG_',
  'BASH_FUNC_',
  'WINESS_'
]

export const PROVIDER_SECRET_ENV_MAP: Partial<Record<AgentId, string>> = {
  codex: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  antigravity: 'GEMINI_API_KEY',
  claude: 'ANTHROPIC_API_KEY',
  cursor: 'CURSOR_API_KEY'
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string
): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || !allowed.has(key)) {
      throw new Error(`Chave inválida em ${label}: "${key}".`)
    }
  }
}

export function isVaultSecretType(value: unknown): value is VaultSecretType {
  return typeof value === 'string' && VAULT_SECRET_TYPE_SET.has(value)
}

export function formatVaultRef(slug: string): string {
  return `{{cofre:${slug}}}`
}

export function parseVaultRef(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  const match = /^\{\{cofre:([a-z0-9]+(?:-[a-z0-9]+)*)\}\}$/.exec(trimmed)
  if (!match) return null
  const slug = match[1]
  if (slug.length > VAULT_SLUG_MAX_LENGTH) return null
  return slug
}

export function slugifyVaultName(name: string): string {
  const normalized = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, VAULT_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')

  return normalized || 'segredo'
}

export function validateVaultSlug(rawSlug: unknown): string {
  if (typeof rawSlug !== 'string') {
    throw new Error('Slug do segredo inválido: esperado texto.')
  }
  const slug = rawSlug.trim().toLowerCase()
  if (!slug || slug.length > VAULT_SLUG_MAX_LENGTH || !VAULT_SLUG_REGEX.test(slug)) {
    throw new Error(
      'Referência inválida. Use apenas letras minúsculas, números e hifens (ex.: gemini-api).'
    )
  }
  return slug
}

export function validateVaultUrl(rawUrl: unknown): string | undefined {
  if (rawUrl === undefined || rawUrl === null) return undefined
  if (typeof rawUrl !== 'string') {
    throw new Error('Site ou URL inválido: esperado texto.')
  }
  const trimmed = rawUrl.trim()
  if (!trimmed) return undefined
  if (trimmed.length > VAULT_URL_MAX_LENGTH || CONTROL_CHARS_RE.test(trimmed)) {
    throw new Error('Site ou URL inválido.')
  }
  if (EMBEDDED_URL_CREDS_RE.test(trimmed) || GENERIC_USER_PASS_AT_RE.test(trimmed)) {
    throw new Error(
      'Não inclua usuário ou senha na URL (user:pass@). Guarde a senha no campo Valor.'
    )
  }
  return trimmed
}

function validateOptionalText(
  raw: unknown,
  label: string,
  maxLength: number
): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') {
    throw new Error(`${label} inválido: esperado texto.`)
  }
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.length > maxLength) {
    throw new Error(`${label} excede o limite de ${maxLength} caracteres.`)
  }
  if (CONTROL_CHARS_RE.test(trimmed)) {
    throw new Error(`${label} contém caracteres de controle inválidos.`)
  }
  return trimmed
}

function validateSecretName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('Nome do segredo é obrigatório.')
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('Nome do segredo é obrigatório.')
  }
  if (trimmed.length > VAULT_NAME_MAX_LENGTH) {
    throw new Error(`Nome do segredo excede ${VAULT_NAME_MAX_LENGTH} caracteres.`)
  }
  if (CONTROL_CHARS_RE.test(trimmed)) {
    throw new Error('Nome do segredo contém caracteres inválidos.')
  }
  return trimmed
}

function validateSecretValue(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new Error('O valor do segredo não pode ser vazio.')
  }
  if (raw.trim().length === 0) {
    throw new Error('O valor do segredo não pode conter apenas espaços.')
  }
  if (raw.length > VAULT_VALUE_MAX_LENGTH) {
    throw new Error(`O valor do segredo excede ${VAULT_VALUE_MAX_LENGTH} caracteres.`)
  }
  return raw
}

function validateSecretId(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('ID do segredo inválido.')
  }
  const trimmed = raw.trim()
  if (trimmed.length > 160 || CONTROL_CHARS_RE.test(trimmed)) {
    throw new Error('ID do segredo inválido.')
  }
  return trimmed
}

export function isDangerousEnvVarName(name: string): boolean {
  const upper = name.toUpperCase()
  if (DANGEROUS_ENV_EXACT.has(upper)) return true
  return DANGEROUS_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))
}

export function validateAgentEnvVarName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('Nome da variável de ambiente inválido.')
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('Informe o nome da variável de ambiente.')
  }
  if (trimmed.length > 120 || !AGENT_ENV_NAME_REGEX.test(trimmed)) {
    throw new Error(
      `Variável "${trimmed}" inválida. Use apenas letras maiúsculas, números e "_" (ex.: GITHUB_TOKEN).`
    )
  }
  if (isDangerousEnvVarName(trimmed)) {
    throw new Error(
      `A variável "${trimmed}" é reservada pelo sistema e não pode ser sobrescrita pelo Cofre.`
    )
  }
  return trimmed
}

export function validateAgentVaultEnvList(raw: unknown): AgentVaultEnvMapping[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) {
    throw new Error('vaultEnv inválido: esperado uma lista de mapeamentos.')
  }
  const seenNames = new Set<string>()
  const result: AgentVaultEnvMapping[] = []
  for (const item of raw) {
    if (!isPlainObject(item)) {
      throw new Error('Item inválido em vaultEnv.')
    }
    const name = validateAgentEnvVarName(item.name)
    if (seenNames.has(name)) {
      throw new Error(`Variável de ambiente duplicada: "${name}".`)
    }
    const slug = parseVaultRef(item.secret)
    if (!slug) {
      throw new Error(`Referência do Cofre inválida para a variável "${name}".`)
    }
    seenNames.add(name)
    result.push({ name, secret: formatVaultRef(slug) })
  }
  return result
}

export function validateVaultCreatePayload(payload: unknown): VaultCreatePayload {
  if (!isPlainObject(payload)) {
    throw new Error('Payload inválido para criação de segredo.')
  }
  assertAllowedKeys(payload, VAULT_CREATE_KEYS, 'create')

  if (!isVaultSecretType(payload.type)) {
    throw new Error('Tipo de segredo inválido.')
  }
  const name = validateSecretName(payload.name)
  const slug =
    payload.slug !== undefined && payload.slug !== ''
      ? validateVaultSlug(payload.slug)
      : slugifyVaultName(name)
  const value = validateSecretValue(payload.value)
  const username =
    payload.type === 'login'
      ? validateOptionalText(payload.username, 'Usuário ou e-mail', VAULT_USERNAME_MAX_LENGTH)
      : undefined
  const url = validateVaultUrl(payload.url)
  const description = validateOptionalText(
    payload.description,
    'Descrição',
    VAULT_DESCRIPTION_MAX_LENGTH
  )

  let allowBasicText: boolean | undefined
  if (payload.allowBasicText !== undefined) {
    if (typeof payload.allowBasicText !== 'boolean') {
      throw new Error('Valor inválido para allowBasicText.')
    }
    allowBasicText = payload.allowBasicText
  }

  return {
    type: payload.type,
    name,
    slug,
    value,
    ...(username ? { username } : {}),
    ...(url ? { url } : {}),
    ...(description ? { description } : {}),
    ...(allowBasicText !== undefined ? { allowBasicText } : {})
  }
}

export function validateVaultUpdateMetaPayload(payload: unknown): VaultUpdateMetaPayload {
  if (!isPlainObject(payload)) {
    throw new Error('Payload inválido para atualização de segredo.')
  }
  assertAllowedKeys(payload, VAULT_UPDATE_META_KEYS, 'updateMeta')

  const id = validateSecretId(payload.id)
  const result: VaultUpdateMetaPayload = { id }

  if (payload.type !== undefined) {
    if (!isVaultSecretType(payload.type)) {
      throw new Error('Tipo de segredo inválido.')
    }
    result.type = payload.type
  }
  if (payload.name !== undefined) {
    result.name = validateSecretName(payload.name)
  }
  if (payload.username !== undefined) {
    result.username = validateOptionalText(
      payload.username,
      'Usuário ou e-mail',
      VAULT_USERNAME_MAX_LENGTH
    )
  }
  if (payload.url !== undefined) {
    result.url = validateVaultUrl(payload.url)
  }
  if (payload.description !== undefined) {
    result.description = validateOptionalText(
      payload.description,
      'Descrição',
      VAULT_DESCRIPTION_MAX_LENGTH
    )
  }

  return result
}

export function validateVaultReplaceValuePayload(payload: unknown): VaultReplaceValuePayload {
  if (!isPlainObject(payload)) {
    throw new Error('Payload inválido para substituição de valor.')
  }
  assertAllowedKeys(payload, VAULT_REPLACE_VALUE_KEYS, 'replaceValue')

  const id = validateSecretId(payload.id)
  const value = validateSecretValue(payload.value)
  let allowBasicText: boolean | undefined
  if (payload.allowBasicText !== undefined) {
    if (typeof payload.allowBasicText !== 'boolean') {
      throw new Error('Valor inválido para allowBasicText.')
    }
    allowBasicText = payload.allowBasicText
  }

  return {
    id,
    value,
    ...(allowBasicText !== undefined ? { allowBasicText } : {})
  }
}

export function validateVaultDeletePayload(payload: unknown): VaultDeletePayload {
  if (!isPlainObject(payload)) {
    throw new Error('Payload inválido para exclusão de segredo.')
  }
  assertAllowedKeys(payload, VAULT_DELETE_KEYS, 'delete')
  return { id: validateSecretId(payload.id) }
}
