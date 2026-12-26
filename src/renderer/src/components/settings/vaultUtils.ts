import type {
  VaultConsumerRef,
  VaultSecretMeta,
  VaultSecretType
} from '../../types'

export const VAULT_TYPE_LABELS: Record<VaultSecretType, string> = {
  'api-key': 'Chave de API',
  token: 'Token',
  password: 'Senha',
  login: 'Login'
}

export function formatVaultBackendLabel(backend: string): string {
  const normalized = (backend || '').trim().toLowerCase()
  if (normalized === 'gnome_libsecret' || normalized === 'libsecret') return 'libsecret'
  if (normalized.startsWith('kwallet')) return 'kwallet'
  if (normalized === 'keychain') return 'keychain'
  if (normalized === 'dpapi') return 'dpapi'
  if (normalized === 'basic_text') return 'basic_text'
  return backend || 'desconhecido'
}

export function formatVaultLastUsed(lastUsedAt: string | null, now = new Date()): string {
  if (!lastUsedAt) return 'Nunca'
  const date = new Date(lastUsedAt)
  if (Number.isNaN(date.getTime())) return 'Nunca'

  const diffMs = Math.max(0, now.getTime() - date.getTime())
  if (diffMs < 60_000) return 'agora'

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const dayDiff = Math.round((todayStart - dateStart) / 86_400_000)

  if (dayDiff <= 0) {
    const diffHours = Math.floor(diffMs / 3_600_000)
    if (diffHours < 6) {
      return `há ${Math.max(1, diffHours)} h`
    }
    return 'hoje'
  }
  if (dayDiff === 1) return 'ontem'
  return `há ${dayDiff} dias`
}

export interface VaultUsedByDisplay {
  empty: boolean
  text: string
  pluginBadge: boolean
}

export function formatVaultUsedBySummary(usedBy: VaultConsumerRef[]): VaultUsedByDisplay {
  if (!usedBy || usedBy.length === 0) {
    return { empty: true, text: 'Ninguém', pluginBadge: false }
  }

  if (usedBy.length === 1 && usedBy[0].kind === 'plugin') {
    return {
      empty: false,
      text: `Plugin ${usedBy[0].label}`,
      pluginBadge: true
    }
  }

  const parts: string[] = []
  if (usedBy.some((u) => u.kind === 'model')) {
    parts.push('Modelos')
  }
  const agentCount = usedBy.filter((u) => u.kind === 'agent').length
  if (agentCount > 0) {
    parts.push(agentCount === 1 ? '1 agente' : `${agentCount} agentes`)
  }
  const pluginCount = usedBy.filter((u) => u.kind === 'plugin').length
  if (pluginCount > 0) {
    parts.push(pluginCount === 1 ? '1 plugin' : `${pluginCount} plugins`)
  }

  return {
    empty: false,
    text: parts.join(', '),
    pluginBadge: false
  }
}

export function formatVaultConsumerLine(consumer: VaultConsumerRef): {
  kindLabel: string
  detail: string
} {
  if (consumer.kind === 'model') {
    return {
      kindLabel: 'Modelos e provedores',
      detail: consumer.detail || consumer.id
    }
  }
  if (consumer.kind === 'agent') {
    return {
      kindLabel: 'Agente',
      detail: consumer.label
    }
  }
  return {
    kindLabel: 'Plugin',
    detail: consumer.label
  }
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function filterVaultSecrets(
  secrets: VaultSecretMeta[],
  query: string
): VaultSecretMeta[] {
  const q = normalizeSearch(query.trim())
  if (!q) return secrets

  return secrets.filter((secret) => {
    const haystack = [
      secret.name,
      secret.slug,
      `{{cofre:${secret.slug}}}`,
      VAULT_TYPE_LABELS[secret.type],
      secret.username || '',
      secret.url || '',
      secret.description || '',
      ...secret.usedBy.map((u) => `${u.label} ${u.detail || ''}`)
    ]
      .join(' ')
      .trim()

    return normalizeSearch(haystack).includes(q)
  })
}
