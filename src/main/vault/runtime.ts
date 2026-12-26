import type {
  AgentId,
  AgentProfile,
  ModelsSettings,
  PermissionAction
} from '../../renderer/src/types'
import {
  formatVaultRef,
  isDangerousEnvVarName,
  parseVaultRef,
  PROVIDER_SECRET_ENV_MAP,
  validateAgentEnvVarName
} from '../../shared/vault'
import { getVaultCredentialPolicy } from '../permissions'
import { storageManager } from '../storage'
import { vaultService, type VaultService } from './service'

export interface ResolveVaultEnvForRunParams {
  cliId: AgentId
  agentProfile?: AgentProfile | null
  vault?: Pick<VaultService, 'resolveManyByRefs'>
  getModelsSettings?: () => ModelsSettings
  getPolicy?: (agentProfile?: AgentProfile | null) => PermissionAction
}

export interface ResolveVaultEnvForRunResult {
  env: Record<string, string>
  warning: string | null
  policy: PermissionAction
}

export function resolveVaultEnvForRun(
  params: ResolveVaultEnvForRunParams
): ResolveVaultEnvForRunResult {
  const modelsSettings = params.getModelsSettings
    ? params.getModelsSettings()
    : storageManager.getModelsSettings()

  const pendingMappings: Array<{ envName: string; ref: string }> = []

  const providerRef = modelsSettings?.providerSecretRefs?.[params.cliId]
  const providerEnvName = PROVIDER_SECRET_ENV_MAP[params.cliId]
  if (providerRef && providerEnvName) {
    const slug = parseVaultRef(providerRef)
    if (slug && !isDangerousEnvVarName(providerEnvName)) {
      pendingMappings.push({ envName: providerEnvName, ref: formatVaultRef(slug) })
    }
  }

  for (const mapping of params.agentProfile?.vaultEnv || []) {
    try {
      const cleanName = validateAgentEnvVarName(mapping.name)
      const slug = parseVaultRef(mapping.secret)
      if (slug) {
        pendingMappings.push({ envName: cleanName, ref: formatVaultRef(slug) })
      }
    } catch {
      // Ignore invalid or dangerous env var names at runtime as defense in depth
    }
  }

  const policy = params.getPolicy
    ? params.getPolicy(params.agentProfile)
    : getVaultCredentialPolicy(params.agentProfile)

  if (pendingMappings.length === 0) {
    return { env: {}, warning: null, policy }
  }

  if (policy === 'ask') {
    return {
      env: {},
      policy,
      warning:
        'Credenciais do Cofre não foram usadas: a permissão está em Perguntar. Mude para Permitir nas Configurações > Permissões.'
    }
  }

  if (policy === 'deny') {
    return {
      env: {},
      policy,
      warning:
        'Credenciais do Cofre não foram usadas: a permissão está em Negar. Mude para Permitir nas Configurações > Permissões.'
    }
  }

  const vault = params.vault ?? vaultService
  const uniqueRefs = Array.from(new Set(pendingMappings.map((m) => m.ref)))
  const resolvedByRef = vault.resolveManyByRefs(uniqueRefs, { touchLastUsed: true })

  const env: Record<string, string> = {}
  const missingRefs: string[] = []

  for (const { envName, ref } of pendingMappings) {
    const value = resolvedByRef[ref]
    if (typeof value === 'string') {
      env[envName] = value
    } else {
      missingRefs.push(ref)
    }
  }

  const warning =
    missingRefs.length > 0
      ? `Alguns segredos do Cofre vinculados não foram encontrados: ${Array.from(new Set(missingRefs)).join(', ')}.`
      : null

  return { env, warning, policy }
}
