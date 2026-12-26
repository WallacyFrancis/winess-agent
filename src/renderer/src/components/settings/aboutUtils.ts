import type { AboutExternalLinkId, AboutPathId } from '../../../../shared/about'
import { DEFAULT_AGENT_PRIORITY, isActiveAgentId, type ActiveAgentId } from '../../../../shared/agents'
import type { AgentInfo } from '../../types'
import { formatProviderVersion, PROVIDER_CLI_META } from './modelsSettingsUtils'

export type AboutCliStatusKind = 'active' | 'exhausted' | 'disabled' | 'unavailable'

export interface AboutCliRow {
  id: ActiveAgentId
  name: string
  command: string
  versionText: string
  resolvedPath: string | null
  statusKind: AboutCliStatusKind
  statusLabel: string
}

export const ABOUT_PATH_META: Record<AboutPathId, { title: string; fallbackPath: string }> = {
  winessDir: {
    title: 'Pasta de dados',
    fallbackPath: '~/.winess'
  },
  config: {
    title: 'Arquivo de configuração',
    fallbackPath: '~/.winess/config.json'
  },
  memory: {
    title: 'Memória de longo prazo',
    fallbackPath: '~/.winess/MEMORY.md'
  }
}

export const ABOUT_EXTERNAL_LINK_LABELS: Record<AboutExternalLinkId, string> = {
  homepage: 'Site oficial',
  repository: 'Repositório'
}

export function formatPlatformLabel(platform: string, arch: string, osRelease: string): string {
  const osName =
    platform === 'linux'
      ? 'Linux'
      : platform === 'darwin'
        ? 'macOS'
        : platform === 'win32'
          ? 'Windows'
          : platform
  const releasePart = osRelease ? ` (${osRelease})` : ''
  return `${osName} · ${arch}${releasePart}`
}

export function buildAboutCliRows(agents: readonly AgentInfo[]): AboutCliRow[] {
  const byId = new Map<ActiveAgentId, AgentInfo>()
  for (const agent of agents) {
    if (isActiveAgentId(agent.id)) {
      byId.set(agent.id, agent)
    }
  }

  return DEFAULT_AGENT_PRIORITY.map((id) => {
    const meta = PROVIDER_CLI_META[id]
    const live = byId.get(id)
    const available = Boolean(live?.available)

    let statusKind: AboutCliStatusKind
    let statusLabel: string
    if (!live || !available || live.quotaStatus === 'unavailable') {
      statusKind = 'unavailable'
      statusLabel = 'Não encontrado'
    } else if (live.quotaStatus === 'exhausted') {
      statusKind = 'exhausted'
      statusLabel = 'Cota atingida'
    } else if (!live.enabled) {
      statusKind = 'disabled'
      statusLabel = 'Desativado'
    } else {
      statusKind = 'active'
      statusLabel = 'Ativo'
    }

    return {
      id,
      name: live?.name || meta.defaultName,
      command: live?.command || meta.defaultCommand,
      versionText: (available ? formatProviderVersion(live?.version) : null) || '—',
      resolvedPath: available ? live?.resolvedPath ?? null : null,
      statusKind,
      statusLabel
    }
  })
}

export function cleanAboutError(err: unknown, fallback: string): string {
  if (!err) return fallback
  const raw = err instanceof Error ? err.message : String(err)
  const cleaned = raw
    .replace(/^(?:Error:\s*)?Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
    .trim()
  return cleaned || fallback
}

export function showAboutToast(message: string): void {
  window.dispatchEvent(
    new CustomEvent('winess:show-toast', { detail: { message, variant: 'info' } })
  )
}
