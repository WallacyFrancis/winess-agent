import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { buildSync } = require('esbuild')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

const bundleCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-vault-test-bundle-'))
const outBundle = path.join(bundleCacheDir, 'vault-bundle.cjs')

const entrySource = `
export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/shared/vault.ts'))};
export { normalizeModelsSettings, validateModelsSettingsPatch } from ${JSON.stringify(path.join(ROOT_DIR, 'src/shared/settings.ts'))};
export { BasicTextConfirmationRequiredError, VaultService } from ${JSON.stringify(path.join(ROOT_DIR, 'src/main/vault/service.ts'))};
export { resolveVaultEnvForRun } from ${JSON.stringify(path.join(ROOT_DIR, 'src/main/vault/runtime.ts'))};
export { maskSecrets, maskError } from ${JSON.stringify(path.join(ROOT_DIR, 'src/main/vault/mask.ts'))};
export * from ${JSON.stringify(path.join(ROOT_DIR, 'src/renderer/src/components/settings/vaultUtils.ts'))};
`

const entryFile = path.join(bundleCacheDir, 'entry.ts')
fs.writeFileSync(entryFile, entrySource, 'utf-8')

buildSync({
  entryPoints: [entryFile],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: outBundle,
  external: ['electron']
})

const mod = require(outBundle)

function createFakeSafeStorage({ backend = 'gnome_libsecret', available = true } = {}) {
  const PREFIX = 'ENC::'
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (plain) => Buffer.from(`${PREFIX}${plain}`, 'utf-8'),
    decryptString: (buf) => {
      const str = buf.toString('utf-8')
      if (!str.startsWith(PREFIX)) {
        throw new Error('Invalid ciphertext')
      }
      return str.slice(PREFIX.length)
    }
  }
}

function makeTempWinessDir() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-vault-home-'))
  const winessDir = path.join(home, '.winess')
  fs.mkdirSync(winessDir, { recursive: true })
  return { home, winessDir }
}

test('1. CRUD atômico em vault.json, slug, login username, url e zero vazamento de segredo em metadados', () => {
  const { winessDir } = makeTempWinessDir()
  const vaultPath = path.join(winessDir, 'vault.json')
  const ss = createFakeSafeStorage()

  const modelsRef = { enabledAgents: ['gemini'], agentPriority: ['gemini'], selectedModels: {}, hiddenModels: {}, providerSecretRefs: {} }
  const agentsRef = []
  const pluginsRef = []

  const vault = new mod.VaultService({
    vaultPath,
    legacySecretsPath: path.join(winessDir, 'secrets.bin'),
    pluginsPath: path.join(winessDir, 'plugins.json'),
    safeStorage: ss,
    getModelsSettings: () => modelsRef,
    listAgents: () => agentsRef,
    listPlugins: () => pluginsRef
  })

  const secretValue = 'sk-super-secret-value-1234567890'
  const created = vault.create({
    type: 'api-key',
    name: 'Gemini API',
    value: secretValue,
    url: 'https://ai.google.dev',
    description: 'Chave principal'
  })

  assert.equal(created.slug, 'gemini-api')
  assert.equal(created.type, 'api-key')
  assert.equal(created.url, 'https://ai.google.dev')
  assert.equal(created.description, 'Chave principal')
  assert.equal(created.lastUsedAt, null)
  assert.equal('ciphertext' in created, false)
  assert.equal('value' in created, false)
  assert.equal(JSON.stringify(created).includes(secretValue), false)

  // File written atomically without .tmp leftover and 0o600 permissions
  assert.equal(fs.existsSync(`${vaultPath}.tmp`), false)
  const stat = fs.statSync(vaultPath)
  assert.equal(stat.mode & 0o777, 0o600)

  // Login type with clear username
  const loginMeta = vault.create({
    type: 'login',
    name: 'Exemplo Suporte',
    username: 'suporte@example.com',
    value: 'senha-ultra-secreta',
    url: 'https://app.example.com'
  })
  assert.equal(loginMeta.type, 'login')
  assert.equal(loginMeta.username, 'suporte@example.com')
  assert.equal(JSON.stringify(loginMeta).includes('senha-ultra-secreta'), false)

  // Edit metadata keeps slug locked
  const updated = vault.updateMeta({
    id: created.id,
    name: 'Gemini Produção',
    description: 'Atualizada'
  })
  assert.equal(updated.slug, 'gemini-api')
  assert.equal(updated.name, 'Gemini Produção')

  // Replace value
  vault.replaceValue({ id: created.id, value: 'sk-replaced-secret-999999' })
  assert.equal(vault.resolveByRef('{{cofre:gemini-api}}'), 'sk-replaced-secret-999999')

  // lastUsedAt updated on resolve
  const afterResolve = vault.getMeta(created.id)
  assert.ok(afterResolve.lastUsedAt)

  // Delete
  assert.equal(vault.delete({ id: loginMeta.id }), true)
  assert.equal(vault.list().length, 1)
})

