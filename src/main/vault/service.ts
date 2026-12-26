import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type {
  AgentId,
  AgentProfile,
  ModelsSettings,
  PluginRecord,
  VaultConsumerRef,
  VaultSecretMeta,
  VaultSecretType,
  VaultStatus
} from '../../renderer/src/types'
import {
  formatVaultRef,
  parseVaultRef,
  slugifyVaultName,
  validateVaultCreatePayload,
  validateVaultDeletePayload,
  validateVaultReplaceValuePayload,
  validateVaultSlug,
  validateVaultUpdateMetaPayload
} from '../../shared/vault'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import type {
  SafeStorageAdapter,
  VaultSecretRecord,
  VaultServiceDeps,
  VaultStoreFile
} from './types'

const LAST_USED_THROTTLE_MS = 60_000

const AGENT_DISPLAY_LABELS: Partial<Record<AgentId, string>> = {
  codex: 'Codex',
  gemini: 'Google Gemini',
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  cursor: 'Cursor Agent'
}

export class BasicTextConfirmationRequiredError extends Error {
  readonly code = 'BASIC_TEXT_CONFIRMATION_REQUIRED'
  readonly backend = 'basic_text'

  constructor() {
    super(
      'O cofre do sistema está usando o backend "basic_text" (sem chaveiro criptografado do SO). Confirme explicitamente para salvar segredos.'
    )
    this.name = 'BasicTextConfirmationRequiredError'
  }
}

function getDefaultSafeStorage(): SafeStorageAdapter | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { safeStorage?: SafeStorageAdapter }
    return electron?.safeStorage ?? null
  } catch {
    return null
  }
}

function defaultListAgents(): AgentProfile[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { listAgents } = require('../agents/storage') as {
      listAgents: () => AgentProfile[]
    }
    return listAgents()
  } catch {
    return []
  }
}

function defaultListPlugins(): PluginRecord[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { pluginStorage } = require('../plugins/storage') as {
      pluginStorage: { listPlugins: () => PluginRecord[] }
    }
    return pluginStorage.listPlugins()
  } catch {
    return []
  }
}

function setPrivateFileMode(filePath: string): void {
  try {
    fs.chmodSync(filePath, 0o600)
  } catch {
    // ignore on platforms without POSIX chmod
  }
}

export class VaultService {
  private readonly deps: VaultServiceDeps
  private readonly lastUsedWriteAt = new Map<string, number>()

  constructor(deps: VaultServiceDeps = {}) {
    this.deps = deps
  }

  getVaultPath(): string {
    return this.deps.vaultPath ?? path.join(WINESS_DIR, 'vault.json')
  }

  getLegacySecretsPath(): string {
    return this.deps.legacySecretsPath ?? path.join(WINESS_DIR, 'secrets.bin')
  }

  private getPluginsPath(): string {
    return this.deps.pluginsPath ?? path.join(WINESS_DIR, 'plugins.json')
  }

  private getSafeStorage(): SafeStorageAdapter | null {
    return this.deps.safeStorage ?? getDefaultSafeStorage()
  }

  private ensureParentDir(): void {
    const dir = path.dirname(this.getVaultPath())
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
  }

  getStatus(): VaultStatus {
    const ss = this.getSafeStorage()
    let backend = 'unknown'
    let encryptionAvailable = false

    try {
      encryptionAvailable = Boolean(ss?.isEncryptionAvailable?.())
    } catch {
      encryptionAvailable = false
    }

    try {
      if (typeof ss?.getSelectedStorageBackend === 'function') {
        backend = ss.getSelectedStorageBackend() || 'unknown'
      } else if (process.platform === 'darwin') {
        backend = 'keychain'
      } else if (process.platform === 'win32') {
        backend = 'dpapi'
      }
    } catch {
      backend = 'unknown'
    }

    return {
      backend,
      isBasicText: backend === 'basic_text',
      encryptionAvailable
    }
  }

  assertCanSaveSecrets(allowBasicText?: boolean): void {
    const status = this.getStatus()
    if (!status.encryptionAvailable) {
      throw new Error(
        'A criptografia segura (safeStorage) não está disponível neste ambiente. Não é possível salvar segredos.'
      )
    }
    if (status.isBasicText && !allowBasicText) {
      throw new BasicTextConfirmationRequiredError()
    }
  }

