/** Funções puras do nome de exibição do usuário, compartilhadas entre main e renderer. */

export const USER_DISPLAY_NAME_MAX_LENGTH = 40
export const DEFAULT_USER_LABEL = 'Usuário'
export const DEFAULT_USER_INITIAL = 'U'

// Controles bidirecionais, espaço de largura zero e BOM. O ZWJ (U+200D) é mantido para emojis.
const INVISIBLE_CHARS = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g
const CONTROL_CHARS = /\p{Cc}/gu
const NOTHING_VISIBLE = /^[\p{Cf}\p{M}\s]*$/u

export function normalizeUserDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw
    .replace(CONTROL_CHARS, ' ')
    .replace(INVISIBLE_CHARS, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
  if (NOTHING_VISIBLE.test(cleaned)) return ''
  // Array.from conta code points, sem partir pares substitutos.
  return Array.from(cleaned).slice(0, USER_DISPLAY_NAME_MAX_LENGTH).join('').trim()
}

export function validateUserDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('Nome inválido. Informe um texto.')
  }
  return normalizeUserDisplayName(raw)
}

export function resolveUserDisplay(name: string | undefined): { label: string; initial: string } {
  const label = normalizeUserDisplayName(name)
  if (!label) {
    return { label: DEFAULT_USER_LABEL, initial: DEFAULT_USER_INITIAL }
  }
  const [first] = Array.from(label)
  // Alguns caracteres viram dois ao maiusculizar (ß → SS); o avatar comporta um.
  const [initial] = Array.from(first.toLocaleUpperCase('pt-BR'))
  return { label, initial }
}