test('2. Validação estrita de payloads IPC, URL com credenciais e env vars perigosas', () => {
  assert.throws(() => mod.validateVaultCreatePayload(null))
  assert.throws(() =>
    mod.validateVaultCreatePayload(JSON.parse('{"type":"api-key","name":"A","value":"123","__proto__":{"polluted":true}}'))
  )
  assert.throws(() =>
    mod.validateVaultCreatePayload({ type: 'invalid', name: 'A', value: '123' })
  )
  assert.throws(() =>
    mod.validateVaultCreatePayload({ type: 'api-key', name: 'A', value: '   ' })
  )
  assert.throws(() =>
    mod.validateVaultCreatePayload({
      type: 'api-key',
      name: 'A',
      value: 'secret',
      url: 'https://user:pass@example.com'
    })
  )

  // Agent env var validation
  assert.equal(mod.validateAgentEnvVarName('GITHUB_TOKEN'), 'GITHUB_TOKEN')
  assert.throws(() => mod.validateAgentEnvVarName('invalid-var'))
  assert.throws(() => mod.validateAgentEnvVarName('PATH'))
  assert.throws(() => mod.validateAgentEnvVarName('HOME'))
  assert.throws(() => mod.validateAgentEnvVarName('LD_PRELOAD'))
  assert.throws(() => mod.validateAgentEnvVarName('DYLD_INSERT_LIBRARIES'))
  assert.throws(() => mod.validateAgentEnvVarName('NODE_OPTIONS'))
  assert.throws(() => mod.validateAgentEnvVarName('ELECTRON_RUN_AS_NODE'))
  assert.throws(() => mod.validateAgentEnvVarName('NPM_CONFIG_REGISTRY'))

  assert.throws(() =>
    mod.validateAgentVaultEnvList([
      { name: 'API_KEY', secret: '{{cofre:one}}' },
      { name: 'API_KEY', secret: '{{cofre:two}}' }
    ])
  )

  // ModelsSettings providerSecretRefs validation
  const patch = mod.validateModelsSettingsPatch({
    providerSecretRefs: { gemini: '{{cofre:gemini-key}}' }
  })
  assert.equal(patch.providerSecretRefs.gemini, '{{cofre:gemini-key}}')
  assert.throws(() =>
    mod.validateModelsSettingsPatch({
      providerSecretRefs: { gemini: 'not-a-vault-ref' }
    })
  )
})

test('3. Comportamento basic_text e safeStorage indisponível', () => {
  const { winessDir } = makeTempWinessDir()
  const vaultBasic = new mod.VaultService({
    vaultPath: path.join(winessDir, 'vault.json'),
    safeStorage: createFakeSafeStorage({ backend: 'basic_text', available: true }),
    getModelsSettings: () => ({ enabledAgents: [], agentPriority: [], selectedModels: {}, hiddenModels: {}, providerSecretRefs: {} }),
    listAgents: () => [],
    listPlugins: () => []
  })

  assert.equal(vaultBasic.getStatus().isBasicText, true)
  assert.throws(
    () => vaultBasic.create({ type: 'token', name: 'GH', value: 'ghp_123456789012345678901234' }),
    (err) => err instanceof mod.BasicTextConfirmationRequiredError && err.code === 'BASIC_TEXT_CONFIRMATION_REQUIRED'
  )

  const saved = vaultBasic.create({
    type: 'token',
    name: 'GH',
    value: 'ghp_123456789012345678901234',
    allowBasicText: true
  })
  assert.equal(saved.slug, 'gh')

  const vaultUnavailable = new mod.VaultService({
    vaultPath: path.join(winessDir, 'vault2.json'),
    safeStorage: createFakeSafeStorage({ backend: 'unknown', available: false }),
    getModelsSettings: () => ({ enabledAgents: [], agentPriority: [], selectedModels: {}, hiddenModels: {}, providerSecretRefs: {} }),
    listAgents: () => [],
    listPlugins: () => []
  })
  assert.throws(() =>
    vaultUnavailable.create({ type: 'token', name: 'X', value: 'abc', allowBasicText: true })
  )
})

