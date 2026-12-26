import os from 'os'
import path from 'path'
import { normalizeUserDisplayName } from '../../shared/userProfile'

export interface UserNameDeps {
  platform?: NodeJS.Platform
  homedir?: () => string
  username?: () => string
}

/**
 * Sugere um nome a partir da pasta pessoal do SO, com fallback para o usuário do sistema.
 * Nunca lança e nunca registra o nome em log.
 */
export function detectUserDisplayName(deps: UserNameDeps = {}): string {
  const {
    platform = process.platform,
    homedir = () => os.homedir(),
    username = () => os.userInfo().username
  } = deps

  try {
    const paths = platform === 'win32' ? path.win32 : path.posix
    const base = paths.basename(homedir())
    if (base !== '.' && base !== '..') {
      const name = normalizeUserDisplayName(base)
      if (name) return name
    }
  } catch {
    // Segue para o usuário do sistema
  }

  try {
    return normalizeUserDisplayName(username())
  } catch {
    return ''
  }
}
