import path from 'path'
import { WINESS_DIR } from '../storage'
import { BasicTextConfirmationRequiredError, vaultService } from '../vault/service'
import type { PluginRecord, PluginVaultStatus, VaultSecretType } from './types'

export const SECRETS_PATH = path.join(WINESS_DIR, 'secrets.bin')

export { BasicTextConfirmationRequiredError }

export interface LegacySetSecretsOptions {
  allowBasicText?: boolean
  metadataBySecretId?: Record<
    string,
    { name?: string; type?: VaultSecretType; description?: string }
  >
}

export class SecretVault {
  getVaultStatus(): PluginVaultStatus {
    return vaultService.getStatus()
  }

  assertCanSaveSecrets(allowBasicText?: boolean): void {
    vaultService.assertCanSaveSecrets(allowBasicText)
  }

  setSecret(secretId: string, plaintext: string, options?: LegacySetSecretsOptions): void {
    this.setSecrets({ [secretId]: plaintext }, options)
  }

  setSecrets(entries: Record<string, string>, options?: LegacySetSecretsOptions): void {
    vaultService.setLegacySecrets(entries, options)
  }

  getSecret(secretId: string): string | null {
    return vaultService.getLegacySecret(secretId)
  }

  getSecrets(secretIds: string[]): Record<string, string> {
    return vaultService.getLegacySecrets(secretIds)
  }

  hasSecret(secretId: string): boolean {
    return vaultService.hasLegacySecret(secretId)
  }

  deleteSecret(secretId: string): boolean {
    return this.deleteSecrets([secretId]) > 0
  }

  deleteSecrets(secretIds: string[]): number {
    return vaultService.deleteLegacySecrets(secretIds)
  }

  /**
   * Resolves all secrets referenced by a plugin's secretRefs map (key -> decrypted value).
   */
  resolvePluginSecrets(plugin: Pick<PluginRecord, 'secretRefs'>): Record<string, string> {
    const resolved: Record<string, string> = {}
    const refs = plugin.secretRefs || {}
    const entries = Object.entries(refs)
    if (entries.length === 0) return resolved

    const secretIds = entries.map(([, secretId]) => secretId).filter(Boolean)
    const decryptedBySecretId = vaultService.getLegacySecrets(secretIds, { touchLastUsed: true })

    for (const [key, secretId] of entries) {
      const value = decryptedBySecretId[secretId]
      if (typeof value === 'string') {
        resolved[key] = value
      }
    }
    return resolved
  }

  /**
   * Returns secret keys referenced by a plugin that are not present in this machine's vault.
   */
  getMissingSecretKeys(plugin: Pick<PluginRecord, 'secretRefs'>): string[] {
    const refs = plugin.secretRefs || {}
    const entries = Object.entries(refs)
    if (entries.length === 0) return []

    const missing: string[] = []
    for (const [key, secretId] of entries) {
      if (!vaultService.hasLegacySecret(secretId)) {
        missing.push(key)
      }
    }
    return missing
  }
}

export const secretVault = new SecretVault()