  private readStore(): VaultStoreFile {
    this.ensureParentDir()
    const vaultPath = this.getVaultPath()
    const now = new Date().toISOString()

    if (!fs.existsSync(vaultPath)) {
      return { version: 1, updatedAt: now, secrets: [] }
    }

    try {
      const raw = fs.readFileSync(vaultPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<VaultStoreFile>
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.secrets)
      ) {
        throw new Error('Malformed vault.json structure')
      }
      return {
        version: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now,
        ...(typeof parsed.migratedLegacyAt === 'string'
          ? { migratedLegacyAt: parsed.migratedLegacyAt }
          : {}),
        secrets: parsed.secrets.filter(
          (item): item is VaultSecretRecord =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.slug === 'string' &&
            typeof item.ciphertext === 'string'
        )
      }
    } catch (err) {
      console.error('[Winess Vault] Failed to read vault.json, archiving corrupt file:', err)
      try {
        fs.renameSync(vaultPath, `${vaultPath}.corrupt-${Date.now()}`)
      } catch {
        // ignore
      }
      return { version: 1, updatedAt: now, secrets: [] }
    }
  }

  private writeStore(store: VaultStoreFile): void {
    this.ensureParentDir()
    const vaultPath = this.getVaultPath()
    const payload: VaultStoreFile = {
      ...store,
      version: 1,
      updatedAt: new Date().toISOString()
    }
    writeJsonAtomic(vaultPath, payload)
    setPrivateFileMode(vaultPath)
  }

  private computeUsedByMap(records: VaultSecretRecord[]): Map<string, VaultConsumerRef[]> {
    const map = new Map<string, VaultConsumerRef[]>()
    const slugToId = new Map<string, string>()
    const legacyToId = new Map<string, string>()

    for (const rec of records) {
      map.set(rec.id, [])
      slugToId.set(rec.slug, rec.id)
      if (rec.legacySecretId) {
        legacyToId.set(rec.legacySecretId, rec.id)
      }
    }

    const modelsSettings: ModelsSettings = this.deps.getModelsSettings
      ? this.deps.getModelsSettings()
      : storageManager.getModelsSettings()

    if (modelsSettings?.providerSecretRefs) {
      for (const [agentId, ref] of Object.entries(modelsSettings.providerSecretRefs)) {
        const slug = parseVaultRef(ref)
        if (!slug) continue
        const secretId = slugToId.get(slug)
        if (!secretId) continue
        map.get(secretId)!.push({
          kind: 'model',
          id: agentId,
          label: 'Modelos e provedores',
          detail: AGENT_DISPLAY_LABELS[agentId as AgentId] || agentId
        })
      }
    }

    const agents = this.deps.listAgents ? this.deps.listAgents() : defaultListAgents()
    for (const agent of agents) {
      const seenForAgent = new Set<string>()
      for (const mapping of agent.vaultEnv || []) {
        const slug = parseVaultRef(mapping.secret)
        if (!slug) continue
        const secretId = slugToId.get(slug)
        if (!secretId || seenForAgent.has(secretId)) continue
        seenForAgent.add(secretId)
        map.get(secretId)!.push({
          kind: 'agent',
          id: agent.id,
          label: agent.name
        })
      }
    }

    const plugins = this.deps.listPlugins ? this.deps.listPlugins() : this.readPluginsFallback()
    for (const plugin of plugins) {
      const seenForPlugin = new Set<string>()
      for (const refVal of Object.values(plugin.secretRefs || {})) {
        if (typeof refVal !== 'string') continue
        const slug = parseVaultRef(refVal)
        const secretId = slug ? slugToId.get(slug) : legacyToId.get(refVal)
        if (!secretId || seenForPlugin.has(secretId)) continue
        seenForPlugin.add(secretId)
        map.get(secretId)!.push({
          kind: 'plugin',
          id: plugin.id,
          label: plugin.name
        })
      }
    }

    return map
  }

  private readPluginsFallback(): PluginRecord[] {
    const pluginsPath = this.getPluginsPath()
    if (fs.existsSync(pluginsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(pluginsPath, 'utf-8')) as {
          plugins?: PluginRecord[]
        }
        if (Array.isArray(parsed?.plugins)) return parsed.plugins
      } catch {
        // fallback below
      }
    }
    return defaultListPlugins()
  }

  private toMeta(record: VaultSecretRecord, usedBy: VaultConsumerRef[]): VaultSecretMeta {
    return {
      id: record.id,
      name: record.name,
      slug: record.slug,
      type: record.type,
      ...(record.type === 'login' && record.username ? { username: record.username } : {}),
      ...(record.url ? { url: record.url } : {}),
      ...(record.description ? { description: record.description } : {}),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      lastUsedAt: record.lastUsedAt ?? null,
      usedBy
    }
  }

  private ensureUniqueSlug(baseSlug: string, existingSlugs: Set<string>): string {
    if (!existingSlugs.has(baseSlug)) return baseSlug
    let counter = 2
    while (existingSlugs.has(`${baseSlug}-${counter}`)) {
      counter++
    }
    return `${baseSlug}-${counter}`
  }

  private encryptPlaintext(plaintext: string): string {
    const ss = this.getSafeStorage()
    if (!ss) {
      throw new Error('safeStorage indisponível para cifrar segredo.')
    }
    return ss.encryptString(plaintext).toString('base64')
  }

  private decryptCiphertext(ciphertext: string, label: string): string | null {
    const ss = this.getSafeStorage()
    if (!ss) return null
    try {
      return ss.decryptString(Buffer.from(ciphertext, 'base64'))
    } catch (err) {
      console.error(`[Winess Vault] Failed to decrypt secret "${label}":`, err)
      return null
    }
  }

  list(): VaultSecretMeta[] {
    const store = this.readStore()
    const usedByMap = this.computeUsedByMap(store.secrets)
    return store.secrets
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((rec) => this.toMeta(rec, usedByMap.get(rec.id) ?? []))
  }

  getMeta(id: string): VaultSecretMeta | null {
    const store = this.readStore()
    const rec = store.secrets.find((s) => s.id === id)
    if (!rec) return null
    const usedByMap = this.computeUsedByMap(store.secrets)
    return this.toMeta(rec, usedByMap.get(rec.id) ?? [])
  }

  getMetaBySlug(slug: string): VaultSecretMeta | null {
    const normalized = parseVaultRef(slug) ?? slug.trim().toLowerCase()
    const store = this.readStore()
    const rec = store.secrets.find((s) => s.slug === normalized)
    if (!rec) return null
    const usedByMap = this.computeUsedByMap(store.secrets)
    return this.toMeta(rec, usedByMap.get(rec.id) ?? [])
  }

  create(payload: unknown): VaultSecretMeta {
    const valid = validateVaultCreatePayload(payload)
    this.assertCanSaveSecrets(valid.allowBasicText)

    const store = this.readStore()
    const existingSlugs = new Set(store.secrets.map((s) => s.slug))

    const rawObj = payload as Record<string, unknown>
    const hasExplicitSlug = typeof rawObj.slug === 'string' && rawObj.slug.trim().length > 0
    const candidateSlug = validateVaultSlug(valid.slug || slugifyVaultName(valid.name))

    let finalSlug = candidateSlug
    if (existingSlugs.has(candidateSlug)) {
      if (hasExplicitSlug) {
        throw new Error(
          `Já existe um segredo com a referência ${formatVaultRef(candidateSlug)}.`
        )
      }
      finalSlug = this.ensureUniqueSlug(candidateSlug, existingSlugs)
    }

    const now = new Date().toISOString()
    const record: VaultSecretRecord = {
      id: `sec_${crypto.randomUUID()}`,
      name: valid.name,
      slug: finalSlug,
      type: valid.type,
      ...(valid.type === 'login' && valid.username ? { username: valid.username } : {}),
      ...(valid.url ? { url: valid.url } : {}),
      ...(valid.description ? { description: valid.description } : {}),
      ciphertext: this.encryptPlaintext(valid.value),
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null
    }

    store.secrets.push(record)
    this.writeStore(store)

    const usedByMap = this.computeUsedByMap(store.secrets)
    return this.toMeta(record, usedByMap.get(record.id) ?? [])
  }

  updateMeta(payload: unknown): VaultSecretMeta {
    const valid = validateVaultUpdateMetaPayload(payload)
    const rawObj = payload as Record<string, unknown>
    const store = this.readStore()
    const idx = store.secrets.findIndex((s) => s.id === valid.id)
    if (idx === -1) {
      throw new Error('Segredo não encontrado no Cofre.')
    }

    const current = store.secrets[idx]
    const nextType: VaultSecretType = valid.type ?? current.type
    const next: VaultSecretRecord = {
      ...current,
      type: nextType,
      name: valid.name ?? current.name,
      updatedAt: new Date().toISOString()
    }

    if (nextType !== 'login') {
      delete next.username
    } else if ('username' in rawObj) {
      if (valid.username) {
        next.username = valid.username
      } else {
        delete next.username
      }
    }

    if ('url' in rawObj) {
      if (valid.url) {
        next.url = valid.url
      } else {
        delete next.url
      }
    }

    if ('description' in rawObj) {
      if (valid.description) {
        next.description = valid.description
      } else {
        delete next.description
      }
    }

    store.secrets[idx] = next
    this.writeStore(store)

    const usedByMap = this.computeUsedByMap(store.secrets)
    return this.toMeta(next, usedByMap.get(next.id) ?? [])
  }

  replaceValue(payload: unknown): VaultSecretMeta {
    const valid = validateVaultReplaceValuePayload(payload)
    this.assertCanSaveSecrets(valid.allowBasicText)

    const store = this.readStore()
    const idx = store.secrets.findIndex((s) => s.id === valid.id)
    if (idx === -1) {
      throw new Error('Segredo não encontrado no Cofre.')
    }

    const current = store.secrets[idx]
    const next: VaultSecretRecord = {
      ...current,
      ciphertext: this.encryptPlaintext(valid.value),
      updatedAt: new Date().toISOString()
    }
    store.secrets[idx] = next
    this.writeStore(store)

    const usedByMap = this.computeUsedByMap(store.secrets)
    return this.toMeta(next, usedByMap.get(next.id) ?? [])
  }

  delete(payload: unknown): boolean {
    const valid = validateVaultDeletePayload(payload)
    const store = this.readStore()
    const nextSecrets = store.secrets.filter((s) => s.id !== valid.id)
    if (nextSecrets.length === store.secrets.length) {
      return false
    }
    store.secrets = nextSecrets
    this.writeStore(store)
    this.lastUsedWriteAt.delete(valid.id)
    return true
  }

  private touchLastUsed(ids: string[]): void {
    if (ids.length === 0) return
    const nowMs = Date.now()
    const store = this.readStore()
    const idSet = new Set(ids)
    let dirty = false
    const nowIso = new Date(nowMs).toISOString()

    for (const rec of store.secrets) {
      if (!idSet.has(rec.id)) continue
      const lastPersisted = this.lastUsedWriteAt.get(rec.id) ?? 0
      if (rec.lastUsedAt === null || nowMs - lastPersisted >= LAST_USED_THROTTLE_MS) {
        rec.lastUsedAt = nowIso
        this.lastUsedWriteAt.set(rec.id, nowMs)
        dirty = true
      }
    }

    if (dirty) {
      this.writeStore(store)
    }
  }

  /**
   * Resolves a single {{cofre:slug}} or slug to its plaintext secret value.
   * Main process only.
   */
  resolveByRef(refOrSlug: string, options?: { touchLastUsed?: boolean }): string | null {
    const slug = parseVaultRef(refOrSlug) ?? refOrSlug.trim().toLowerCase()
    if (!slug) return null
    const store = this.readStore()
    const rec = store.secrets.find((s) => s.slug === slug)
    if (!rec) return null
    const value = this.decryptCiphertext(rec.ciphertext, rec.slug)
    if (value === null) return null
    if (options?.touchLastUsed !== false) {
      this.touchLastUsed([rec.id])
    }
    return value
  }

  /**
   * Resolves multiple {{cofre:slug}} references in a single store read/write pass.
   */
  resolveManyByRefs(
    refs: string[],
    options?: { touchLastUsed?: boolean }
  ): Record<string, string> {
    const result: Record<string, string> = {}
    if (!refs || refs.length === 0) return result

    const store = this.readStore()
    const bySlug = new Map(store.secrets.map((s) => [s.slug, s]))
    const touchedIds: string[] = []

    for (const ref of refs) {
      const slug = parseVaultRef(ref) ?? ref.trim().toLowerCase()
      if (!slug) continue
      const rec = bySlug.get(slug)
      if (!rec) continue
      const decrypted = this.decryptCiphertext(rec.ciphertext, rec.slug)
      if (decrypted !== null) {
        result[ref] = decrypted
        touchedIds.push(rec.id)
      }
    }

    if (options?.touchLastUsed !== false && touchedIds.length > 0) {
      this.touchLastUsed(touchedIds)
    }
    return result
  }

  /**
   * Returns all decrypted secret values for masking logs/streams/persistence.
   */
  getKnownSecretValues(): string[] {
    const store = this.readStore()
    const values: string[] = []
    for (const rec of store.secrets) {
      const decrypted = this.decryptCiphertext(rec.ciphertext, rec.slug)
      if (decrypted && decrypted.trim().length > 0) {
        values.push(decrypted)
      }
    }
    return values
  }

  // -------------------------------------------------------------------------
  // Legacy secrets.bin migration & plugin compatibility
  // -------------------------------------------------------------------------

  private readLegacySecretsMap(): Record<string, string> {
    const legacyPath = this.getLegacySecretsPath()
    if (!fs.existsSync(legacyPath)) return {}
    try {
      const parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf-8')) as {
        version?: number
        secrets?: Record<string, string>
      }
      if (
        parsed &&
        parsed.version === 1 &&
        parsed.secrets &&
        typeof parsed.secrets === 'object' &&
        !Array.isArray(parsed.secrets)
      ) {
        return parsed.secrets
      }
    } catch {
      // ignore malformed legacy file
    }
    return {}
  }

  migrateLegacySecrets(): { migrated: number; skipped: number } {
    const legacySecrets = this.readLegacySecretsMap()
    const legacyEntries = Object.entries(legacySecrets)
    if (legacyEntries.length === 0) {
      return { migrated: 0, skipped: 0 }
    }

    const store = this.readStore()
    const existingLegacyIds = new Set(
      store.secrets.map((s) => s.legacySecretId).filter((id): id is string => Boolean(id))
    )
    const existingSlugs = new Set(store.secrets.map((s) => s.slug))

    const plugins = this.readPluginsFallback()
    const legacyMetaLookup = new Map<string, { pluginName: string; key: string }>()
    for (const plugin of plugins) {
      for (const [key, secretId] of Object.entries(plugin.secretRefs || {})) {
        if (typeof secretId === 'string') {
          legacyMetaLookup.set(secretId, { pluginName: plugin.name, key })
        }
      }
    }

    let migrated = 0
    let skipped = 0
    const now = new Date().toISOString()

    for (const [legacySecretId, ciphertext] of legacyEntries) {
      if (!legacySecretId || typeof ciphertext !== 'string' || !ciphertext) {
        skipped++
        continue
      }
      if (existingLegacyIds.has(legacySecretId)) {
        skipped++
        continue
      }

      const info = legacyMetaLookup.get(legacySecretId)
      const [pluginPart, keyPart] = legacySecretId.split('::')
      const keyLabel =
        (info?.key || keyPart) === '__auth_token__' ? 'Token' : info?.key || keyPart || 'Segredo'
      const ownerLabel = info?.pluginName || pluginPart || 'Plugin'
      const friendlyName = `${ownerLabel} · ${keyLabel}`
      const baseSlug = slugifyVaultName(`${ownerLabel}-${keyLabel}`)
      const uniqueSlug = this.ensureUniqueSlug(baseSlug, existingSlugs)
      existingSlugs.add(uniqueSlug)
      existingLegacyIds.add(legacySecretId)

      const type: VaultSecretType = /key/i.test(keyLabel) ? 'api-key' : 'token'

      store.secrets.push({
        id: `sec_${crypto.randomUUID()}`,
        name: friendlyName,
        slug: uniqueSlug,
        type,
        description: `Migrado automaticamente do plugin ${ownerLabel}`,
        ciphertext,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: null,
        legacySecretId
      })
      migrated++
    }

    if (migrated > 0) {
      store.migratedLegacyAt = now
      this.writeStore(store)
    }

    return { migrated, skipped }
  }

  setLegacySecrets(
    entries: Record<string, string>,
    options?: {
      allowBasicText?: boolean
      metadataBySecretId?: Record<string, { name?: string; type?: VaultSecretType; description?: string }>
    }
  ): void {
    const keys = Object.keys(entries)
    if (keys.length === 0) return

    this.assertCanSaveSecrets(options?.allowBasicText)
    const store = this.readStore()
    const existingSlugs = new Set(store.secrets.map((s) => s.slug))
    const now = new Date().toISOString()

    for (const [secretId, plaintext] of Object.entries(entries)) {
      if (!secretId) continue
      const refSlug = parseVaultRef(secretId)
      const existingIdx = store.secrets.findIndex(
        (s) => s.legacySecretId === secretId || (refSlug ? s.slug === refSlug : false)
      )
      const encrypted = this.encryptPlaintext(plaintext)

      if (existingIdx !== -1) {
        store.secrets[existingIdx] = {
          ...store.secrets[existingIdx],
          ciphertext: encrypted,
          updatedAt: now
        }
      } else {
        const meta = options?.metadataBySecretId?.[secretId]
        const [pluginPart, keyPart] = secretId.split('::')
        const fallbackKey = keyPart === '__auth_token__' ? 'Token' : keyPart || 'Segredo'
        const name = meta?.name || `${pluginPart || 'Plugin'} · ${fallbackKey}`
        const baseSlug = refSlug || slugifyVaultName(name)
        const slug = this.ensureUniqueSlug(baseSlug, existingSlugs)
        existingSlugs.add(slug)

        store.secrets.push({
          id: `sec_${crypto.randomUUID()}`,
          name,
          slug,
          type: meta?.type ?? (/key/i.test(fallbackKey) ? 'api-key' : 'token'),
          ...(meta?.description ? { description: meta.description } : {}),
          ciphertext: encrypted,
          createdAt: now,
          updatedAt: now,
          lastUsedAt: null,
          ...(refSlug ? {} : { legacySecretId: secretId })
        })
      }
    }

    this.writeStore(store)
  }

  getLegacySecret(secretId: string, options?: { touchLastUsed?: boolean }): string | null {
    if (!secretId) return null
    const refSlug = parseVaultRef(secretId)
    const store = this.readStore()
    const rec = store.secrets.find(
      (s) => s.legacySecretId === secretId || (refSlug ? s.slug === refSlug : false)
    )
    if (rec) {
      const decrypted = this.decryptCiphertext(rec.ciphertext, rec.slug)
      if (decrypted !== null && options?.touchLastUsed !== false) {
        this.touchLastUsed([rec.id])
      }
      return decrypted
    }

    // Fallback to legacy secrets.bin if not yet migrated
    const legacyMap = this.readLegacySecretsMap()
    const encoded = legacyMap[secretId]
    if (!encoded) return null
    return this.decryptCiphertext(encoded, secretId)
  }

  getLegacySecrets(
    secretIds: string[],
    options?: { touchLastUsed?: boolean }
  ): Record<string, string> {
    const result: Record<string, string> = {}
    if (!secretIds || secretIds.length === 0) return result

    const store = this.readStore()
    const legacyMap = this.readLegacySecretsMap()
    const touchedIds: string[] = []

    for (const secretId of secretIds) {
      const refSlug = parseVaultRef(secretId)
      const rec = store.secrets.find(
        (s) => s.legacySecretId === secretId || (refSlug ? s.slug === refSlug : false)
      )
      if (rec) {
        const decrypted = this.decryptCiphertext(rec.ciphertext, rec.slug)
        if (decrypted !== null) {
          result[secretId] = decrypted
          touchedIds.push(rec.id)
        }
      } else if (legacyMap[secretId]) {
        const decrypted = this.decryptCiphertext(legacyMap[secretId], secretId)
        if (decrypted !== null) {
          result[secretId] = decrypted
        }
      }
    }

    if (options?.touchLastUsed !== false && touchedIds.length > 0) {
      this.touchLastUsed(touchedIds)
    }
    return result
  }

  hasLegacySecret(secretId: string): boolean {
    if (!secretId) return false
    const refSlug = parseVaultRef(secretId)
    const store = this.readStore()
    if (
      store.secrets.some(
        (s) => s.legacySecretId === secretId || (refSlug ? s.slug === refSlug : false)
      )
    ) {
      return true
    }
    const legacyMap = this.readLegacySecretsMap()
    return typeof legacyMap[secretId] === 'string' && legacyMap[secretId].length > 0
  }

  deleteLegacySecrets(secretIds: string[]): number {
    if (!secretIds || secretIds.length === 0) return 0
    const idSet = new Set(secretIds.filter(Boolean))
    const store = this.readStore()
    const before = store.secrets.length
    store.secrets = store.secrets.filter(
      (s) => !s.legacySecretId || !idSet.has(s.legacySecretId)
    )
    const removed = before - store.secrets.length
    if (removed > 0) {
      this.writeStore(store)
    }
    return removed
  }
}

export const vaultService = new VaultService()
