// Módulo puro (sem Node/DOM): catálogo, tipos e validação da aba "Sobre".

export type AboutPathId = 'winessDir' | 'config' | 'memory'
export type AboutExternalLinkId = 'homepage' | 'repository'

export interface AboutPathDef {
  id: AboutPathId
  /** Relativo a WINESS_DIR (`''` representa o próprio diretório). */
  relPath: '' | 'config.json' | 'MEMORY.md'
  kind: 'directory' | 'file'
}

export interface AboutPathEntry {
  id: AboutPathId
  path: string
  exists: boolean
  kind: 'directory' | 'file'
}

export interface AboutExternalLink {
  id: AboutExternalLinkId
  url: string
}

export interface AboutAppMetadata {
  name: string
  version: string
  license: string
  author: string
  isPackaged: boolean
}

export interface AboutEnvironmentInfo {
  electron: string
  chrome: string
  node: string
  v8: string
  platform: string
  arch: string
  osRelease: string
}

export interface AboutInfoSnapshot {
  app: AboutAppMetadata
  environment: AboutEnvironmentInfo
  paths: AboutPathEntry[]
  links: AboutExternalLink[]
}

export type AboutActionResult = { ok: true } | { ok: false; error: string }
export type AboutCopyDiagnosticResult = { ok: true; text: string } | { ok: false; error: string }

export interface AboutOpenPathRequest {
  target: AboutPathId
}

export interface AboutOpenExternalRequest {
  url: string
}

export const ABOUT_PATHS: readonly AboutPathDef[] = [
  { id: 'winessDir', relPath: '', kind: 'directory' },
  { id: 'config', relPath: 'config.json', kind: 'file' },
  { id: 'memory', relPath: 'MEMORY.md', kind: 'file' }
]

const ABOUT_PATH_IDS: ReadonlySet<string> = new Set(ABOUT_PATHS.map((p) => p.id))
const MAX_EXTERNAL_URL_LENGTH = 2048

export function getAboutPathDef(id: AboutPathId): AboutPathDef {
  return ABOUT_PATHS.find((item) => item.id === id) as AboutPathDef
}

export function validateAboutOpenPathRequest(raw: unknown): AboutOpenPathRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Pedido de abertura de caminho inválido.')
  }
  const keys = Object.keys(raw)
  if (keys.length !== 1 || keys[0] !== 'target') {
    throw new Error('Pedido de abertura de caminho contém campos não permitidos.')
  }
  const target = (raw as { target?: unknown }).target
  if (typeof target !== 'string' || !ABOUT_PATH_IDS.has(target)) {
    throw new Error('Caminho solicitado desconhecido ou não permitido.')
  }
  return { target: target as AboutPathId }
}

export function validateHttpsExternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('URL externa inválida.')
  }
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH) {
    throw new Error('URL externa vazia ou longa demais.')
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('URL externa malformada.')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Apenas links HTTPS são permitidos.')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('URLs com credenciais embutidas não são permitidas.')
  }
  if (!parsed.hostname) {
    throw new Error('URL externa sem host válido.')
  }
  return parsed.toString()
}

export function validateAboutOpenExternalRequest(raw: unknown): AboutOpenExternalRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Pedido de abertura de link inválido.')
  }
  const keys = Object.keys(raw)
  if (keys.length !== 1 || keys[0] !== 'url') {
    throw new Error('Pedido de abertura de link contém campos não permitidos.')
  }
  return { url: validateHttpsExternalUrl((raw as { url?: unknown }).url) }
}

function normalizeRepositoryCandidate(raw: unknown): string | null {
  let candidate: string | null = null
  if (typeof raw === 'string') {
    candidate = raw.trim()
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const url = (raw as { url?: unknown }).url
    if (typeof url === 'string') {
      candidate = url.trim()
    }
  }
  if (!candidate) return null
  if (candidate.startsWith('git+https://')) {
    candidate = candidate.slice('git+'.length)
  }
  if (candidate.startsWith('https://') && candidate.endsWith('.git')) {
    candidate = candidate.slice(0, -'.git'.length)
  }
  return candidate
}

export function extractPackageExternalLinks(pkg: unknown): AboutExternalLink[] {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return []
  }
  const record = pkg as Record<string, unknown>
  const links: AboutExternalLink[] = []

  const tryAdd = (id: AboutExternalLinkId, rawUrl: string | null): void => {
    if (!rawUrl) return
    try {
      const normalized = validateHttpsExternalUrl(rawUrl)
      links.push({ id, url: normalized })
    } catch {
      // Ignora entradas ausentes ou não-HTTPS sem lançar.
    }
  }

  tryAdd('homepage', typeof record.homepage === 'string' ? record.homepage.trim() : null)
  tryAdd('repository', normalizeRepositoryCandidate(record.repository))

  return links
}
