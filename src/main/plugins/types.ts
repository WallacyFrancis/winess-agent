export * from '../../renderer/src/types'

import type {
  DetectedCliMcpEntry,
  PluginRecord
} from '../../renderer/src/types'

export const AUTH_TOKEN_SECRET_KEY = '__auth_token__'

export interface PluginsStoreFile {
  version: 1
  updatedAt: string
  plugins: PluginRecord[]
}

export interface SecretsVaultFile {
  version: 1
  updatedAt: string
  /** Map of secretId -> base64-encoded encrypted buffer from Electron safeStorage */
  secrets: Record<string, string>
}

export interface DetectedCliMcpInternal extends DetectedCliMcpEntry {
  rawEnv: Record<string, string>
  rawHeaders: Record<string, string>
  bearerTokenEnvVar?: string
}
