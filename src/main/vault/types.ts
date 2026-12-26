import type {
  AgentProfile,
  ModelsSettings,
  PluginRecord,
  VaultSecretType
} from '../../renderer/src/types'

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean
  getSelectedStorageBackend?(): string
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export interface VaultSecretRecord {
  id: string
  name: string
  slug: string
  type: VaultSecretType
  username?: string
  url?: string
  description?: string
  ciphertext: string
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
  legacySecretId?: string
}

export interface VaultStoreFile {
  version: 1
  updatedAt: string
  migratedLegacyAt?: string
  secrets: VaultSecretRecord[]
}

export interface VaultServiceDeps {
  vaultPath?: string
  legacySecretsPath?: string
  pluginsPath?: string
  safeStorage?: SafeStorageAdapter
  getModelsSettings?: () => ModelsSettings
  listAgents?: () => AgentProfile[]
  listPlugins?: () => PluginRecord[]
}
