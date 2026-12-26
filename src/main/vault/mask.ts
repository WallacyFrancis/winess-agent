const REDACTED = '***REDACTED***'

const SECRET_KEY_PATTERNS: RegExp[] = [
  /token/i,
  /secret/i,
  /api[_-]?key/i,
  /apikey/i,
  /password/i,
  /passwd/i,
  /\bpwd\b/i,
  /authorization/i,
  /\bauth\b/i,
  /credential/i,
  /private[_-]?key/i,
  /access[_-]?key/i,
  /client[_-]?secret/i,
  /signing[_-]?key/i,
  /cookie/i,
  /bearer/i,
  /\bpat\b/i,
  /x-api-key/i
]

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/,
  /^<[^>]+>$/,
  /^your[_-]/i,
  /^replace[_-]/i,
  /^changeme$/i,
  /^example$/i,
  /^placeholder$/i,
  /^\*{3,}$/,
  /^x{4,}$/i
]

const TOKEN_VALUE_PATTERNS: RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bhf_[A-Za-z0-9]{20,}\b/g,
  /\bsbp_[A-Za-z0-9]{20,}\b/g,
  /\bntn_[A-Za-z0-9]{20,}\b/g,
  /\bsecret_[A-Za-z0-9]{20,}\b/g,
  /\blin_api_[A-Za-z0-9]{20,}\b/g,
  /\bfigd_[A-Za-z0-9_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g
]

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectSecretValues(
  secretValues?: Iterable<string> | Record<string, string | undefined>
): string[] {
  if (!secretValues) return []
  const raw: string[] = []
  if (typeof (secretValues as Iterable<string>)[Symbol.iterator] === 'function') {
    for (const v of secretValues as Iterable<string>) {
      if (typeof v === 'string' && v.trim().length >= 4) {
        raw.push(v)
      }
    }
  } else if (typeof secretValues === 'object') {
    for (const v of Object.values(secretValues)) {
      if (typeof v === 'string' && v.trim().length >= 4) {
        raw.push(v)
      }
    }
  }
  // Sort longest first so shorter substrings do not partially corrupt longer secrets
  return Array.from(new Set(raw)).sort((a, b) => b.length - a.length)
}

/**
 * Heuristic to determine whether an env var or HTTP header key/value looks like a secret.
 */
export function looksLikeSecret(key: string, value?: string): boolean {
  const trimmedKey = (key || '').trim()
  const trimmedVal = typeof value === 'string' ? value.trim() : ''

  // Ignore obvious template placeholders like "${GITHUB_TOKEN}" or "<YOUR_KEY>"
  if (trimmedVal && PLACEHOLDER_PATTERNS.some((re) => re.test(trimmedVal))) {
    return false
  }

  // Connection strings with embedded password: protocol://user:pass@host
  if (trimmedVal && /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(trimmedVal)) {
    return true
  }

  if (trimmedKey && SECRET_KEY_PATTERNS.some((re) => re.test(trimmedKey))) {
    return true
  }

  if (!trimmedVal) return false

  if (/^(Bearer|Basic)\s+\S{8,}/i.test(trimmedVal)) {
    return true
  }

  for (const pattern of TOKEN_VALUE_PATTERNS) {
    pattern.lastIndex = 0
    if (pattern.test(trimmedVal)) {
      return true
    }
  }

  // High-entropy token heuristic: long single token without spaces, not a URL or file path
  if (
    trimmedVal.length >= 28 &&
    !/\s/.test(trimmedVal) &&
    !/^https?:\/\//i.test(trimmedVal) &&
    !/^[./~\\]/.test(trimmedVal) &&
    !/^[A-Za-z]:\\/.test(trimmedVal)
  ) {
    const hasUpper = /[A-Z]/.test(trimmedVal)
    const hasLower = /[a-z]/.test(trimmedVal)
    const hasDigit = /[0-9]/.test(trimmedVal)
    if ((hasUpper && hasLower && hasDigit) || /^[a-f0-9]{32,}$/i.test(trimmedVal)) {
      return true
    }
  }

  return false
}

/**
 * Replaces all known secret values and common inline token formats in a string.
 */
export function maskSecrets(
  text: string,
  secretValues?: Iterable<string> | Record<string, string | undefined>
): string {
  if (!text) return ''
  let output = String(text)

  const values = collectSecretValues(secretValues)
  for (const secret of values) {
    output = output.replace(new RegExp(escapeRegExp(secret), 'g'), REDACTED)
  }

  // Mask Authorization headers & Bearer/Basic schemes
  output = output.replace(
    /(Authorization\s*[:=]\s*(?:Bearer|Basic)?\s*)([^\s"',;]+)/gi,
    `$1${REDACTED}`
  )
  output = output.replace(/\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{8,})/gi, `$1 ${REDACTED}`)

  // Mask URL credentials protocol://user:pass@host
  output = output.replace(
    /([a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)([^/\s@]+)(@)/gi,
    `$1${REDACTED}$3`
  )

  // Mask well-known token prefixes
  for (const pattern of TOKEN_VALUE_PATTERNS) {
    pattern.lastIndex = 0
    output = output.replace(pattern, REDACTED)
  }

  return output
}

/**
 * Extracts and masks an error message safely.
 */
export function maskError(
  err: unknown,
  secretValues?: Iterable<string> | Record<string, string | undefined>
): string {
  const raw =
    err instanceof Error
      ? err.message || String(err)
      : typeof err === 'string'
        ? err
        : String(err ?? 'Erro desconhecido')
  return maskSecrets(raw, secretValues)
}

/**
 * Logs a message to console after masking any secret values.
 */
export function safePluginLog(
  level: 'log' | 'warn' | 'error',
  message: string,
  secretValues?: Iterable<string> | Record<string, string | undefined>
): void {
  const masked = maskSecrets(message, secretValues)
  console[level](masked)
}
