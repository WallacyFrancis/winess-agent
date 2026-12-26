import { PricingProvider, UsageOrigin } from '../../types/usage'

export const CLI_COLORS: Record<string, string> = {
  codex: '#6366f1', // indigo
  cursor: '#38bdf8', // sky
  antigravity: '#a78bfa', // violet
  claude: '#f59e0b', // amber
  gemini: '#34d399', // emerald
  kimika: '#f472b6' // pink
}

const FALLBACK_COLORS = ['#60a5fa', '#2dd4bf', '#fb7185', '#fbbf24', '#c084fc', '#4ade80']

export function getCliColor(cli: string): string {
  const key = cli.toLowerCase()
  if (CLI_COLORS[key]) return CLI_COLORS[key]
  let hash = 0
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0
  }
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length]
}

export function getCliLabel(cli: string): string {
  switch (cli.toLowerCase()) {
    case 'codex':
      return 'Codex'
    case 'cursor':
      return 'Cursor'
    case 'antigravity':
      return 'agy'
    case 'claude':
      return 'Claude'
    case 'gemini':
      return 'Gemini'
    case 'kimika':
      return 'Kimika'
    default:
      return cli
  }
}

export function getOriginLabel(origin: UsageOrigin): string {
  switch (origin) {
    case 'chat':
      return 'Chat'
    case 'agente':
      return 'Agente'
    case 'rotina':
      return 'Rotina'
    case 'kanban':
      return 'Kanban'
    default:
      return origin
  }
}

export function getProviderLabel(provider: PricingProvider): string {
  switch (provider) {
    case 'openai':
      return 'OpenAI'
    case 'google':
      return 'Google'
    case 'anthropic':
      return 'Anthropic'
    default:
      return provider
  }
}

const intFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const dec1Formatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
})

export function formatTokensFull(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return intFormatter.format(Math.round(value))
}

export function formatTokensCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) return `${dec1Formatter.format(value / 1_000_000_000)}B`
  if (abs >= 1_000_000) return `${dec1Formatter.format(value / 1_000_000)}M`
  if (abs >= 10_000) return `${dec1Formatter.format(value / 1_000)}k`
  if (abs >= 1_000) return `${dec1Formatter.format(value / 1_000)}k`
  return intFormatter.format(Math.round(value))
}

export function formatUsd(value: number | null | undefined, prefix = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value === 0) return `${prefix}$0.00`
  if (Math.abs(value) < 0.01) {
    return `${prefix}$${value.toFixed(4)}`
  }
  return `${prefix}$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

export function formatPricePer1M(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (value === 0) return '$0.00'
  if (value < 0.1) return `$${value.toFixed(3)}`
  return `$${value.toFixed(2)}`
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  if (value > 0 && value < 0.1) return '<0,1%'
  if (value < 0 && value > -0.1) return '-<0,1%'
  return `${dec1Formatter.format(Object.is(value, -0) ? 0 : value)}%`
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  const totalSeconds = ms / 1000
  if (totalSeconds < 60) {
    return `${dec1Formatter.format(totalSeconds)}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Math.round(totalSeconds % 60)
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${dd}/${mm} ${hh}:${min}`
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  const sec = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${min}:${sec}`
}

export function formatDateShort(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoOrDate.trim())
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`
  }
  const d = new Date(isoOrDate)
  if (Number.isNaN(d.getTime())) return isoOrDate
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

export function formatRenewalDate(resetsAt: string | null | undefined): string {
  if (!resetsAt) return 'não informado pelo CLI'
  const d = new Date(resetsAt)
  if (Number.isNaN(d.getTime())) {
    return resetsAt
  }
  return formatDateTime(resetsAt)
}

export function toLocalDateInputValue(date: Date): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function getDefaultCustomRange(): { start: string; end: string } {
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 6)
  return {
    start: toLocalDateInputValue(start),
    end: toLocalDateInputValue(end)
  }
}
