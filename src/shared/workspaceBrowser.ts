export const BROWSER_PARTITION = 'persist:winess-browser'
export const MAX_BROWSER_URL_LENGTH = 2048

export type BrowserUrlNormalizationResult =
  | { ok: true; url: string }
  | { ok: false; error: string }

const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u001f\u007f\s]/
const EXPLICIT_SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//
const COLON_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/
const PORT_PATH_RE = /^(\d{1,5})(?:[/?#].*)?$/

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower === '0.0.0.0' ||
    lower === '[::1]' ||
    lower === '::1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)
  )
}

function extractHostAndPortFlag(authorityAndPath: string): { hostname: string; hasPort: boolean } {
  const authority = authorityAndPath.split(/[/?#]/, 1)[0] || ''
  if (authority.startsWith('[')) {
    const closeIdx = authority.indexOf(']')
    if (closeIdx !== -1) {
      const hostname = authority.slice(0, closeIdx + 1)
      const rest = authority.slice(closeIdx + 1)
      return { hostname, hasPort: rest.startsWith(':') }
    }
  }
  const colonIdx = authority.indexOf(':')
  if (colonIdx !== -1) {
    return {
      hostname: authority.slice(0, colonIdx),
      hasPort: true
    }
  }
  return { hostname: authority, hasPort: false }
}

/**
 * Normalizes and validates user input for the workspace browser address bar.
 * Allows only http: and https: URLs.
 */
export function normalizeBrowserUrlInput(raw: string): BrowserUrlNormalizationResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: 'Digite uma URL ou endereço local (ex.: localhost:3000).' }
  }
  if (trimmed.length > MAX_BROWSER_URL_LENGTH) {
    return { ok: false, error: 'A URL excede o limite máximo de 2048 caracteres.' }
  }
  if (CONTROL_OR_WHITESPACE_RE.test(trimmed)) {
    return { ok: false, error: 'A URL não pode conter espaços ou caracteres de controle.' }
  }

  let candidate: string

  if (trimmed.startsWith(':')) {
    const afterColon = trimmed.slice(1)
    const portMatch = afterColon.match(PORT_PATH_RE)
    if (!portMatch) {
      return { ok: false, error: 'Porta inválida. Exemplo: :3000 ou :5173/app.' }
    }
    const portNum = Number(portMatch[1])
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { ok: false, error: 'A porta deve estar entre 1 e 65535.' }
    }
    candidate = `http://localhost${trimmed}`
  } else {
    const explicitSchemeMatch = trimmed.match(EXPLICIT_SCHEME_RE)
    if (explicitSchemeMatch) {
      const scheme = explicitSchemeMatch[1].toLowerCase()
      if (scheme !== 'http' && scheme !== 'https') {
        return {
          ok: false,
          error: `Esquema "${scheme}:" não é permitido. Use apenas http:// ou https://.`
        }
      }
      candidate = trimmed
    } else {
      const colonMatch = trimmed.match(COLON_PREFIX_RE)
      if (colonMatch) {
        const prefix = colonMatch[1]
        const rest = colonMatch[2]
        const portMatch = rest.match(PORT_PATH_RE)
        if (!portMatch) {
          return {
            ok: false,
            error: `Esquema "${prefix.toLowerCase()}:" não é permitido. Use apenas http:// ou https://.`
          }
        }
        const portNum = Number(portMatch[1])
        if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
          return { ok: false, error: 'A porta deve estar entre 1 e 65535.' }
        }
        candidate = `http://${trimmed}`
      } else {
        const { hostname, hasPort } = extractHostAndPortFlag(trimmed)
        if (!hostname) {
          return { ok: false, error: 'URL inválida.' }
        }
        const isSingleLabel = !hostname.includes('.') && !hostname.startsWith('[')
        const useHttp = hasPort || isLocalHostname(hostname) || isSingleLabel
        candidate = `${useHttp ? 'http' : 'https'}://${trimmed}`
      }
    }
  }

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return { ok: false, error: 'URL inválida. Verifique o endereço digitado.' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Apenas URLs http:// e https:// são permitidas.' }
  }

  if (!parsed.hostname) {
    return { ok: false, error: 'URL inválida: host ausente.' }
  }

  const normalized = parsed.toString()
  if (normalized.length > MAX_BROWSER_URL_LENGTH) {
    return { ok: false, error: 'A URL excede o limite máximo de 2048 caracteres.' }
  }

  return { ok: true, url: normalized }
}

/**
 * Checks whether a URL string is a valid, permitted http: or https: URL.
 */
export function isAllowedBrowserUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false
  if (!rawUrl || rawUrl.length > MAX_BROWSER_URL_LENGTH) return false
  if (CONTROL_OR_WHITESPACE_RE.test(rawUrl)) return false

  try {
    const parsed = new URL(rawUrl)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)
  } catch {
    return false
  }
}