test('4. Migração idempotente secrets.bin -> vault.json e compatibilidade com plugins', () => {
  const { winessDir } = makeTempWinessDir()
  const ss = createFakeSafeStorage()
  const legacyPath = path.join(winessDir, 'secrets.bin')
  const pluginsPath = path.join(winessDir, 'plugins.json')
  const vaultPath = path.join(winessDir, 'vault.json')

  const encryptedGh = ss.encryptString('ghp_legacy_secret_token_987654').toString('base64')
  fs.writeFileSync(
    legacyPath,
    JSON.stringify({
      version: 1,
      updatedAt: new Date().toISOString(),
      secrets: { 'plug-gh::GITHUB_TOKEN': encryptedGh }
    }),
    'utf-8'
  )

  const plugins = [
    {
      id: 'plug-gh',
      name: 'GitHub',
      secretRefs: { GITHUB_TOKEN: 'plug-gh::GITHUB_TOKEN' }
    }
  ]
  fs.writeFileSync(pluginsPath, JSON.stringify({ version: 1, plugins }), 'utf-8')

  const vault = new mod.VaultService({
    vaultPath,
    legacySecretsPath: legacyPath,
    pluginsPath,
    safeStorage: ss,
    getModelsSettings: () => ({ enabledAgents: [], agentPriority: [], selectedModels: {}, hiddenModels: {}, providerSecretRefs: {} }),
    listAgents: () => [],
    listPlugins: () => plugins
  })

  const first = vault.migrateLegacySecrets()
  assert.equal(first.migrated, 1)
  const second = vault.migrateLegacySecrets()
  assert.equal(second.migrated, 0)
  assert.equal(second.skipped, 1)

  const list = vault.list()
  assert.equal(list.length, 1)
  assert.equal(list[0].usedBy.length, 1)
  assert.equal(list[0].usedBy[0].kind, 'plugin')
  assert.equal(list[0].usedBy[0].label, 'GitHub')
  assert.equal(vault.getLegacySecret('plug-gh::GITHUB_TOKEN'), 'ghp_legacy_secret_token_987654')
  assert.ok(vault.list()[0].lastUsedAt)
})

test('5. Derivação dinâmica de usedBy e gate useVault (allow / ask / deny) na execução', () => {
  const { winessDir } = makeTempWinessDir()
  const ss = createFakeSafeStorage()
  const modelsSettings = {
    enabledAgents: ['gemini'],
    agentPriority: ['gemini'],
    selectedModels: {},
    hiddenModels: {},
    providerSecretRefs: { gemini: '{{cofre:gemini-key}}' }
  }
  const agents = [
    {
      id: 'ag-1',
      name: 'Revisor de PR',
      cliId: 'gemini',
      vaultEnv: [{ name: 'CUSTOM_TOKEN', secret: '{{cofre:gemini-key}}' }]
    }
  ]

  const vault = new mod.VaultService({
    vaultPath: path.join(winessDir, 'vault.json'),
    safeStorage: ss,
    getModelsSettings: () => modelsSettings,
    listAgents: () => agents,
    listPlugins: () => []
  })

  vault.create({ type: 'api-key', name: 'Gemini Key', slug: 'gemini-key', value: 'AIzaSyFakeKeyForTests1234567890' })
  const meta = vault.getMetaBySlug('gemini-key')
  assert.equal(meta.usedBy.length, 2)
  assert.deepEqual(
    meta.usedBy.map((u) => u.kind),
    ['model', 'agent']
  )

  const askRes = mod.resolveVaultEnvForRun({
    cliId: 'gemini',
    agentProfile: agents[0],
    vault,
    getModelsSettings: () => modelsSettings,
    getPolicy: () => 'ask'
  })
  assert.deepEqual(askRes.env, {})
  assert.match(askRes.warning, /Perguntar/)

  const denyRes = mod.resolveVaultEnvForRun({
    cliId: 'gemini',
    agentProfile: agents[0],
    vault,
    getModelsSettings: () => modelsSettings,
    getPolicy: () => 'deny'
  })
  assert.deepEqual(denyRes.env, {})
  assert.match(denyRes.warning, /Negar/)

  const allowRes = mod.resolveVaultEnvForRun({
    cliId: 'gemini',
    agentProfile: agents[0],
    vault,
    getModelsSettings: () => modelsSettings,
    getPolicy: () => 'allow'
  })
  assert.equal(allowRes.warning, null)
  assert.equal(allowRes.env.GEMINI_API_KEY, 'AIzaSyFakeKeyForTests1234567890')
  assert.equal(allowRes.env.CUSTOM_TOKEN, 'AIzaSyFakeKeyForTests1234567890')
})

test('6. Máscara de segredos e formatação vaultUtils', () => {
  const masked = mod.maskSecrets(
    'Error calling API with secret-abc and secret-abc-longer-token',
    ['secret-abc', 'secret-abc-longer-token']
  )
  assert.equal(masked, 'Error calling API with ***REDACTED*** and ***REDACTED***')

  const now = new Date('2026-12-14T15:00:00.000Z')
  assert.equal(mod.formatVaultLastUsed(null, now), 'Nunca')
  assert.equal(mod.formatVaultLastUsed('2026-12-14T14:59:40.000Z', now), 'agora')
  assert.equal(mod.formatVaultLastUsed('2026-12-14T13:00:00.000Z', now), 'há 2 h')
  assert.equal(mod.formatVaultLastUsed('2026-12-14T06:00:00.000Z', now), 'hoje')
  assert.equal(mod.formatVaultLastUsed('2026-12-13T12:00:00.000Z', now), 'ontem')
  assert.equal(mod.formatVaultLastUsed('2026-12-09T12:00:00.000Z', now), 'há 5 dias')

  assert.equal(mod.formatVaultBackendLabel('gnome_libsecret'), 'libsecret')
  assert.equal(mod.formatVaultUsedBySummary([]).text, 'Ninguém')
  assert.equal(
    mod.formatVaultUsedBySummary([{ kind: 'plugin', id: 'p1', label: 'GitHub' }]).pluginBadge,
    true
  )
})
