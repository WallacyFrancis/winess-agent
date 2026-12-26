import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

function runTsDriver(tmpRoot, tmpHome, driverSource) {
  const driverScriptPath = path.join(tmpRoot, 'driver.ts')
  fs.writeFileSync(driverScriptPath, driverSource, 'utf-8')

  const tsxBin = path.join(ROOT_DIR, 'node_modules/.bin/tsx')
  const hasTsx = fs.existsSync(tsxBin)

  if (hasTsx) {
    const res = spawnSync(tsxBin, [driverScriptPath], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        HOME: tmpHome
      },
      encoding: 'utf-8'
    })
    assert.equal(res.status, 0, `Driver (tsx) failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`)
    return res
  }

  const outDir = path.join(tmpRoot, 'compiled')
  const tscBin = path.join(ROOT_DIR, 'node_modules/.bin/tsc')
  const compileRes = spawnSync(
    tscBin,
    [
      driverScriptPath,
      '--outDir',
      outDir,
      '--module',
      'commonjs',
      '--target',
      'es2022',
      '--moduleResolution',
      'node',
      '--esModuleInterop',
      'true',
      '--jsx',
      'react-jsx',
      '--skipLibCheck',
      'true'
    ],
    { cwd: ROOT_DIR, encoding: 'utf-8' }
  )
  assert.equal(
    compileRes.status,
    0,
    `tsc compile failed:\nSTDOUT:\n${compileRes.stdout}\nSTDERR:\n${compileRes.stderr}`
  )

  function findDriverJs(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const found = findDriverJs(full)
        if (found) return found
      } else if (entry.name === 'driver.js') {
        return full
      }
    }
    return null
  }

  const compiledDriver = findDriverJs(outDir)
  assert.ok(compiledDriver, `Compiled driver.js not found under ${outDir}`)

  const runRes = spawnSync(process.execPath, [compiledDriver], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      HOME: tmpHome,
      NODE_PATH: [path.join(ROOT_DIR, 'node_modules'), process.env.NODE_PATH]
        .filter(Boolean)
        .join(path.delimiter)
    },
    encoding: 'utf-8'
  })
  assert.equal(
    runRes.status,
    0,
    `Driver execution failed:\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`
  )
  return runRes
}

function relFrom(tmpRoot, repoSubPath) {
  return path.relative(tmpRoot, path.join(ROOT_DIR, repoSubPath)).replace(/\\/g, '/')
}

test('normalizeGeneralSettings & resolveDefaultProjectsDir: defaults, ~/Documentos fallback, invalid fields and unknown keys', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-settings-norm-'))
  const homeWithDocs = path.join(tmpRoot, 'home-with-docs')
  const docsDir = path.join(homeWithDocs, 'Documentos')
  const homeWithoutDocs = path.join(tmpRoot, 'home-without-docs')
  const homeWithDocsFile = path.join(tmpRoot, 'home-with-docs-file')

  fs.mkdirSync(docsDir, { recursive: true })
  fs.mkdirSync(homeWithoutDocs, { recursive: true })
  fs.mkdirSync(homeWithDocsFile, { recursive: true })
  fs.writeFileSync(path.join(homeWithDocsFile, 'Documentos'), 'not-a-directory', 'utf-8')

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_GLOBAL_SHORTCUT,
  areGeneralSettingsEqual,
  isValidElectronAccelerator,
  normalizeGeneralSettingsWithFallback
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  normalizeGeneralSettings,
  resolveDefaultProjectsDir
} from '${relFrom(tmpRoot, 'src/main/storage')}'

const homeWithDocs = ${JSON.stringify(homeWithDocs)}
const docsDir = ${JSON.stringify(docsDir)}
const homeWithoutDocs = ${JSON.stringify(homeWithoutDocs)}
const homeWithDocsFile = ${JSON.stringify(homeWithDocsFile)}

// 1. resolveDefaultProjectsDir fallback behavior
assert.equal(resolveDefaultProjectsDir(homeWithDocs), docsDir)
assert.equal(resolveDefaultProjectsDir(homeWithoutDocs), homeWithoutDocs)
assert.equal(resolveDefaultProjectsDir(homeWithDocsFile), homeWithDocsFile)
// Default argument uses process HOME (homeWithDocs)
assert.equal(resolveDefaultProjectsDir(), docsDir)

// 2. Full defaults when raw is undefined, null, array, primitive, or empty object
const expectedDefaults = {
  language: 'pt-BR' as const,
  defaultProjectsDir: docsDir,
  openAtLogin: true,
  startMinimized: false,
  closeToTray: true,
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  onOpen: 'resume' as const,
  confirmQuitWithRunningAgents: true
}

for (const input of [undefined, null, [], 'invalid', 42, {}]) {
  assert.deepEqual(normalizeGeneralSettings(input), expectedDefaults)
}

// Fallback without ~/Documentos
assert.equal(
  normalizeGeneralSettings({}, resolveDefaultProjectsDir(homeWithoutDocs)).defaultProjectsDir,
  homeWithoutDocs
)
assert.equal(
  normalizeGeneralSettingsWithFallback(undefined, homeWithoutDocs).defaultProjectsDir,
  homeWithoutDocs
)

// 3. Invalid individual fields fall back to defaults while preserving valid fields
const partialInvalid = normalizeGeneralSettings({
  language: 'en-US',
  defaultProjectsDir: '   ',
  openAtLogin: 'yes',
  startMinimized: true, // valid
  closeToTray: null,
  globalShortcut: 'Space', // missing modifier -> invalid
  onOpen: 'new-chat', // valid
  confirmQuitWithRunningAgents: 0,
  unknownExtraKey: 'should-be-dropped'
})

assert.deepEqual(partialInvalid, {
  language: 'pt-BR',
  defaultProjectsDir: docsDir,
  openAtLogin: true,
  startMinimized: true,
  closeToTray: true,
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  onOpen: 'new-chat',
  confirmQuitWithRunningAgents: true
})
assert.equal('unknownExtraKey' in partialInvalid, false)

// Additional invalid cases for onOpen, globalShortcut, and defaultProjectsDir
const invalidShortcutsAndOnOpen = normalizeGeneralSettings({
  defaultProjectsDir: '/custom/projects',
  openAtLogin: false,
  startMinimized: 1,
  closeToTray: false,
  globalShortcut: '',
  onOpen: 'invalid-mode',
  confirmQuitWithRunningAgents: false
})
assert.deepEqual(invalidShortcutsAndOnOpen, {
  language: 'pt-BR',
  defaultProjectsDir: '/custom/projects',
  openAtLogin: false,
  startMinimized: false,
  closeToTray: false,
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  onOpen: 'resume',
  confirmQuitWithRunningAgents: false
})

// Duplicate modifier or trailing plus must be rejected as accelerator
assert.equal(isValidElectronAccelerator('CommandOrControl+Shift+Space'), true)
assert.equal(isValidElectronAccelerator('Alt+F4'), true)
assert.equal(isValidElectronAccelerator('Space'), false)
assert.equal(isValidElectronAccelerator(''), false)
assert.equal(isValidElectronAccelerator('Ctrl+'), false)
assert.equal(isValidElectronAccelerator('Ctrl+Ctrl+K'), false)
assert.equal(isValidElectronAccelerator('Ctrl+Shift'), false)
assert.equal(isValidElectronAccelerator(' CommandOrControl+K '), false)

// 4. areGeneralSettingsEqual strict check
assert.equal(areGeneralSettingsEqual(expectedDefaults, expectedDefaults), true)
assert.equal(areGeneralSettingsEqual({ ...expectedDefaults, extra: 1 }, expectedDefaults), false)
assert.equal(areGeneralSettingsEqual({ ...expectedDefaults, openAtLogin: false }, expectedDefaults), false)
assert.equal(areGeneralSettingsEqual(null, expectedDefaults), false)
`

  try {
    runTsDriver(tmpRoot, homeWithDocs, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('StorageManager.getConfig & initializeSetup: legacy migration, atomic write, idempotency and general preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-settings-migration-'))
  const tmpHome = path.join(tmpRoot, 'home')
  const docsDir = path.join(tmpHome, 'Documentos')
  fs.mkdirSync(docsDir, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  CONFIG_PATH,
  WINESS_DIR,
  storageManager
} from '${relFrom(tmpRoot, 'src/main/storage')}'
import { DEFAULT_GLOBAL_SHORTCUT } from '${relFrom(tmpRoot, 'src/shared/settings')}'

const tmpHome = ${JSON.stringify(tmpHome)}
const docsDir = ${JSON.stringify(docsDir)}

assert.equal(WINESS_DIR, path.join(tmpHome, '.winess'))

// 1. Before any config.json exists, getGeneralSettings returns defaults without creating config.json
assert.equal(fs.existsSync(CONFIG_PATH), false)
const preConfigGeneral = storageManager.getGeneralSettings()
assert.equal(preConfigGeneral.defaultProjectsDir, docsDir)
assert.equal(preConfigGeneral.globalShortcut, DEFAULT_GLOBAL_SHORTCUT)
assert.equal(fs.existsSync(CONFIG_PATH), false, 'getGeneralSettings must not create config.json')

// 2. Write a legacy config.json without "general"
fs.mkdirSync(WINESS_DIR, { recursive: true })
const legacyTimestamp = '2025-01-15T10:00:00.000Z'
const legacyConfig = {
  version: '1.0.0',
  createdAt: legacyTimestamp,
  updatedAt: legacyTimestamp,
  routingMode: 'AUTO',
  selectedAgentId: 'cursor',
  enabledAgents: ['cursor'],
  agentPriority: ['cursor', 'codex', 'claude', 'gemini'],
  workingDirectory: tmpHome,
  detectedAgents: {
    cursor: { resolvedPath: '/usr/bin/cursor', version: '1.0.0', available: true }
  }
}
fs.writeFileSync(CONFIG_PATH, JSON.stringify(legacyConfig, null, 2), 'utf-8')

// First getConfig migrates and persists "general" atomically
const migratedConfig = storageManager.getConfig()
assert.ok(migratedConfig, 'Migrated config must be non-null')
assert.deepEqual(migratedConfig.general, {
  language: 'pt-BR',
  defaultProjectsDir: docsDir,
  openAtLogin: true,
  startMinimized: false,
  closeToTray: true,
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  onOpen: 'resume',
  confirmQuitWithRunningAgents: true
})
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false, 'No residual .tmp file after atomic migration')

// Verify persisted file on disk matches migrated general settings
const diskAfterFirstRead = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
assert.deepEqual(diskAfterFirstRead.general, migratedConfig.general)
const updatedAtAfterMigration = diskAfterFirstRead.updatedAt
assert.notEqual(updatedAtAfterMigration, legacyTimestamp, 'Migration should bump updatedAt')

// Subsequent reads must be stable and NOT rewrite or alter updatedAt
const secondRead = storageManager.getConfig()
assert.ok(secondRead)
assert.equal(secondRead.updatedAt, updatedAtAfterMigration)
const diskAfterSecondRead = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
assert.equal(diskAfterSecondRead.updatedAt, updatedAtAfterMigration)

// 3. Legacy/corrupt general fields inside config.json are healed on getConfig
const corruptedGeneralConfig = {
  ...diskAfterSecondRead,
  general: {
    language: 'en-US',
    openAtLogin: 'bad-bool',
    onOpen: 'new-chat',
    unknownField: true
  }
}
fs.writeFileSync(CONFIG_PATH, JSON.stringify(corruptedGeneralConfig, null, 2), 'utf-8')
const healed = storageManager.getConfig()
assert.ok(healed?.general)
assert.equal(healed.general.language, 'pt-BR')
assert.equal(healed.general.openAtLogin, true)
assert.equal(healed.general.onOpen, 'new-chat')
assert.equal('unknownField' in healed.general, false)
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false)

// 4. initializeSetup preserves already saved general settings
const customGeneral = storageManager.updateGeneralSettings({
  openAtLogin: false,
  startMinimized: true,
  closeToTray: false,
  globalShortcut: 'Alt+Space',
  onOpen: 'new-chat',
  confirmQuitWithRunningAgents: false,
  defaultProjectsDir: tmpHome
})

const reconfigured = storageManager.initializeSetup(
  ['cursor'],
  [
    {
      id: 'cursor',
      name: 'Cursor',
      command: 'cursor',
      description: 'Cursor CLI',
      resolvedPath: '/usr/bin/cursor',
      version: '1.0.0',
      available: true,
      enabled: true,
      quotaStatus: 'ready'
    }
  ],
  tmpHome
)
assert.deepEqual(reconfigured.general, customGeneral, 'initializeSetup must preserve existing general settings')
const diskAfterSetup = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
assert.deepEqual(diskAfterSetup.general, customGeneral)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('validateGeneralSettingsPatch & StorageManager.updateGeneralSettings: atomic updates, forbidProjectsDir and strict rejections', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-settings-update-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { validateGeneralSettingsPatch } from '${relFrom(tmpRoot, 'src/shared/settings')}'
import { CONFIG_PATH, storageManager } from '${relFrom(tmpRoot, 'src/main/storage')}'

const tmpHome = ${JSON.stringify(tmpHome)}

// 1. updateGeneralSettings fails cleanly when config.json does not exist yet
assert.throws(
  () => storageManager.updateGeneralSettings({ openAtLogin: false }),
  /Configuração do Winess não encontrada/i
)

// Initialize config.json (no ~/Documentos in tmpHome -> fallback to tmpHome)
storageManager.initializeSetup([], [], tmpHome)
const initial = storageManager.getGeneralSettings()
assert.equal(initial.defaultProjectsDir, tmpHome)

// 2. Valid partial patch persists atomically and returns normalized GeneralSettings
const updated = storageManager.updateGeneralSettings(
  {
    openAtLogin: false,
    startMinimized: true,
    onOpen: 'new-chat',
    globalShortcut: 'Alt+Space'
  },
  { forbidProjectsDir: true }
)

assert.deepEqual(updated, {
  language: 'pt-BR',
  defaultProjectsDir: tmpHome,
  openAtLogin: false,
  startMinimized: true, // persisted independently even when openAtLogin is false
  closeToTray: true,
  globalShortcut: 'Alt+Space',
  onOpen: 'new-chat',
  confirmQuitWithRunningAgents: true
})
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false, 'No residual .tmp file after update')

const rawDiskSnapshot = fs.readFileSync(CONFIG_PATH, 'utf-8')
assert.deepEqual(JSON.parse(rawDiskSnapshot).general, updated)

// 3. forbidProjectsDir: true (IPC winess:settings-update path) rejects defaultProjectsDir
const customDir = path.join(tmpHome, 'projetos')
assert.throws(
  () => validateGeneralSettingsPatch({ defaultProjectsDir: customDir }, { forbidProjectsDir: true }),
  /defaultProjectsDir/i
)
assert.throws(
  () => storageManager.updateGeneralSettings({ defaultProjectsDir: customDir }, { forbidProjectsDir: true }),
  /defaultProjectsDir/i
)
assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), rawDiskSnapshot, 'Rejected patch must not touch config.json')

// 4. Reject unknown keys, prototype pollution keys, non-plain objects, wrong types and invalid values
const protoPatch = JSON.parse('{"__proto__":{"polluted":true}}')
const invalidPatches: unknown[] = [
  null,
  undefined,
  [],
  'string',
  123,
  { foo: 1 },
  { openAtLogin: true, unknownKey: 'x' },
  protoPatch,
  { constructor: {} },
  { prototype: {} },
  { language: 'en-US' },
  { language: 123 },
  { openAtLogin: 'true' },
  { openAtLogin: undefined },
  { startMinimized: 1 },
  { closeToTray: null },
  { globalShortcut: 'Space' },
  { globalShortcut: '' },
  { globalShortcut: 'Ctrl+Shift' },
  { globalShortcut: 123 },
  { onOpen: 'last' },
  { confirmQuitWithRunningAgents: 0 },
  { defaultProjectsDir: '' },
  { defaultProjectsDir: '   ' }
]

for (const badPatch of invalidPatches) {
  assert.throws(
    () => storageManager.updateGeneralSettings(badPatch, { forbidProjectsDir: false }),
    \`Expected patch to be rejected: \${String(badPatch)}\`
  )
}
assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), rawDiskSnapshot, 'Invalid patches must leave config.json untouched')

// 5. forbidProjectsDir: false / omitted (main native dialog path) accepts defaultProjectsDir
const withNewDir = storageManager.updateGeneralSettings(
  { defaultProjectsDir: \`  \${customDir}  \` },
  { forbidProjectsDir: false }
)
assert.equal(withNewDir.defaultProjectsDir, customDir)

const customDir2 = path.join(tmpHome, 'projetos-2')
const withNewDirDefaultOpt = storageManager.updateGeneralSettings({ defaultProjectsDir: customDir2 })
assert.equal(withNewDirDefaultOpt.defaultProjectsDir, customDir2)
assert.equal(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')).general.defaultProjectsDir, customDir2)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('acceleratorToKeys & keyEventToAccelerator: formatting, macOS/Linux platforms, and capture validation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-settings-keys-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import { isValidElectronAccelerator } from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  acceleratorToKeys,
  keyEventToAccelerator
} from '${relFrom(tmpRoot, 'src/renderer/src/components/settings/settingsUtils')}'

// 1. acceleratorToKeys
assert.deepEqual(acceleratorToKeys('CommandOrControl+Shift+Space', 'linux'), ['Ctrl', 'Shift', 'Space'])
assert.deepEqual(acceleratorToKeys('CommandOrControl+Shift+Space', 'darwin'), ['⌘', 'Shift', 'Space'])
assert.deepEqual(acceleratorToKeys('Alt+F4', 'linux'), ['Alt', 'F4'])
assert.deepEqual(acceleratorToKeys('Alt+F4', 'darwin'), ['⌥', 'F4'])
assert.deepEqual(acceleratorToKeys('Ctrl+K', 'linux'), ['Ctrl', 'K'])
assert.deepEqual(acceleratorToKeys('CommandOrControl+Plus', 'linux'), ['Ctrl', '+'])
assert.deepEqual(acceleratorToKeys('CommandOrControl+Plus', 'darwin'), ['⌘', '+'])
assert.deepEqual(acceleratorToKeys('Ctrl+Return', 'linux'), ['Ctrl', 'Enter'])
assert.deepEqual(acceleratorToKeys('Ctrl+Up', 'linux'), ['Ctrl', '↑'])
assert.deepEqual(acceleratorToKeys('Ctrl+Down', 'linux'), ['Ctrl', '↓'])
assert.deepEqual(acceleratorToKeys('Ctrl+Left', 'linux'), ['Ctrl', '←'])
assert.deepEqual(acceleratorToKeys('Ctrl+Right', 'linux'), ['Ctrl', '→'])
assert.deepEqual(acceleratorToKeys('Super+a', 'linux'), ['Super', 'A'])
assert.deepEqual(acceleratorToKeys('', 'linux'), [])

// 2. keyEventToAccelerator — Escape cancels (returns null)
assert.equal(keyEventToAccelerator({ key: 'Escape' }, 'linux'), null)
assert.equal(keyEventToAccelerator({ key: 'Escape', ctrlKey: true }, 'linux'), null)
assert.equal(keyEventToAccelerator({ key: 'Esc', altKey: true }, 'linux'), null)

// 3. keyEventToAccelerator — key without modifier is rejected (returns null)
assert.equal(keyEventToAccelerator({ key: 'k', code: 'KeyK' }, 'linux'), null)
assert.equal(keyEventToAccelerator({ key: ' ', code: 'Space' }, 'linux'), null)
assert.equal(keyEventToAccelerator({ key: 'F4', code: 'F4' }, 'linux'), null)

// 4. keyEventToAccelerator — modifier-only keys are ignored/rejected (returns null)
for (const modKey of ['Control', 'Shift', 'Alt', 'Meta', 'Super', 'OS', 'CapsLock', 'AltGraph']) {
  assert.equal(
    keyEventToAccelerator({ key: modKey, ctrlKey: true, shiftKey: true }, 'linux'),
    null,
    \`Modifier-only key \${modKey} must return null\`
  )
}

// Non-identified / dead keys
for (const ignored of ['Dead', 'Unidentified', 'Process', '']) {
  assert.equal(keyEventToAccelerator({ key: ignored, ctrlKey: true }, 'linux'), null)
}

// 5. keyEventToAccelerator — valid combinations (1+ modifier + 1 main key)
const validCases: Array<{
  event: Parameters<typeof keyEventToAccelerator>[0]
  platform: string
  expected: string
}> = [
  {
    event: { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true },
    platform: 'linux',
    expected: 'CommandOrControl+Shift+Space'
  },
  {
    event: { key: ' ', code: 'Space', metaKey: true, shiftKey: true },
    platform: 'darwin',
    expected: 'CommandOrControl+Shift+Space'
  },
  {
    event: { key: 'k', code: 'KeyK', ctrlKey: true },
    platform: 'linux',
    expected: 'CommandOrControl+K'
  },
  {
    event: { key: 'k', code: 'KeyK', ctrlKey: true },
    platform: 'darwin',
    expected: 'Control+K'
  },
  {
    event: { key: 'k', code: 'KeyK', metaKey: true },
    platform: 'linux',
    expected: 'Super+K'
  },
  {
    event: { key: 'F4', code: 'F4', altKey: true },
    platform: 'linux',
    expected: 'Alt+F4'
  },
  {
    // Shift+1 produces key='!' on US layout, code='Digit1' must keep '1'
    event: { key: '!', code: 'Digit1', shiftKey: true },
    platform: 'linux',
    expected: 'Shift+1'
  },
  {
    event: { key: '+', code: 'NumpadAdd', ctrlKey: true },
    platform: 'linux',
    expected: 'CommandOrControl+Plus'
  },
  {
    event: { key: 'Enter', ctrlKey: true },
    platform: 'linux',
    expected: 'CommandOrControl+Return'
  },
  {
    event: { key: 'ArrowUp', altKey: true },
    platform: 'linux',
    expected: 'Alt+Up'
  },
  {
    // Fallback without code
    event: { key: 'k', ctrlKey: true },
    platform: 'linux',
    expected: 'CommandOrControl+K'
  },
  {
    event: { key: ' ', altKey: true },
    platform: 'linux',
    expected: 'Alt+Space'
  }
]

for (const tc of validCases) {
  const actual = keyEventToAccelerator(tc.event, tc.platform)
  assert.equal(actual, tc.expected)
  assert.equal(isValidElectronAccelerator(actual), true, \`Result \${actual} must be a valid Electron accelerator\`)
}
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('filterSettingsNav & formatHomePath: accent/case-insensitive search, empty group pruning, and ~ abbreviation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-settings-utils-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  SETTINGS_NAV_GROUPS,
  filterSettingsNav,
  formatHomePath
} from '${relFrom(tmpRoot, 'src/renderer/src/components/settings/settingsUtils')}'

// 1. filterSettingsNav — empty/whitespace query returns all 3 groups and 10 items
const allGroups = filterSettingsNav('   ')
assert.equal(allGroups.length, 3)
assert.equal(allGroups.reduce((acc, g) => acc + g.items.length, 0), 10)

// Case-insensitive & accent-insensitive filtering + empty group removal
const byAccent = filterSettingsNav('aparencia')
assert.equal(byAccent.length, 1)
assert.equal(byAccent[0].id, 'app')
assert.deepEqual(byAccent[0].items.map((i) => i.id), ['appearance'])

const byUpperNoAccent = filterSettingsNav('NOTIFICACOES')
assert.equal(byUpperNoAccent.length, 1)
assert.equal(byUpperNoAccent[0].id, 'system')
assert.deepEqual(byUpperNoAccent[0].items.map((i) => i.id), ['notifications'])

const byPermissoes = filterSettingsNav('PERMISSOES')
assert.equal(byPermissoes.length, 1)
assert.equal(byPermissoes[0].id, 'agents')
assert.deepEqual(byPermissoes[0].items.map((i) => i.id), ['permissions'])

const byNoMatch = filterSettingsNav('nao-existe-nenhum-item')
assert.deepEqual(byNoMatch, [])

// Ensure original SETTINGS_NAV_GROUPS was not mutated
assert.equal(SETTINGS_NAV_GROUPS.length, 3)
assert.equal(SETTINGS_NAV_GROUPS[0].items.length, 2)

// 2. formatHomePath — exact home, subfolders, trailing slash, and false partial prefixes
assert.equal(formatHomePath('/home/user', '/home/user'), '~')
assert.equal(formatHomePath('/home/user', '/home/user/'), '~')
assert.equal(formatHomePath('/home/user/Documentos', '/home/user'), '~/Documentos')
assert.equal(formatHomePath('/home/user/Documentos/winess', '/home/user'), '~/Documentos/winess')

// False partial prefix MUST NOT be abbreviated
assert.equal(formatHomePath('/home/user2', '/home/user'), '/home/user2')
assert.equal(formatHomePath('/home/user2/Documentos', '/home/user'), '/home/user2/Documentos')
assert.equal(formatHomePath('/var/www/app', '/home/user'), '/var/www/app')

// Windows-style paths
assert.equal(formatHomePath('C:\\\\Users\\\\ana\\\\Projetos', 'C:\\\\Users\\\\ana'), '~\\\\Projetos')
assert.equal(formatHomePath('C:\\\\Users\\\\ana2\\\\Projetos', 'C:\\\\Users\\\\ana'), 'C:\\\\Users\\\\ana2\\\\Projetos')

// Empty inputs
assert.equal(formatHomePath('', '/home/user'), '')
assert.equal(formatHomePath('/home/user/docs', ''), '/home/user/docs')
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('buildAutostartDesktopEntry & quoteDesktopExecArg: XDG format, --hidden flag, spaces/% escaping and extraArgs', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-autostart-entry-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  buildAutostartDesktopEntry,
  quoteDesktopExecArg
} from '${relFrom(tmpRoot, 'src/main/system/autostart')}'

const tmpRoot = ${JSON.stringify(tmpRoot)}

// 1. quoteDesktopExecArg escaping rules (Freedesktop Desktop Entry Spec)
assert.equal(quoteDesktopExecArg('/usr/bin/winess-agent'), '/usr/bin/winess-agent')
assert.equal(quoteDesktopExecArg('--hidden'), '--hidden')
assert.equal(quoteDesktopExecArg('/opt/app100%/bin'), '/opt/app100%%/bin')
assert.equal(
  quoteDesktopExecArg('/opt/Winess Agent/App 100%/winess-agent'),
  '"/opt/Winess Agent/App 100%%/winess-agent"'
)
assert.equal(
  quoteDesktopExecArg('/opt/a"b$c\\\\d\`e/bin'),
  '"/opt/a\\\\"b\\\\$c\\\\\\\\d\\\\\`e/bin"'
)

// 2. Without --hidden
const entryVisible = buildAutostartDesktopEntry({
  execPath: '/usr/bin/winess-agent',
  startMinimized: false
})
assert.ok(entryVisible.endsWith('\\n'), 'Desktop entry must end with a newline')
const visibleLines = entryVisible.trimEnd().split('\\n')
assert.equal(visibleLines[0], '[Desktop Entry]')
assert.ok(visibleLines.includes('Type=Application'))
assert.ok(visibleLines.includes('Version=1.0'))
assert.ok(visibleLines.includes('Name=Winess Agent'))
assert.ok(visibleLines.includes('Comment=Winess Agent - Desktop Multi-Agent Development Harness'))
assert.ok(visibleLines.includes('Exec=/usr/bin/winess-agent'))
assert.ok(!entryVisible.includes('--hidden'), 'startMinimized: false must not include --hidden')
assert.ok(visibleLines.includes('Icon=winess-agent'))
assert.ok(visibleLines.includes('StartupWMClass=winess-agent'))
assert.ok(visibleLines.includes('Terminal=false'))
assert.ok(visibleLines.includes('Categories=Development;'))
assert.ok(visibleLines.includes('X-GNOME-Autostart-enabled=true'))

// 3. With --hidden
const entryHidden = buildAutostartDesktopEntry({
  execPath: '/usr/bin/winess-agent',
  startMinimized: true
})
assert.ok(entryHidden.includes('Exec=/usr/bin/winess-agent --hidden\\n'))

// 4. Path with spaces and %
const entrySpaces = buildAutostartDesktopEntry({
  execPath: '/opt/Winess Agent/App 100%/winess-agent',
  startMinimized: true
})
assert.ok(entrySpaces.includes('Exec="/opt/Winess Agent/App 100%%/winess-agent" --hidden\\n'))

// 5. Dev mode extraArgs (placed before --hidden)
const entryDev = buildAutostartDesktopEntry({
  execPath: '/usr/bin/electron',
  extraArgs: ['/repo/winess-agent'],
  startMinimized: true
})
assert.ok(entryDev.includes('Exec=/usr/bin/electron /repo/winess-agent --hidden\\n'))

const entryDevWithSpaces = buildAutostartDesktopEntry({
  execPath: '/usr/bin/electron',
  extraArgs: ['/home/user/My Repos/winess-agent'],
  startMinimized: false
})
assert.ok(
  entryDevWithSpaces.includes('Exec=/usr/bin/electron "/home/user/My Repos/winess-agent"\\n')
)
assert.ok(!entryDevWithSpaces.includes('--hidden'))

// 6. Optional validation with desktop-file-validate when installed on host
const hasValidator = spawnSync('which', ['desktop-file-validate'], { encoding: 'utf-8' }).status === 0
if (hasValidator) {
  for (const [name, content] of [
    ['visible.desktop', entryVisible],
    ['hidden.desktop', entryHidden],
    ['spaces.desktop', entrySpaces],
    ['dev.desktop', entryDev]
  ] as const) {
    const filePath = path.join(tmpRoot, name)
    fs.writeFileSync(filePath, content, 'utf-8')
    const valRes = spawnSync('desktop-file-validate', [filePath], { encoding: 'utf-8' })
    assert.equal(
      valRes.status,
      0,
      \`desktop-file-validate failed for \${name}: \${valRes.stdout} \${valRes.stderr}\`
    )
  }
}
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('getAutostartDesktopPath & applyAutostart: Linux XDG lifecycle, idempotency, cleanup and win32/darwin delegation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-autostart-apply-'))
  const tmpHome = path.join(tmpRoot, 'home')
  const customXdg = path.join(tmpRoot, 'custom-xdg')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  applyAutostart,
  getAutostartDesktopPath
} from '${relFrom(tmpRoot, 'src/main/system/autostart')}'

const tmpHome = ${JSON.stringify(tmpHome)}
const customXdg = ${JSON.stringify(customXdg)}

// 1. getAutostartDesktopPath resolution
assert.equal(
  getAutostartDesktopPath(tmpHome, ''),
  path.join(tmpHome, '.config', 'autostart', 'winess-agent.desktop')
)
assert.equal(
  getAutostartDesktopPath(tmpHome, '   '),
  path.join(tmpHome, '.config', 'autostart', 'winess-agent.desktop')
)
assert.equal(
  getAutostartDesktopPath(tmpHome, \`  \${customXdg}  \`),
  path.join(customXdg, 'autostart', 'winess-agent.desktop')
)

// 2. Linux: create autostart directory and .desktop file (openAtLogin: true, startMinimized: false)
let loginItemCalls = 0
const desktopPath = getAutostartDesktopPath(tmpHome, '')
assert.equal(fs.existsSync(path.dirname(desktopPath)), false)

applyAutostart(
  { openAtLogin: true, startMinimized: false },
  {
    platform: 'linux',
    homeDir: tmpHome,
    xdgConfigHome: '',
    execPath: '/usr/bin/winess-agent',
    isPackaged: true,
    setLoginItemSettings: () => {
      loginItemCalls += 1
    }
  }
)

assert.equal(loginItemCalls, 0, 'setLoginItemSettings must NEVER be called on Linux')
assert.equal(fs.existsSync(desktopPath), true)
assert.equal(fs.existsSync(\`\${desktopPath}.tmp\`), false, 'No residual .tmp file after write')
const initialContent = fs.readFileSync(desktopPath, 'utf-8')
assert.ok(initialContent.includes('Exec=/usr/bin/winess-agent\\n'))
assert.ok(!initialContent.includes('--hidden'))

// 3. Linux: idempotency — repeating with same values must NOT rewrite file (mtime/ino preserved)
const pastTime = new Date(Date.now() - 10_000)
fs.utimesSync(desktopPath, pastTime, pastTime)
const statBefore = fs.statSync(desktopPath)

applyAutostart(
  { openAtLogin: true, startMinimized: false },
  {
    platform: 'linux',
    homeDir: tmpHome,
    xdgConfigHome: '',
    execPath: '/usr/bin/winess-agent',
    isPackaged: true
  }
)

const statAfter = fs.statSync(desktopPath)
assert.equal(statAfter.ino, statBefore.ino, 'Idempotent applyAutostart must not replace file inode')
assert.equal(statAfter.mtimeMs, statBefore.mtimeMs, 'Idempotent applyAutostart must not alter mtimeMs')

// 4. Linux: toggling startMinimized updates Exec line with --hidden
applyAutostart(
  { openAtLogin: true, startMinimized: true },
  {
    platform: 'linux',
    homeDir: tmpHome,
    xdgConfigHome: '',
    execPath: '/usr/bin/winess-agent',
    isPackaged: true
  }
)

const hiddenContent = fs.readFileSync(desktopPath, 'utf-8')
assert.ok(hiddenContent.includes('Exec=/usr/bin/winess-agent --hidden\\n'))
assert.equal(fs.existsSync(\`\${desktopPath}.tmp\`), false)

// Validate generated file with desktop-file-validate when available
const hasValidator = spawnSync('which', ['desktop-file-validate'], { encoding: 'utf-8' }).status === 0
if (hasValidator) {
  const valRes = spawnSync('desktop-file-validate', [desktopPath], { encoding: 'utf-8' })
  assert.equal(valRes.status, 0, \`desktop-file-validate failed: \${valRes.stdout} \${valRes.stderr}\`)
}

// 5. Linux: XDG_CONFIG_HOME isolation + dev mode (isPackaged: false, appPath)
const xdgDesktopPath = getAutostartDesktopPath(tmpHome, customXdg)
applyAutostart(
  { openAtLogin: true, startMinimized: true },
  {
    platform: 'linux',
    homeDir: tmpHome,
    xdgConfigHome: customXdg,
    execPath: '/usr/bin/electron',
    isPackaged: false,
    appPath: '/workspace/winess-agent'
  }
)
assert.equal(fs.existsSync(xdgDesktopPath), true)
assert.ok(
  fs.readFileSync(xdgDesktopPath, 'utf-8').includes('Exec=/usr/bin/electron /workspace/winess-agent --hidden\\n')
)

// 6. Linux: removal when openAtLogin: false + idempotent second removal
applyAutostart(
  { openAtLogin: false, startMinimized: true },
  {
    platform: 'linux',
    homeDir: tmpHome,
    xdgConfigHome: ''
  }
)
assert.equal(fs.existsSync(desktopPath), false)

assert.doesNotThrow(() => {
  applyAutostart(
    { openAtLogin: false, startMinimized: false },
    {
      platform: 'linux',
      homeDir: tmpHome,
      xdgConfigHome: ''
    }
  )
})

// 7. win32 simulation: delegates to setLoginItemSettings and does not create .desktop
const winCalls: unknown[] = []
const winXdg = path.join(customXdg, 'win-isolated')
applyAutostart(
  { openAtLogin: true, startMinimized: true },
  {
    platform: 'win32',
    homeDir: tmpHome,
    xdgConfigHome: winXdg,
    execPath: 'C:\\\\Program Files\\\\Winess\\\\Winess.exe',
    setLoginItemSettings: (s) => winCalls.push(s)
  }
)
applyAutostart(
  { openAtLogin: false, startMinimized: false },
  {
    platform: 'win32',
    homeDir: tmpHome,
    xdgConfigHome: winXdg,
    execPath: 'C:\\\\Program Files\\\\Winess\\\\Winess.exe',
    setLoginItemSettings: (s) => winCalls.push(s)
  }
)
assert.deepEqual(winCalls, [
  {
    openAtLogin: true,
    path: 'C:\\\\Program Files\\\\Winess\\\\Winess.exe',
    args: ['--hidden']
  },
  {
    openAtLogin: false,
    path: 'C:\\\\Program Files\\\\Winess\\\\Winess.exe',
    args: []
  }
])
assert.equal(fs.existsSync(winXdg), false, 'win32 must not create XDG autostart directory')

// 8. darwin simulation: delegates to setLoginItemSettings with openAsHidden and does not create .desktop
const macCalls: unknown[] = []
const macXdg = path.join(customXdg, 'mac-isolated')
applyAutostart(
  { openAtLogin: true, startMinimized: true },
  {
    platform: 'darwin',
    homeDir: tmpHome,
    xdgConfigHome: macXdg,
    setLoginItemSettings: (s) => macCalls.push(s)
  }
)
applyAutostart(
  { openAtLogin: false, startMinimized: false },
  {
    platform: 'darwin',
    homeDir: tmpHome,
    xdgConfigHome: macXdg,
    setLoginItemSettings: (s) => macCalls.push(s)
  }
)
assert.deepEqual(macCalls, [
  { openAtLogin: true, openAsHidden: true },
  { openAtLogin: false, openAsHidden: false }
])
assert.equal(fs.existsSync(macXdg), false, 'darwin must not create XDG autostart directory')
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('countUniqueActiveExecutions & QuitGuard: deduplication, distinct sums, empty lists and non-prompting guard states', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-quit-guard-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  QuitGuard,
  countUniqueActiveExecutions
} from '${relFrom(tmpRoot, 'src/main/system/quitGuard')}'

// 1. countUniqueActiveExecutions
assert.equal(countUniqueActiveExecutions([], []), 0)
assert.equal(countUniqueActiveExecutions(['run-1'], []), 1)
assert.equal(countUniqueActiveExecutions([], ['chat-1']), 1)
// Shared requestId/runId across AgentExecutionService and AgentRunner (AgentChatTab)
assert.equal(countUniqueActiveExecutions(['req-42'], ['req-42']), 1)
// Distinct active executions sum normally
assert.equal(countUniqueActiveExecutions(['run-1', 'run-2'], ['chat-1', 'chat-2']), 4)
// Mixed shared and distinct IDs
assert.equal(
  countUniqueActiveExecutions(['run-1', 'shared-1', 'shared-2'], ['shared-1', 'chat-3', 'shared-2']),
  4
)
// Duplicate IDs within same array
assert.equal(countUniqueActiveExecutions(['run-1', 'run-1'], ['chat-1', 'chat-1']), 2)

// 2. QuitGuard state transitions (deterministic paths without Electron dialog)
let confirmEnabled = true
let runningCount = 2
let shutdownCalled = 0
let quitRequested = 0

const guard = new QuitGuard({
  getMainWindow: () => null,
  getConfirmQuitEnabled: () => confirmEnabled,
  getRunningCount: () => runningCount,
  shutdownAgents: () => {
    shutdownCalled += 1
  },
  requestQuit: () => {
    quitRequested += 1
  }
})

assert.equal(guard.isQuitting(), false)
assert.equal(guard.shouldPromptBeforeClose(), true)

// When confirmQuitWithRunningAgents is OFF -> should not prompt and before-quit proceeds
confirmEnabled = false
assert.equal(guard.shouldPromptBeforeClose(), false)
let prevented = false
guard.handleBeforeQuit({ preventDefault: () => { prevented = true } } as unknown as Electron.Event)
assert.equal(prevented, false)
assert.equal(guard.isQuitting(), true)

// Reset and test with 0 running agents
guard.resetQuitting()
assert.equal(guard.isQuitting(), false)
confirmEnabled = true
runningCount = 0
assert.equal(guard.shouldPromptBeforeClose(), false)
prevented = false
guard.handleBeforeQuit({ preventDefault: () => { prevented = true } } as unknown as Electron.Event)
assert.equal(prevented, false)
assert.equal(guard.isQuitting(), true)

// markQuitting disables shouldPromptBeforeClose even when agents are running
guard.resetQuitting()
runningCount = 3
assert.equal(guard.shouldPromptBeforeClose(), true)
guard.markQuitting()
assert.equal(guard.isQuitting(), true)
assert.equal(guard.shouldPromptBeforeClose(), false)
assert.equal(shutdownCalled, 0)
assert.equal(quitRequested, 0)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('IPC error message cleaning contract: strips Electron remote method prefix for shortcut registration errors', () => {
  const appSource = fs.readFileSync(path.join(ROOT_DIR, 'src/renderer/src/App.tsx'), 'utf-8')
  const regexMatch = appSource.match(/\.replace\((\/\^.+?\/),\s*''\)/)
  assert.ok(regexMatch, 'Expected cleanErrorMessage regex in src/renderer/src/App.tsx')

  const cleanRegex = new RegExp(regexMatch[1].slice(1, -1))
  const clean = (err, fallback) => {
    if (!err) return fallback
    const raw = err instanceof Error ? err.message : String(err)
    return raw.replace(cleanRegex, '').trim() || fallback
  }

  const samples = [
    new Error("Error invoking remote method 'winess:settings-update': Error: Não foi possível registrar o atalho"),
    new Error("Error: Error invoking remote method 'winess:settings-update': Error: Não foi possível registrar o atalho"),
    new Error("Error invoking remote method 'winess:settings-update': ShortcutRegistrationError: Não foi possível registrar o atalho"),
    "Error invoking remote method 'winess:settings-update': Não foi possível registrar o atalho",
    new Error('Não foi possível registrar o atalho')
  ]

  for (const sample of samples) {
    const cleaned = clean(sample, 'Não foi possível salvar a configuração')
    assert.ok(
      cleaned.includes('Não foi possível registrar o atalho'),
      `Expected cleaned message to include shortcut error, got: ${cleaned}`
    )
    assert.ok(
      !cleaned.includes('Error invoking remote method'),
      `Expected IPC prefix to be stripped, got: ${cleaned}`
    )
  }

  // Generic error falls back to generic toast message
  const generic = clean(
    new Error("Error invoking remote method 'winess:settings-update': Error: EACCES permission denied"),
    'Não foi possível salvar a configuração'
  )
  assert.equal(generic, 'EACCES permission denied')
  assert.equal(generic.includes('Não foi possível registrar o atalho'), false)
})

test('normalizeAppearanceSettings & areAppearanceSettingsEqual: defaults, valid preservation, invalid fallbacks and unknown keys', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-appearance-norm-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  APPEARANCE_SETTINGS_KEYS,
  DEFAULT_APPEARANCE_SETTINGS,
  areAppearanceSettingsEqual,
  isAppearanceAccent,
  normalizeAppearanceSettings
} from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Default values match PRD specification
assert.deepEqual(DEFAULT_APPEARANCE_SETTINGS, {
  theme: 'dark',
  accent: 'indigo',
  fontSize: 'default',
  codeFont: 'jetbrains-mono',
  codeFontSize: 13,
  density: 'comfortable',
  reduceMotion: false,
  startSidebarCollapsed: false
})
assert.equal(APPEARANCE_SETTINGS_KEYS.length, 8)

// 2. Missing/undefined/null/non-object/empty inputs return fresh copies of defaults
for (const input of [undefined, null, [], 'invalid', 42, true, {}]) {
  const normalized = normalizeAppearanceSettings(input)
  assert.deepEqual(normalized, DEFAULT_APPEARANCE_SETTINGS)
  assert.notEqual(normalized, DEFAULT_APPEARANCE_SETTINGS)
}

// 3. Preserves all valid non-default values
const customValid = {
  theme: 'light' as const,
  accent: 'pink' as const,
  fontSize: 'large' as const,
  codeFont: 'system-mono' as const,
  codeFontSize: 14 as const,
  density: 'compact' as const,
  reduceMotion: true,
  startSidebarCollapsed: true
}
assert.deepEqual(normalizeAppearanceSettings(customValid), customValid)

// Also test system theme, small fontSize, codeFontSize 12
const customValid2 = {
  theme: 'system' as const,
  accent: 'amber' as const,
  fontSize: 'small' as const,
  codeFont: 'jetbrains-mono' as const,
  codeFontSize: 12 as const,
  density: 'comfortable' as const,
  reduceMotion: false,
  startSidebarCollapsed: true
}
assert.deepEqual(normalizeAppearanceSettings(customValid2), customValid2)

// 4. Individual invalid fields fall back to defaults while preserving valid fields and stripping unknown/dangerous keys
const mixedInput = Object.assign(
  JSON.parse('{"__proto__":{"polluted":true}}'),
  {
    theme: 'sepia',
    accent: 'violet', // valid
    fontSize: 'xl',
    codeFont: 'fira-code',
    codeFontSize: '13', // string instead of number -> invalid
    density: 'compact', // valid
    reduceMotion: 1,
    startSidebarCollapsed: 'yes',
    unknownKey: 'drop-me',
    extraFlag: true
  }
)
const normalizedMixed = normalizeAppearanceSettings(mixedInput)
assert.deepEqual(normalizedMixed, {
  theme: 'dark',
  accent: 'violet',
  fontSize: 'default',
  codeFont: 'jetbrains-mono',
  codeFontSize: 13,
  density: 'compact',
  reduceMotion: false,
  startSidebarCollapsed: false
})
assert.equal('unknownKey' in normalizedMixed, false)
assert.equal('extraFlag' in normalizedMixed, false)
assert.equal(Object.keys(normalizedMixed).length, 8)

// Out-of-range numeric codeFontSize falls back to 13
assert.equal(normalizeAppearanceSettings({ codeFontSize: 16 }).codeFontSize, 13)
assert.equal(normalizeAppearanceSettings({ codeFontSize: 11 }).codeFontSize, 13)
assert.equal(normalizeAppearanceSettings({ accent: 'red' }).accent, 'indigo')
assert.equal(normalizeAppearanceSettings({ density: 'dense' }).density, 'comfortable')

// isAppearanceAccent guard
for (const a of ['indigo', 'violet', 'blue', 'green', 'amber', 'pink']) {
  assert.equal(isAppearanceAccent(a), true)
}
for (const bad of ['red', '', null, undefined, 123, 'INDIGO']) {
  assert.equal(isAppearanceAccent(bad), false)
}

// 5. areAppearanceSettingsEqual strict check
assert.equal(areAppearanceSettingsEqual(DEFAULT_APPEARANCE_SETTINGS, DEFAULT_APPEARANCE_SETTINGS), true)
assert.equal(areAppearanceSettingsEqual({ ...DEFAULT_APPEARANCE_SETTINGS }, DEFAULT_APPEARANCE_SETTINGS), true)
assert.equal(areAppearanceSettingsEqual({ ...DEFAULT_APPEARANCE_SETTINGS, extra: 1 }, DEFAULT_APPEARANCE_SETTINGS), false)
assert.equal(areAppearanceSettingsEqual({ ...DEFAULT_APPEARANCE_SETTINGS, theme: 'light' }, DEFAULT_APPEARANCE_SETTINGS), false)
assert.equal(areAppearanceSettingsEqual({ theme: 'dark' }, DEFAULT_APPEARANCE_SETTINGS), false)
assert.equal(areAppearanceSettingsEqual(null, DEFAULT_APPEARANCE_SETTINGS), false)
assert.equal(areAppearanceSettingsEqual([], DEFAULT_APPEARANCE_SETTINGS), false)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('validateAppearanceSettingsPatch: valid partial patches, strict rejections of unknown keys, invalid values and non-objects', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-appearance-patch-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import { validateAppearanceSettingsPatch } from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Valid partial patches (including empty patch and full patch)
assert.deepEqual(validateAppearanceSettingsPatch({}), {})
assert.deepEqual(validateAppearanceSettingsPatch({ theme: 'light' }), { theme: 'light' })
assert.deepEqual(validateAppearanceSettingsPatch({ theme: 'system', accent: 'green' }), {
  theme: 'system',
  accent: 'green'
})
assert.deepEqual(
  validateAppearanceSettingsPatch({
    theme: 'dark',
    accent: 'blue',
    fontSize: 'small',
    codeFont: 'system-mono',
    codeFontSize: 12,
    density: 'compact',
    reduceMotion: true,
    startSidebarCollapsed: true
  }),
  {
    theme: 'dark',
    accent: 'blue',
    fontSize: 'small',
    codeFont: 'system-mono',
    codeFontSize: 12,
    density: 'compact',
    reduceMotion: true,
    startSidebarCollapsed: true
  }
)

// Validate all accepted enum values
for (const theme of ['dark', 'light', 'system'] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ theme }), { theme })
}
for (const accent of ['indigo', 'violet', 'blue', 'green', 'amber', 'pink'] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ accent }), { accent })
}
for (const fontSize of ['small', 'default', 'large'] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ fontSize }), { fontSize })
}
for (const codeFont of ['jetbrains-mono', 'system-mono'] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ codeFont }), { codeFont })
}
for (const codeFontSize of [12, 13, 14] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ codeFontSize }), { codeFontSize })
}
for (const density of ['comfortable', 'compact'] as const) {
  assert.deepEqual(validateAppearanceSettingsPatch({ density }), { density })
}

// 2. Reject non-plain objects
for (const nonObj of [null, undefined, [], 'dark', 123, true, new Date()]) {
  assert.throws(
    () => validateAppearanceSettingsPatch(nonObj),
    /plain object/i,
    \`Expected non-object to be rejected: \${String(nonObj)}\`
  )
}

// 3. Reject unknown keys & prototype pollution keys
const protoPatch = JSON.parse('{"__proto__":{"polluted":true}}')
for (const unknownPatch of [
  { foo: 'bar' },
  { theme: 'dark', unknownKey: true },
  protoPatch,
  { constructor: {} },
  { prototype: {} }
]) {
  assert.throws(
    () => validateAppearanceSettingsPatch(unknownPatch),
    /Unknown appearance setting key/i
  )
}

// 4. Reject undefined values and invalid domain/type values
const invalidValues: unknown[] = [
  { theme: undefined },
  { theme: 'sepia' },
  { theme: 123 },
  { accent: undefined },
  { accent: 'red' },
  { accent: null },
  { fontSize: 'xl' },
  { fontSize: 14 },
  { codeFont: 'fira-code' },
  { codeFont: null },
  { codeFontSize: '13' },
  { codeFontSize: 15 },
  { codeFontSize: 11 },
  { codeFontSize: NaN },
  { density: 'dense' },
  { density: false },
  { reduceMotion: 'true' },
  { reduceMotion: 1 },
  { reduceMotion: null },
  { startSidebarCollapsed: 'false' },
  { startSidebarCollapsed: 0 },
  { startSidebarCollapsed: undefined }
]

for (const bad of invalidValues) {
  assert.throws(
    () => validateAppearanceSettingsPatch(bad),
    /Invalid value/i,
    \`Expected invalid value patch to throw: \${JSON.stringify(bad)}\`
  )
}
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('StorageManager appearance persistence & migration: legacy config migration, idempotency, atomic update and setup preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-appearance-storage-'))
  const tmpHome = path.join(tmpRoot, 'home')
  const docsDir = path.join(tmpHome, 'Documentos')
  fs.mkdirSync(docsDir, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CONFIG_PATH,
  WINESS_DIR,
  storageManager
} from '${relFrom(tmpRoot, 'src/main/storage')}'
import { DEFAULT_APPEARANCE_SETTINGS } from '${relFrom(tmpRoot, 'src/shared/settings')}'

const tmpHome = ${JSON.stringify(tmpHome)}

// 1. Before config.json exists, getAppearanceSettings returns defaults without creating config.json
assert.equal(fs.existsSync(CONFIG_PATH), false)
assert.deepEqual(storageManager.getAppearanceSettings(), DEFAULT_APPEARANCE_SETTINGS)
assert.equal(fs.existsSync(CONFIG_PATH), false, 'getAppearanceSettings must not create config.json')

// updateAppearanceSettings fails cleanly when config.json does not exist yet
assert.throws(
  () => storageManager.updateAppearanceSettings({ theme: 'light' }),
  /Configuração do Winess não encontrada/i
)

// 2. Legacy config.json without "appearance" migrates atomically on first getConfig()
fs.mkdirSync(WINESS_DIR, { recursive: true })
const legacyTimestamp = '2025-02-01T12:00:00.000Z'
const legacyConfig = {
  version: '1.0.0',
  createdAt: legacyTimestamp,
  updatedAt: legacyTimestamp,
  routingMode: 'AUTO',
  selectedAgentId: 'cursor',
  enabledAgents: ['cursor'],
  agentPriority: ['cursor', 'codex', 'claude', 'gemini'],
  workingDirectory: tmpHome,
  detectedAgents: {
    cursor: { resolvedPath: '/usr/bin/cursor', version: '1.0.0', available: true }
  }
}
fs.writeFileSync(CONFIG_PATH, JSON.stringify(legacyConfig, null, 2), 'utf-8')

const firstRead = storageManager.getConfig()
assert.ok(firstRead)
assert.deepEqual(firstRead.appearance, DEFAULT_APPEARANCE_SETTINGS)
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false, 'No residual .tmp file after migration')

const diskAfterFirst = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
assert.deepEqual(diskAfterFirst.appearance, DEFAULT_APPEARANCE_SETTINGS)
const updatedAtAfterMigration = diskAfterFirst.updatedAt
assert.notEqual(updatedAtAfterMigration, legacyTimestamp, 'Migration must bump updatedAt')

// 3. Subsequent getConfig() calls are idempotent and do not rewrite updatedAt
const secondRead = storageManager.getConfig()
assert.ok(secondRead)
assert.equal(secondRead.updatedAt, updatedAtAfterMigration)
const diskAfterSecond = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
assert.equal(diskAfterSecond.updatedAt, updatedAtAfterMigration)

// 4. Corrupted/invalid appearance fields in config.json are healed on getConfig()
const corruptedConfig = {
  ...diskAfterSecond,
  appearance: {
    theme: 'invalid-theme',
    accent: 'amber',
    codeFontSize: '14',
    reduceMotion: true,
    unknownKey: 'remove-me'
  }
}
fs.writeFileSync(CONFIG_PATH, JSON.stringify(corruptedConfig, null, 2), 'utf-8')
const healed = storageManager.getConfig()
assert.ok(healed?.appearance)
assert.deepEqual(healed.appearance, {
  ...DEFAULT_APPEARANCE_SETTINGS,
  accent: 'amber',
  reduceMotion: true
})
assert.equal('unknownKey' in healed.appearance, false)
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false)

// 5. updateAppearanceSettings applies partial patch atomically and preserves other fields
const patched = storageManager.updateAppearanceSettings({
  theme: 'light',
  fontSize: 'large',
  codeFont: 'system-mono',
  codeFontSize: 14,
  density: 'compact',
  startSidebarCollapsed: true
})
assert.deepEqual(patched, {
  theme: 'light',
  accent: 'amber', // preserved from previous state
  fontSize: 'large',
  codeFont: 'system-mono',
  codeFontSize: 14,
  density: 'compact',
  reduceMotion: true, // preserved from previous state
  startSidebarCollapsed: true
})
assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false, 'No residual .tmp file after update')

const diskSnapshot = fs.readFileSync(CONFIG_PATH, 'utf-8')
assert.deepEqual(JSON.parse(diskSnapshot).appearance, patched)

// 6. Rejected patch leaves config.json untouched on disk
for (const badPatch of [
  { unknownKey: 123 },
  { theme: 'light', foo: 'bar' },
  { codeFontSize: '13' },
  { accent: 'crimson' },
  null
]) {
  assert.throws(() => storageManager.updateAppearanceSettings(badPatch))
}
assert.equal(
  fs.readFileSync(CONFIG_PATH, 'utf-8'),
  diskSnapshot,
  'Rejected appearance patches must leave config.json untouched'
)

// 7. initializeSetup preserves already persisted appearance settings
const reconfigured = storageManager.initializeSetup(
  ['cursor'],
  [
    {
      id: 'cursor',
      name: 'Cursor',
      command: 'cursor',
      description: 'Cursor CLI',
      resolvedPath: '/usr/bin/cursor',
      version: '1.0.0',
      available: true,
      enabled: true,
      quotaStatus: 'ready'
    }
  ],
  tmpHome
)
assert.deepEqual(
  reconfigured.appearance,
  patched,
  'initializeSetup must preserve existing appearance settings'
)
assert.deepEqual(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')).appearance, patched)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('resolveTheme, accentVars & applyAppearance: theme resolution, 6x2 accent palette and DOM CSS var application', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-appearance-utils-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import { resolveTheme as sharedResolveTheme } from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  APPEARANCE_ACCENT_OPTIONS,
  APPEARANCE_THEME_OPTIONS,
  accentVars,
  applyAppearance,
  getCodeFontFamily,
  resolveTheme
} from '${relFrom(tmpRoot, 'src/renderer/src/components/settings/appearanceUtils')}'

// 1. resolveTheme (both direct and re-exported)
for (const fn of [sharedResolveTheme, resolveTheme]) {
  assert.equal(fn('dark', true), 'dark')
  assert.equal(fn('dark', false), 'dark')
  assert.equal(fn('light', true), 'light')
  assert.equal(fn('light', false), 'light')
  assert.equal(fn('system', true), 'dark')
  assert.equal(fn('system', false), 'light')
}

// 2. Ordered options metadata
assert.deepEqual(
  APPEARANCE_THEME_OPTIONS.map((o) => [o.value, o.label]),
  [
    ['dark', 'Escuro'],
    ['light', 'Claro'],
    ['system', 'Sistema']
  ]
)
assert.deepEqual(
  APPEARANCE_ACCENT_OPTIONS.map((o) => [o.id, o.label]),
  [
    ['indigo', 'Índigo'],
    ['violet', 'Violeta'],
    ['blue', 'Azul'],
    ['green', 'Verde'],
    ['amber', 'Âmbar'],
    ['pink', 'Rosa']
  ]
)

// 3. accentVars exact table for all 6 accents in both dark (.14) and light (.09) themes
const expectedPalette = {
  indigo: {
    dark: { '--accent': '#6366f1', '--accent-text': '#a5b4fc', '--accent-soft': 'rgba(99, 102, 241, 0.14)' },
    light: { '--accent': '#4f46e5', '--accent-text': '#4f46e5', '--accent-soft': 'rgba(79, 70, 229, 0.09)' }
  },
  violet: {
    dark: { '--accent': '#8b5cf6', '--accent-text': '#c4b5fd', '--accent-soft': 'rgba(139, 92, 246, 0.14)' },
    light: { '--accent': '#7c3aed', '--accent-text': '#7c3aed', '--accent-soft': 'rgba(124, 58, 237, 0.09)' }
  },
  blue: {
    dark: { '--accent': '#3b82f6', '--accent-text': '#93c5fd', '--accent-soft': 'rgba(59, 130, 246, 0.14)' },
    light: { '--accent': '#2563eb', '--accent-text': '#2563eb', '--accent-soft': 'rgba(37, 99, 235, 0.09)' }
  },
  green: {
    dark: { '--accent': '#22c55e', '--accent-text': '#86efac', '--accent-soft': 'rgba(34, 197, 94, 0.14)' },
    light: { '--accent': '#16a34a', '--accent-text': '#16a34a', '--accent-soft': 'rgba(22, 163, 74, 0.09)' }
  },
  amber: {
    dark: { '--accent': '#f59e0b', '--accent-text': '#fcd34d', '--accent-soft': 'rgba(245, 158, 11, 0.14)' },
    light: { '--accent': '#d97706', '--accent-text': '#d97706', '--accent-soft': 'rgba(217, 119, 6, 0.09)' }
  },
  pink: {
    dark: { '--accent': '#ec4899', '--accent-text': '#f9a8d4', '--accent-soft': 'rgba(236, 72, 153, 0.14)' },
    light: { '--accent': '#db2777', '--accent-text': '#db2777', '--accent-soft': 'rgba(219, 39, 119, 0.09)' }
  }
} as const

for (const accent of ['indigo', 'violet', 'blue', 'green', 'amber', 'pink'] as const) {
  const darkVars = accentVars(accent, 'dark')
  assert.deepEqual(darkVars, expectedPalette[accent].dark)
  assert.ok(darkVars['--accent-soft'].endsWith(', 0.14)'), \`Expected dark alpha 0.14 for \${accent}\`)

  const lightVars = accentVars(accent, 'light')
  assert.deepEqual(lightVars, expectedPalette[accent].light)
  assert.ok(lightVars['--accent-soft'].endsWith(', 0.09)'), \`Expected light alpha 0.09 for \${accent}\`)
}

// 4. getCodeFontFamily
assert.ok(getCodeFontFamily('jetbrains-mono').includes('JetBrains Mono'))
assert.ok(!getCodeFontFamily('system-mono').includes('JetBrains Mono'))
assert.ok(getCodeFontFamily('system-mono').includes('ui-monospace'))

// 5. applyAppearance sets DOM dataset & CSS variables and deletes reduceMotion when false
function createFakeRoot() {
  const props = new Map<string, string>()
  const bodyDataset: Record<string, string | undefined> = {}
  const rootDataset: Record<string, string | undefined> = {}
  const root = {
    dataset: rootDataset,
    ownerDocument: { body: { dataset: bodyDataset } },
    style: {
      setProperty(k: string, v: string) {
        props.set(k, v)
      }
    }
  }
  return { root: root as unknown as HTMLElement, props, rootDataset, bodyDataset }
}

const fake = createFakeRoot()
const resolved1 = applyAppearance(
  fake.root,
  {
    theme: 'system',
    accent: 'green',
    fontSize: 'large',
    codeFont: 'system-mono',
    codeFontSize: 14,
    density: 'compact',
    reduceMotion: true,
    startSidebarCollapsed: false
  },
  false
)
assert.equal(resolved1, 'light')
assert.equal(fake.rootDataset.theme, 'light')
assert.equal(fake.bodyDataset.theme, 'light')
assert.equal(fake.props.get('--accent'), '#16a34a')
assert.equal(fake.props.get('--accent-text'), '#16a34a')
assert.equal(fake.props.get('--accent-soft'), 'rgba(22, 163, 74, 0.09)')
assert.equal(fake.props.get('--code-font'), getCodeFontFamily('system-mono'))
assert.equal(fake.props.get('--code-font-size'), '14px')
assert.equal(fake.rootDataset.density, 'compact')
assert.equal(fake.props.get('--row-h'), '26px')
assert.equal(fake.props.get('--row-gap'), '1px')
assert.equal(fake.rootDataset.reduceMotion, 'true')

// Switch back to dark, comfortable, reduceMotion: false (must delete data-reduce-motion)
const resolved2 = applyAppearance(
  fake.root,
  {
    theme: 'system',
    accent: 'indigo',
    fontSize: 'default',
    codeFont: 'jetbrains-mono',
    codeFontSize: 13,
    density: 'comfortable',
    reduceMotion: false,
    startSidebarCollapsed: false
  },
  true
)
assert.equal(resolved2, 'dark')
assert.equal(fake.rootDataset.theme, 'dark')
assert.equal(fake.bodyDataset.theme, 'dark')
assert.equal(fake.props.get('--accent'), '#6366f1')
assert.equal(fake.props.get('--row-h'), '30px')
assert.equal(fake.props.get('--row-gap'), '2px')
assert.equal('reduceMotion' in fake.rootDataset, false, 'reduceMotion: false must delete dataset.reduceMotion')
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('Appearance zoom map, window background colors & main appearance helpers (src/main/system/appearance.ts)', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-appearance-main-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  APPEARANCE_ZOOM_FACTORS,
  DEFAULT_APPEARANCE_SETTINGS,
  WINDOW_BACKGROUND_COLORS,
  getWindowBackgroundColor,
  getZoomFactorForFontSize
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  applyNativeThemeSource,
  applyWindowAppearance,
  buildRendererLoadTarget,
  getInitialWindowAppearance
} from '${relFrom(tmpRoot, 'src/main/system/appearance')}'
import type { BrowserWindow } from 'electron'

// 1. Zoom factor map & helper
assert.deepEqual(APPEARANCE_ZOOM_FACTORS, {
  small: 0.92,
  default: 1,
  large: 1.08
})
assert.equal(getZoomFactorForFontSize('small'), 0.92)
assert.equal(getZoomFactorForFontSize('default'), 1)
assert.equal(getZoomFactorForFontSize('large'), 1.08)

// 2. Window background colors & helper
assert.deepEqual(WINDOW_BACKGROUND_COLORS, {
  dark: '#0c0c0e',
  light: '#ffffff'
})
assert.equal(getWindowBackgroundColor('dark'), '#0c0c0e')
assert.equal(getWindowBackgroundColor('light'), '#ffffff')

// 3. applyNativeThemeSource
const themeRef = { themeSource: 'system' as 'system' | 'light' | 'dark', shouldUseDarkColors: false }
assert.equal(applyNativeThemeSource('dark', themeRef), 'dark')
assert.equal(themeRef.themeSource, 'dark')

assert.equal(applyNativeThemeSource('light', themeRef), 'light')
assert.equal(themeRef.themeSource, 'light')

assert.equal(applyNativeThemeSource('system', themeRef), 'light')
assert.equal(themeRef.themeSource, 'system')

themeRef.shouldUseDarkColors = true
assert.equal(applyNativeThemeSource('system', themeRef), 'dark')
assert.equal(themeRef.themeSource, 'system')

// 4. getInitialWindowAppearance
themeRef.shouldUseDarkColors = false
const initLight = getInitialWindowAppearance(
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'light', accent: 'pink', fontSize: 'small' },
  themeRef
)
assert.deepEqual(initLight, {
  resolvedTheme: 'light',
  backgroundColor: '#ffffff',
  zoomFactor: 0.92,
  accent: 'pink'
})
assert.equal(themeRef.themeSource, 'light')

const initSystemLight = getInitialWindowAppearance(
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'system', accent: 'blue', fontSize: 'large' },
  themeRef
)
assert.deepEqual(initSystemLight, {
  resolvedTheme: 'light',
  backgroundColor: '#ffffff',
  zoomFactor: 1.08,
  accent: 'blue'
})
assert.equal(themeRef.themeSource, 'system')

themeRef.shouldUseDarkColors = true
const initSystemDark = getInitialWindowAppearance(
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'system', accent: 'indigo', fontSize: 'default' },
  themeRef
)
assert.deepEqual(initSystemDark, {
  resolvedTheme: 'dark',
  backgroundColor: '#0c0c0e',
  zoomFactor: 1,
  accent: 'indigo'
})

// 5. applyWindowAppearance (active window, destroyed window, null window)
const bgCalls: string[] = []
const zoomCalls: number[] = []
let destroyed = false
const fakeWin = {
  isDestroyed: () => destroyed,
  setBackgroundColor: (c: string) => { bgCalls.push(c) },
  webContents: {
    setZoomFactor: (z: number) => { zoomCalls.push(z) }
  }
} as unknown as BrowserWindow

const applied1 = applyWindowAppearance(
  fakeWin,
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'light', fontSize: 'large' },
  themeRef
)
assert.equal(applied1, 'light')
assert.equal(themeRef.themeSource, 'light')
assert.deepEqual(bgCalls, ['#ffffff'])
assert.deepEqual(zoomCalls, [1.08])

// Destroyed window must not receive setBackgroundColor or setZoomFactor
destroyed = true
const applied2 = applyWindowAppearance(
  fakeWin,
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'dark', fontSize: 'small' },
  themeRef
)
assert.equal(applied2, 'dark')
assert.equal(themeRef.themeSource, 'dark')
assert.deepEqual(bgCalls, ['#ffffff'])
assert.deepEqual(zoomCalls, [1.08])

// Null window must not throw and still updates themeSource
const applied3 = applyWindowAppearance(
  null,
  { ...DEFAULT_APPEARANCE_SETTINGS, theme: 'system', fontSize: 'default' },
  themeRef
)
assert.equal(applied3, 'dark')
assert.equal(themeRef.themeSource, 'system')

// 6. buildRendererLoadTarget (dev URL vs prod file)
const devTarget = buildRendererLoadTarget(
  false,
  'http://localhost:5173/index.html?foo=1',
  '/app/out/renderer/index.html',
  'light',
  'violet'
)
assert.equal(devTarget.kind, 'url')
if (devTarget.kind === 'url') {
  const parsed = new URL(devTarget.url)
  assert.equal(parsed.origin, 'http://localhost:5173')
  assert.equal(parsed.searchParams.get('foo'), '1')
  assert.equal(parsed.searchParams.get('theme'), 'light')
  assert.equal(parsed.searchParams.get('accent'), 'violet')
}

const prodTargetPackaged = buildRendererLoadTarget(
  true,
  'http://localhost:5173',
  '/app/out/renderer/index.html',
  'dark',
  'amber'
)
assert.deepEqual(prodTargetPackaged, {
  kind: 'file',
  filePath: '/app/out/renderer/index.html',
  query: { theme: 'dark', accent: 'amber' }
})

const prodTargetNoDevUrl = buildRendererLoadTarget(
  false,
  undefined,
  '/app/out/renderer/index.html',
  'light',
  'green'
)
assert.deepEqual(prodTargetNoDevUrl, {
  kind: 'file',
  filePath: '/app/out/renderer/index.html',
  query: { theme: 'light', accent: 'green' }
})
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

function extractCssBlock(cssContent, selectorRegex) {
  const match = cssContent.match(selectorRegex)
  assert.ok(match, `CSS block not found for pattern: ${selectorRegex}`)
  return match[1]
}

function parseCssCustomProperties(blockBody) {
  const vars = new Map()
  const declRegex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi
  let m
  while ((m = declRegex.exec(blockBody)) !== null) {
    vars.set(m[1], m[2].trim())
  }
  return vars
}

function listFilesRecursive(dir, extensions) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, extensions))
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full)
    }
  }
  return results
}

test('light-theme-tokens: main.css defines color-scheme and complete symmetric token parity between :root and [data-theme=light]', () => {
  const mainCssPath = path.join(ROOT_DIR, 'src/renderer/src/assets/main.css')
  const css = fs.readFileSync(mainCssPath, 'utf-8')

  const rootBody = extractCssBlock(css, /:root\s*\{([\s\S]*?)\}/)
  const lightBody = extractCssBlock(css, /\[data-theme=["']?light["']?\]\s*\{([\s\S]*?)\}/)

  // 1. Native color-scheme declarations
  assert.match(rootBody, /color-scheme\s*:\s*dark\s*;/, ':root must define color-scheme: dark')
  assert.match(lightBody, /color-scheme\s*:\s*light\s*;/, '[data-theme=light] must define color-scheme: light')

  const rootVars = parseCssCustomProperties(rootBody)
  const lightVars = parseCssCustomProperties(lightBody)

  // 2. All required tokens that MUST exist in both :root and [data-theme=light]
  const requiredSymmetricTokens = [
    // Base surfaces, borders & text
    '--bg', '--side', '--panel', '--raise', '--hover', '--hover-strong', '--sel',
    '--line', '--line-strong', '--menu', '--menuline', '--modal', '--drag-card',
    '--text', '--muted', '--faint',
    '--accent', '--accent-text', '--accent-soft',
    '--bubble', '--code', '--field', '--fieldline',
    // Switches
    '--switch-off', '--switch-track-off', '--knob-off',
    // Editor & Brand
    '--invalid', '--logo-stroke',
    // Semantic Red
    '--red', '--red-text', '--red-soft', '--red-soft-hover', '--red-line',
    // Semantic Green
    '--green', '--green-text', '--green-soft', '--green-line',
    // Semantic Amber
    '--amber', '--amber-text', '--amber-soft', '--amber-soft-hover', '--amber-line', '--amber-btn',
    // Shadows
    '--shadow-menu', '--shadow-modal', '--shadow-drag', '--shadow-drawer', '--shadow-panel-drawer',
    // Kanban priority
    '--kb-prio-high'
  ]

  const kanbanColors = [
    'default', 'gray', 'brown', 'orange', 'yellow',
    'green', 'blue', 'purple', 'pink', 'red'
  ]
  for (const color of kanbanColors) {
    requiredSymmetricTokens.push(
      `--kb-${color}-swatch`,
      `--kb-${color}-bg`,
      `--kb-${color}-text`
    )
  }

  for (const token of requiredSymmetricTokens) {
    assert.ok(rootVars.has(token), `Missing token ${token} in :root (main.css)`)
    assert.ok(lightVars.has(token), `Missing token ${token} in [data-theme=light] (main.css)`)
    assert.notEqual(rootVars.get(token), '', `Empty value for ${token} in :root`)
    assert.notEqual(lightVars.get(token), '', `Empty value for ${token} in [data-theme=light]`)
  }

  // 3. Derived accent tokens in :root using color-mix
  const derivedAccentTokens = [
    '--accent-tint',
    '--accent-soft-hover',
    '--accent-line',
    '--accent-focus',
    '--accent-ring'
  ]
  for (const token of derivedAccentTokens) {
    assert.ok(rootVars.has(token), `Missing derived token ${token} in :root (main.css)`)
    assert.match(
      rootVars.get(token),
      /^color-mix\(in srgb,\s*var\(--accent\)\s+\d+%,\s*transparent\)$/,
      `Derived token ${token} must use color-mix(in srgb, var(--accent) ..., transparent)`
    )
  }

  // 4. Key dark preservation & light contrast values
  assert.equal(rootVars.get('--menu'), '#17171b')
  assert.equal(rootVars.get('--modal'), '#151519')
  assert.equal(rootVars.get('--drag-card'), '#1d1d22')
  assert.equal(rootVars.get('--hover-strong'), '#1b1b20')
  assert.equal(rootVars.get('--knob-off'), '#c9c9d1')
  assert.equal(rootVars.get('--invalid'), '#f43f5e')
  assert.equal(rootVars.get('--logo-stroke'), '#f3f1f7')
  assert.equal(rootVars.get('--amber-btn'), '#d97706')

  assert.equal(lightVars.get('--menu'), '#ffffff')
  assert.equal(lightVars.get('--modal'), '#ffffff')
  assert.equal(lightVars.get('--drag-card'), '#ffffff')
  assert.equal(lightVars.get('--hover-strong'), '#e8e8ec')
  assert.equal(lightVars.get('--knob-off'), '#ffffff')
  assert.equal(lightVars.get('--invalid'), '#e11d48')
  assert.equal(lightVars.get('--logo-stroke'), '#18181b')
  assert.equal(lightVars.get('--red'), '#dc2626')
  assert.equal(lightVars.get('--red-text'), '#b91c1c')
  assert.equal(lightVars.get('--amber'), '#b45309')
  assert.equal(lightVars.get('--amber-text'), '#92400e')
  assert.equal(lightVars.get('--amber-btn'), '#b45309')
  assert.equal(lightVars.get('--green-text'), '#15803d')
})

test('light-theme-tokens: tailwind.config.js exposes all winess color and boxShadow tokens', () => {
  const tailwindConfigPath = path.join(ROOT_DIR, 'tailwind.config.js')
  const twConfig = require(tailwindConfigPath)

  const winessColors = twConfig?.theme?.extend?.colors?.winess
  assert.ok(winessColors && typeof winessColors === 'object', 'theme.extend.colors.winess must exist')

  const expectedWinessColors = {
    bg: 'var(--bg)',
    side: 'var(--side)',
    panel: 'var(--panel)',
    raise: 'var(--raise)',
    hover: 'var(--hover)',
    'hover-strong': 'var(--hover-strong)',
    sel: 'var(--sel)',
    line: 'var(--line)',
    'line-strong': 'var(--line-strong)',
    menu: 'var(--menu)',
    menuline: 'var(--menuline)',
    modal: 'var(--modal)',
    'drag-card': 'var(--drag-card)',
    text: 'var(--text)',
    muted: 'var(--muted)',
    faint: 'var(--faint)',
    accent: 'var(--accent)',
    'accent-text': 'var(--accent-text)',
    'accent-soft': 'var(--accent-soft)',
    'accent-tint': 'var(--accent-tint)',
    'accent-soft-hover': 'var(--accent-soft-hover)',
    'accent-line': 'var(--accent-line)',
    'accent-focus': 'var(--accent-focus)',
    'accent-ring': 'var(--accent-ring)',
    bubble: 'var(--bubble)',
    code: 'var(--code)',
    field: 'var(--field)',
    fieldline: 'var(--fieldline)',
    'switch-off': 'var(--switch-off)',
    'switch-track-off': 'var(--switch-track-off)',
    'knob-off': 'var(--knob-off)',
    invalid: 'var(--invalid)',
    'logo-stroke': 'var(--logo-stroke)',
    red: 'var(--red)',
    'red-text': 'var(--red-text)',
    'red-soft': 'var(--red-soft)',
    'red-soft-hover': 'var(--red-soft-hover)',
    'red-line': 'var(--red-line)',
    green: 'var(--green)',
    'green-text': 'var(--green-text)',
    'green-soft': 'var(--green-soft)',
    'green-line': 'var(--green-line)',
    amber: 'var(--amber)',
    'amber-text': 'var(--amber-text)',
    'amber-soft': 'var(--amber-soft)',
    'amber-soft-hover': 'var(--amber-soft-hover)',
    'amber-line': 'var(--amber-line)',
    'amber-btn': 'var(--amber-btn)'
  }

  for (const [key, expectedVar] of Object.entries(expectedWinessColors)) {
    assert.equal(
      winessColors[key],
      expectedVar,
      `tailwind.config.js colors.winess['${key}'] must map to '${expectedVar}'`
    )
  }

  const boxShadow = twConfig?.theme?.extend?.boxShadow
  assert.ok(boxShadow && typeof boxShadow === 'object', 'theme.extend.boxShadow must exist')

  const expectedShadows = {
    'winess-menu': 'var(--shadow-menu)',
    'winess-modal': 'var(--shadow-modal)',
    'winess-drag': 'var(--shadow-drag)',
    'winess-drawer': 'var(--shadow-drawer)',
    'winess-panel-drawer': 'var(--shadow-panel-drawer)'
  }

  for (const [key, expectedVar] of Object.entries(expectedShadows)) {
    assert.equal(
      boxShadow[key],
      expectedVar,
      `tailwind.config.js boxShadow['${key}'] must map to '${expectedVar}'`
    )
  }
})

test('light-theme-tokens: kanbanUtils COLUMN_COLOR_OPTIONS and PRIORITY_OPTIONS use CSS vars defined in main.css', () => {
  const mainCssPath = path.join(ROOT_DIR, 'src/renderer/src/assets/main.css')
  const css = fs.readFileSync(mainCssPath, 'utf-8')
  const rootVars = parseCssCustomProperties(extractCssBlock(css, /:root\s*\{([\s\S]*?)\}/))
  const lightVars = parseCssCustomProperties(extractCssBlock(css, /\[data-theme=["']?light["']?\]\s*\{([\s\S]*?)\}/))

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-kanban-tokens-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  COLUMN_COLOR_OPTIONS,
  PRIORITY_OPTIONS
} from '${relFrom(tmpRoot, 'src/renderer/src/components/kanban/kanbanUtils')}'

const rootTokens = new Set(${JSON.stringify([...rootVars.keys()])})
const lightTokens = new Set(${JSON.stringify([...lightVars.keys()])})

const expectedColorIds = [
  'default', 'gray', 'brown', 'orange', 'yellow',
  'green', 'blue', 'purple', 'pink', 'red'
]
assert.deepEqual(
  COLUMN_COLOR_OPTIONS.map((c) => c.id),
  expectedColorIds
)

const cssVarRegex = /^var\\((--[a-z0-9-]+)\\)$/
for (const opt of COLUMN_COLOR_OPTIONS) {
  for (const field of ['swatch', 'pillBg', 'pillText'] as const) {
    const val = opt[field]
    const match = val.match(cssVarRegex)
    assert.ok(match, \`COLUMN_COLOR_OPTIONS[\${opt.id}].\${field} must be a CSS var, got: \${val}\`)
    const tokenName = match[1]
    assert.ok(rootTokens.has(tokenName), \`Token \${tokenName} referenced by kanbanUtils must exist in :root\`)
    assert.ok(lightTokens.has(tokenName), \`Token \${tokenName} referenced by kanbanUtils must exist in [data-theme=light]\`)
  }
}

assert.deepEqual(
  PRIORITY_OPTIONS.map((p) => p.id),
  ['none', 'low', 'medium', 'high', 'urgent']
)
for (const prio of PRIORITY_OPTIONS) {
  const match = prio.color.match(cssVarRegex)
  assert.ok(match, \`PRIORITY_OPTIONS[\${prio.id}].color must be a CSS var, got: \${prio.color}\`)
  const tokenName = match[1]
  assert.ok(rootTokens.has(tokenName), \`Token \${tokenName} referenced by PRIORITY_OPTIONS must exist in :root\`)
  assert.ok(lightTokens.has(tokenName), \`Token \${tokenName} referenced by PRIORITY_OPTIONS must exist in [data-theme=light]\`)
}
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('light-theme-tokens: no hardcoded dark surface, rgba(255,255,255), [color-scheme:dark] or pastel text regressions in renderer', () => {
  const rendererDir = path.join(ROOT_DIR, 'src/renderer')
  const componentsDir = path.join(ROOT_DIR, 'src/renderer/src/components')

  // 1. No bg-[#17171b], bg-[#151519], or [color-scheme:dark] anywhere under src/renderer
  const rendererFiles = listFilesRecursive(rendererDir, ['.ts', '.tsx', '.css', '.html'])
  const forbiddenRendererPattern = /bg-\[#17171b\]|bg-\[#151519\]|\[color-scheme:dark\]/
  const rendererViolations = []
  for (const file of rendererFiles) {
    const content = fs.readFileSync(file, 'utf-8')
    const lines = content.split('\n')
    lines.forEach((line, idx) => {
      if (forbiddenRendererPattern.test(line)) {
        rendererViolations.push(`${path.relative(ROOT_DIR, file)}:${idx + 1}: ${line.trim()}`)
      }
    })
  }
  assert.deepEqual(
    rendererViolations,
    [],
    `Found forbidden hardcoded dark surface / color-scheme classes in src/renderer:\n${rendererViolations.join('\n')}`
  )

  // 2. Component-level checks: rgba(255,255,255, dark hovers/drag-card, pastel light texts
  const componentFiles = listFilesRecursive(componentsDir, ['.ts', '.tsx'])
  const componentChecks = [
    {
      name: 'rgba(255,255,255)',
      regex: /rgba\(\s*255\s*,\s*255\s*,\s*255/
    },
    {
      name: 'hardcoded dark hover/drag-card (#1b1b20, #1c1c21, #1d1d22)',
      regex: /hover:bg-\[#1[bc]1[bc]2[01]\]|bg-\[#1d1d22\]/
    },
    {
      name: 'hardcoded pastel/light semantic text colors',
      regex: /text-(amber|emerald|rose|red)-(200|300)|text-\[#(fcd34d|86efac|f5b454|f0bf6a|f07b7f)\]/
    }
  ]

  for (const check of componentChecks) {
    const violations = []
    for (const file of componentFiles) {
      const content = fs.readFileSync(file, 'utf-8')
      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        if (check.regex.test(line)) {
          violations.push(`${path.relative(ROOT_DIR, file)}:${idx + 1}: ${line.trim()}`)
        }
      })
    }
    assert.deepEqual(
      violations,
      [],
      `Found ${check.name} regression(s) in src/renderer/src/components:\n${violations.join('\n')}`
    )
  }

  // 3. Targeted checks for CodeViewer (--invalid) and WinessLogo (--logo-stroke)
  const codeViewerSrc = fs.readFileSync(
    path.join(componentsDir, 'workspace/CodeViewer.tsx'),
    'utf-8'
  )
  assert.equal(codeViewerSrc.includes('#f43f5e'), false, 'CodeViewer.tsx must not hardcode #f43f5e')
  assert.ok(codeViewerSrc.includes('var(--invalid)'), 'CodeViewer.tsx must use var(--invalid) for tags.invalid')

  const winessLogoSrc = fs.readFileSync(
    path.join(componentsDir, 'WinessLogo.tsx'),
    'utf-8'
  )
  const logoStrokeMatches = winessLogoSrc.match(/stroke="var\(--logo-stroke,\s*#f3f1f7\)"/g) || []
  assert.equal(
    logoStrokeMatches.length,
    3,
    'WinessLogo must use stroke="var(--logo-stroke, #f3f1f7)" on all 3 brand strokes'
  )
})

test('normalizeModelsSettings: immutable defaults, full/partial agentPriority, kimika/unknown/duplicate filtering, selectedModels and hiddenModels', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-models-norm-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_AGENT_PRIORITY,
  RETIRED_KIMIKA_AGENT_ID
} from '${relFrom(tmpRoot, 'src/shared/agents')}'
import {
  DEFAULT_MODELS_SETTINGS,
  MODELS_SETTINGS_KEYS,
  normalizeModelsSettings
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import { normalizeModelsSettings as storageNormalizeModelsSettings } from '${relFrom(tmpRoot, 'src/main/storage')}'

// Reexportação em src/main/storage deve apontar para a mesma função
assert.equal(storageNormalizeModelsSettings, normalizeModelsSettings)
assert.deepEqual(MODELS_SETTINGS_KEYS, [
  'enabledAgents',
  'agentPriority',
  'selectedModels',
  'hiddenModels',
  'providerSecretRefs'
])
assert.deepEqual(DEFAULT_MODELS_SETTINGS, {
  enabledAgents: [],
  agentPriority: [...DEFAULT_AGENT_PRIORITY],
  selectedModels: {},
  hiddenModels: {},
  providerSecretRefs: {}
})

// 1. Entradas inválidas ou vazias retornam cópias frescas e imutáveis dos defaults
for (const input of [null, undefined, [], 'invalid', 42, true, new Date(), {}]) {
  const res = normalizeModelsSettings(input)
  assert.deepEqual(res, DEFAULT_MODELS_SETTINGS)
  assert.notEqual(res, DEFAULT_MODELS_SETTINGS)
  assert.notEqual(res.enabledAgents, DEFAULT_MODELS_SETTINGS.enabledAgents)
  assert.notEqual(res.agentPriority, DEFAULT_MODELS_SETTINGS.agentPriority)
  assert.notEqual(res.selectedModels, DEFAULT_MODELS_SETTINGS.selectedModels)
  assert.notEqual(res.hiddenModels, DEFAULT_MODELS_SETTINGS.hiddenModels)
}

// Mutar o retorno nunca contamina DEFAULT_MODELS_SETTINGS nem chamadas futuras
const mutatedSample = normalizeModelsSettings({})
mutatedSample.enabledAgents.push('cursor')
mutatedSample.agentPriority.reverse()
mutatedSample.selectedModels.codex = 'mutated'
mutatedSample.hiddenModels.codex = ['hidden']

assert.deepEqual(DEFAULT_MODELS_SETTINGS, {
  enabledAgents: [],
  agentPriority: ['cursor', 'codex', 'antigravity', 'gemini', 'claude'],
  selectedModels: {},
  hiddenModels: {},
  providerSecretRefs: {}
})
assert.deepEqual(normalizeModelsSettings({}), DEFAULT_MODELS_SETTINGS)

// 2. agentPriority: permutação completa, lista parcial e filtragem de aposentado/desconhecidos/duplicados
const fullPermutation = ['claude', 'gemini', 'antigravity', 'codex', 'cursor'] as const
assert.deepEqual(
  normalizeModelsSettings({ agentPriority: [...fullPermutation] }).agentPriority,
  [...fullPermutation]
)

assert.deepEqual(
  normalizeModelsSettings({ agentPriority: ['claude', 'gemini'] }).agentPriority,
  ['claude', 'gemini', 'cursor', 'codex', 'antigravity']
)

assert.deepEqual(
  normalizeModelsSettings({ agentPriority: [] }).agentPriority,
  [...DEFAULT_AGENT_PRIORITY]
)

assert.deepEqual(
  normalizeModelsSettings({
    agentPriority: [
      RETIRED_KIMIKA_AGENT_ID,
      'gemini',
      'unknown-cli',
      'cursor',
      'gemini',
      123,
      null
    ]
  }).agentPriority,
  ['gemini', 'cursor', 'codex', 'antigravity', 'claude']
)

// 3. enabledAgents: filtra aposentado, desconhecidos, não-strings e duplicados preservando ordem
assert.deepEqual(
  normalizeModelsSettings({
    enabledAgents: [
      RETIRED_KIMIKA_AGENT_ID,
      'claude',
      'unknown-agent',
      'cursor',
      'claude',
      42,
      null,
      'antigravity'
    ]
  }).enabledAgents,
  ['claude', 'cursor', 'antigravity']
)
assert.deepEqual(normalizeModelsSettings({ enabledAgents: 'cursor' }).enabledAgents, [])

// 4. selectedModels: preserva '', converte 'default' e espaços para '', faz trim e descarta inválidos
const normalizedSelected = normalizeModelsSettings({
  selectedModels: {
    [RETIRED_KIMIKA_AGENT_ID]: 'kimi-k2',
    unknownCli: 'some-model',
    cursor: '',
    codex: '  o3-pro  ',
    antigravity: 'default',
    gemini: '  default  ',
    claude: '   '
  }
}).selectedModels

assert.deepEqual(normalizedSelected, {
  cursor: '',
  codex: 'o3-pro',
  antigravity: '',
  gemini: '',
  claude: ''
})
assert.equal(RETIRED_KIMIKA_AGENT_ID in normalizedSelected, false)

const nonStringSelected = normalizeModelsSettings({
  selectedModels: {
    codex: 123,
    cursor: null,
    gemini: ['model'],
    claude: 'claude-opus-5-5'
  }
}).selectedModels
assert.deepEqual(nonStringSelected, { claude: 'claude-opus-5-5' })
assert.deepEqual(normalizeModelsSettings({ selectedModels: ['bad'] }).selectedModels, {})

// 5. hiddenModels: trim, deduplicação preservando primeira ocorrência, descarte de vazios/inválidos e omissão de listas vazias
const normalizedHidden = normalizeModelsSettings({
  hiddenModels: {
    [RETIRED_KIMIKA_AGENT_ID]: ['kimi-k2'],
    unknownCli: ['m1'],
    codex: ['  o1-preview  ', 'o3-mini', 'o1-preview', '', '   ', 123, null],
    cursor: ['', '   '],
    gemini: [],
    antigravity: 'not-an-array',
    claude: ['claude-sonnet-4-5', ' claude-sonnet-4-5 ']
  },
  // Campos extras de WinessConfig devem ser ignorados
  version: '1.0.0',
  routingMode: 'AUTO',
  workingDirectory: '/tmp'
})

assert.deepEqual(normalizedHidden.hiddenModels, {
  codex: ['o1-preview', 'o3-mini'],
  claude: ['claude-sonnet-4-5']
})
assert.equal('cursor' in normalizedHidden.hiddenModels, false)
assert.equal('gemini' in normalizedHidden.hiddenModels, false)
assert.equal('antigravity' in normalizedHidden.hiddenModels, false)
assert.equal(RETIRED_KIMIKA_AGENT_ID in normalizedHidden.hiddenModels, false)
assert.equal(Object.keys(normalizedHidden).length, 5)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('validateModelsSettingsPatch: permutations, missing completion, strict kimika/duplicate/extra-key/prototype-pollution rejections', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-models-patch-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_AGENT_PRIORITY,
  RETIRED_KIMIKA_AGENT_ID,
  RETIRED_KIMIKA_ERROR_MESSAGE
} from '${relFrom(tmpRoot, 'src/shared/agents')}'
import { validateModelsSettingsPatch } from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Patches válidos (vazio, parciais e completos)
assert.deepEqual(validateModelsSettingsPatch({}), {})

// Permutação completa de agentPriority mantém ordem exata
const fullPerm = ['claude', 'gemini', 'antigravity', 'codex', 'cursor']
assert.deepEqual(validateModelsSettingsPatch({ agentPriority: fullPerm }), {
  agentPriority: fullPerm
})

// Lista parcial de agentPriority completa faltantes no fim na ordem DEFAULT_AGENT_PRIORITY
assert.deepEqual(validateModelsSettingsPatch({ agentPriority: ['claude', 'gemini'] }), {
  agentPriority: ['claude', 'gemini', 'cursor', 'codex', 'antigravity']
})
assert.deepEqual(validateModelsSettingsPatch({ agentPriority: [] }), {
  agentPriority: [...DEFAULT_AGENT_PRIORITY]
})

// enabledAgents aceita [] e deduplica agentes válidos mantendo ordem
assert.deepEqual(validateModelsSettingsPatch({ enabledAgents: [] }), { enabledAgents: [] })
assert.deepEqual(
  validateModelsSettingsPatch({ enabledAgents: ['gemini', 'cursor', 'gemini', 'claude'] }),
  { enabledAgents: ['gemini', 'cursor', 'claude'] }
)

// selectedModels aceita '', normaliza 'default' -> '' e faz trim em IDs válidos
assert.deepEqual(
  validateModelsSettingsPatch({
    selectedModels: {
      codex: '',
      cursor: 'default',
      gemini: '  default  ',
      claude: '  claude-opus-5-5  '
    }
  }),
  {
    selectedModels: {
      codex: '',
      cursor: '',
      gemini: '',
      claude: 'claude-opus-5-5'
    }
  }
)

// hiddenModels aceita [] (limpeza) e deduplica itens trimmed preservando ordem
assert.deepEqual(
  validateModelsSettingsPatch({
    hiddenModels: {
      codex: [],
      claude: ['  claude-sonnet-4-5  ', 'claude-opus-5-5', 'claude-sonnet-4-5']
    }
  }),
  {
    hiddenModels: {
      codex: [],
      claude: ['claude-sonnet-4-5', 'claude-opus-5-5']
    }
  }
)

// 2. Rejeição de não-objetos planos
for (const nonObj of [null, undefined, [], 'models', 123, true, new Date()]) {
  assert.throws(
    () => validateModelsSettingsPatch(nonObj),
    /plain object/i,
    \`Expected non-plain-object to be rejected: \${String(nonObj)}\`
  )
}

// 3. Rejeição de chaves extras e prototype pollution no topo
const protoTop = JSON.parse('{"__proto__":{"polluted":true}}')
for (const badKeyPatch of [
  { extraKey: true },
  { enabledAgents: [], unknownField: 1 },
  protoTop,
  { constructor: {} },
  { prototype: {} }
]) {
  assert.throws(
    () => validateModelsSettingsPatch(badKeyPatch),
    /Unknown models setting key/i
  )
}

// Valores undefined em chaves conhecidas
for (const undefPatch of [
  { enabledAgents: undefined },
  { agentPriority: undefined },
  { selectedModels: undefined },
  { hiddenModels: undefined }
]) {
  assert.throws(
    () => validateModelsSettingsPatch(undefPatch),
    /cannot be undefined/i
  )
}

// 4. Rejeição estrita do provider aposentado em QUALQUER campo com mensagem exata
const retiredPatches: unknown[] = [
  { enabledAgents: [RETIRED_KIMIKA_AGENT_ID] },
  { enabledAgents: ['cursor', RETIRED_KIMIKA_AGENT_ID] },
  { agentPriority: [RETIRED_KIMIKA_AGENT_ID] },
  { agentPriority: ['cursor', RETIRED_KIMIKA_AGENT_ID] },
  { selectedModels: { [RETIRED_KIMIKA_AGENT_ID]: 'kimi-k2' } },
  { selectedModels: { [RETIRED_KIMIKA_AGENT_ID]: '' } },
  { hiddenModels: { [RETIRED_KIMIKA_AGENT_ID]: ['kimi-k2'] } },
  { hiddenModels: { [RETIRED_KIMIKA_AGENT_ID]: [] } }
]

for (const retiredPatch of retiredPatches) {
  assert.throws(
    () => validateModelsSettingsPatch(retiredPatch),
    (err: unknown) => err instanceof Error && err.message === RETIRED_KIMIKA_ERROR_MESSAGE,
    \`Expected exact retired provider error for: \${JSON.stringify(retiredPatch)}\`
  )
}

// 5. Rejeição de duplicados e inválidos em agentPriority e enabledAgents
for (const badPriority of [
  { agentPriority: 'cursor' },
  { agentPriority: [123] },
  { agentPriority: ['unknown-agent'] },
  { agentPriority: ['cursor', 'cursor'] },
  { agentPriority: ['claude', 'gemini', 'claude'] }
]) {
  assert.throws(() => validateModelsSettingsPatch(badPriority), /agentPriority/i)
}

for (const badEnabled of [
  { enabledAgents: 'cursor' },
  { enabledAgents: [null] },
  { enabledAgents: ['cursor', 'unknown-agent'] }
]) {
  assert.throws(() => validateModelsSettingsPatch(badEnabled), /enabledAgents/i)
}

// 6. Rejeição de tipos inválidos, whitespace-only e prototype pollution em selectedModels
const protoSelected = { selectedModels: JSON.parse('{"__proto__":"m1"}') }
for (const badSelected of [
  { selectedModels: null },
  { selectedModels: [] },
  { selectedModels: 'o3' },
  protoSelected,
  { selectedModels: { constructor: 'm1' } },
  { selectedModels: { prototype: 'm1' } },
  { selectedModels: { unknownAgent: 'm1' } },
  { selectedModels: { codex: null } },
  { selectedModels: { codex: 123 } },
  { selectedModels: { codex: undefined } },
  { selectedModels: { codex: ' ' } },
  { selectedModels: { codex: '   ' } },
  { selectedModels: { codex: '\\t\\n' } }
]) {
  assert.throws(() => validateModelsSettingsPatch(badSelected), /selectedModels/i)
}

// 7. Rejeição de tipos inválidos, strings vazias, whitespace-only e prototype pollution em hiddenModels
const protoHidden = { hiddenModels: JSON.parse('{"__proto__":["m1"]}') }
for (const badHidden of [
  { hiddenModels: null },
  { hiddenModels: [] },
  { hiddenModels: 'm1' },
  protoHidden,
  { hiddenModels: { constructor: ['m1'] } },
  { hiddenModels: { prototype: ['m1'] } },
  { hiddenModels: { unknownAgent: ['m1'] } },
  { hiddenModels: { codex: null } },
  { hiddenModels: { codex: 'm1' } },
  { hiddenModels: { codex: {} } },
  { hiddenModels: { codex: [123] } },
  { hiddenModels: { codex: [null] } },
  { hiddenModels: { codex: [''] } },
  { hiddenModels: { codex: ['   '] } },
  { hiddenModels: { codex: ['valid-model', '   '] } }
]) {
  assert.throws(() => validateModelsSettingsPatch(badHidden), /hiddenModels/i)
}
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('StorageManager.getModelsSettings & updateModelsSettings: legacy idempotency, warm/cold models-cache (incl. claude-cache), partial merges, selectedAgentId reconciliation, atomic writes and setup preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-models-storage-'))
  const tmpHome = path.join(tmpRoot, 'home')
  const docsDir = path.join(tmpHome, 'Documentos')
  const localBin = path.join(tmpHome, '.local', 'bin')
  fs.mkdirSync(docsDir, { recursive: true })
  fs.mkdirSync(localBin, { recursive: true })

  // Shim armadilha para provar que updateModelsSettings nunca spawna "<cli> models" em cache frio
  const forbiddenSpawnLog = path.join(tmpRoot, 'forbidden-models-spawn.log')
  const trapAgyPath = path.join(localBin, 'agy')
  fs.writeFileSync(
    trapAgyPath,
    `#!/usr/bin/env node
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(forbiddenSpawnLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');
process.exit(99);
`,
    { mode: 0o755 }
  )

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  DEFAULT_AGENT_PRIORITY,
  RETIRED_KIMIKA_AGENT_ID,
  RETIRED_KIMIKA_ERROR_MESSAGE
} from '${relFrom(tmpRoot, 'src/shared/agents')}'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_GLOBAL_SHORTCUT,
  DEFAULT_MODELS_SETTINGS
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  CONFIG_PATH,
  WINESS_DIR,
  storageManager,
  writeJsonAtomic
} from '${relFrom(tmpRoot, 'src/main/storage')}'
import { MODELS_CACHE_PATH } from '${relFrom(tmpRoot, 'src/main/agents/models')}'

const tmpHome = ${JSON.stringify(tmpHome)}
const docsDir = ${JSON.stringify(docsDir)}
const trapAgyPath = ${JSON.stringify(trapAgyPath)}
const forbiddenSpawnLog = ${JSON.stringify(forbiddenSpawnLog)}

async function run() {
  // 1. Sem config.json: getModelsSettings retorna defaults sem criar arquivo; updateModelsSettings falha
  assert.equal(fs.existsSync(CONFIG_PATH), false)
  const preConfigModels = storageManager.getModelsSettings()
  assert.deepEqual(preConfigModels, DEFAULT_MODELS_SETTINGS)
  assert.equal(fs.existsSync(CONFIG_PATH), false, 'getModelsSettings must not create config.json')

  await assert.rejects(
    () => storageManager.updateModelsSettings({ enabledAgents: ['cursor'] }),
    /Configuração do Winess não encontrada/i
  )
  assert.equal(fs.existsSync(CONFIG_PATH), false, 'Failed updateModelsSettings must not create config.json')

  // 2. config.json legado válido SEM hiddenModels: getConfig() não reescreve disco nem muda updatedAt
  fs.mkdirSync(WINESS_DIR, { recursive: true })
  const fixedTimestamp = '2026-01-15T10:30:00.000Z'
  const cleanLegacyWithoutHidden = {
    version: '1.0.0',
    createdAt: fixedTimestamp,
    updatedAt: fixedTimestamp,
    routingMode: 'AUTO',
    selectedAgentId: 'cursor',
    selectedModels: {
      cursor: 'cursor-fast',
      claude: 'claude-opus-5-5'
    },
    enabledAgents: ['cursor', 'antigravity', 'claude'],
    agentPriority: [...DEFAULT_AGENT_PRIORITY],
    workingDirectory: tmpHome,
    general: {
      language: 'pt-BR',
      defaultProjectsDir: docsDir,
      openAtLogin: true,
      startMinimized: false,
      closeToTray: true,
      globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
      onOpen: 'resume',
      confirmQuitWithRunningAgents: true
    },
    appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
    detectedAgents: {
      cursor: { resolvedPath: '/usr/local/bin/cursor-agent', version: '1.0.0', available: true },
      antigravity: { resolvedPath: trapAgyPath, version: '1.5.9', available: true },
      claude: { resolvedPath: '/usr/local/bin/claude', version: '2.1.345 (Claude Code)', available: true },
      gemini: { resolvedPath: '/usr/local/bin/gemini', version: '2.0.0', available: true }
    }
  }
  const rawLegacyOnDisk = JSON.stringify(cleanLegacyWithoutHidden, null, 2)
  fs.writeFileSync(CONFIG_PATH, rawLegacyOnDisk, 'utf-8')
  const mtimeBefore = fs.statSync(CONFIG_PATH).mtimeMs

  const openedLegacy = storageManager.getConfig()
  assert.ok(openedLegacy)
  assert.equal(openedLegacy.updatedAt, fixedTimestamp, 'updatedAt must remain untouched on legacy config without hiddenModels')
  assert.equal('hiddenModels' in openedLegacy, false, 'hiddenModels must remain omitted when absent on disk')
  assert.equal(
    fs.readFileSync(CONFIG_PATH, 'utf-8'),
    rawLegacyOnDisk,
    'getConfig() must not rewrite legacy config.json without hiddenModels'
  )
  assert.equal(fs.statSync(CONFIG_PATH).mtimeMs, mtimeBefore)

  const normalizedFromLegacy = storageManager.getModelsSettings()
  assert.deepEqual(normalizedFromLegacy, {
    enabledAgents: ['cursor', 'antigravity', 'claude'],
    agentPriority: [...DEFAULT_AGENT_PRIORITY],
    selectedModels: { cursor: 'cursor-fast', claude: 'claude-opus-5-5' },
    hiddenModels: {},
    providerSecretRefs: {}
  })
  assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), rawLegacyOnDisk)

  // 2b. config.json legado contendo entrada aposentada (kimika) em vários campos é higienizado atomicamente preservando claude
  const legacyWithRetiredKimika = {
    ...cleanLegacyWithoutHidden,
    selectedAgentId: RETIRED_KIMIKA_AGENT_ID,
    enabledAgents: [RETIRED_KIMIKA_AGENT_ID, 'cursor', 'claude'],
    agentPriority: [RETIRED_KIMIKA_AGENT_ID, 'cursor', 'codex', 'antigravity', 'gemini'],
    selectedModels: {
      [RETIRED_KIMIKA_AGENT_ID]: 'kimi-k2',
      claude: 'claude-opus-5-5'
    },
    hiddenModels: {
      [RETIRED_KIMIKA_AGENT_ID]: ['kimi-k1'],
      codex: ['o1-mini']
    },
    detectedAgents: {
      ...cleanLegacyWithoutHidden.detectedAgents,
      [RETIRED_KIMIKA_AGENT_ID]: { resolvedPath: '/usr/local/bin/kimi', version: '0.9.0', available: true }
    }
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(legacyWithRetiredKimika, null, 2), 'utf-8')
  const cleanedRetired = storageManager.getConfig()
  assert.ok(cleanedRetired)
  assert.equal(cleanedRetired.selectedAgentId, 'cursor')
  assert.deepEqual(cleanedRetired.enabledAgents, ['cursor', 'claude'])
  assert.deepEqual(cleanedRetired.agentPriority, ['cursor', 'codex', 'antigravity', 'gemini', 'claude'])
  assert.deepEqual(cleanedRetired.selectedModels, { claude: 'claude-opus-5-5' })
  assert.deepEqual(cleanedRetired.hiddenModels, { codex: ['o1-mini'] })
  assert.equal(RETIRED_KIMIKA_AGENT_ID in cleanedRetired.detectedAgents, false)
  assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false)
  const diskCleaned = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
  assert.equal(RETIRED_KIMIKA_AGENT_ID in (diskCleaned.hiddenModels || {}), false)
  assert.equal(RETIRED_KIMIKA_AGENT_ID in (diskCleaned.selectedModels || {}), false)
  assert.equal(RETIRED_KIMIKA_AGENT_ID in (diskCleaned.detectedAgents || {}), false)
  assert.deepEqual(diskCleaned.hiddenModels, { codex: ['o1-mini'] })

  // Restaura estado base limpo sem hiddenModels para os testes seguintes
  fs.writeFileSync(CONFIG_PATH, rawLegacyOnDisk, 'utf-8')

  // 3. Cache frio (sem models-cache.json): aceita modelo customizado sem invocar CLIs nem criar models-cache.json
  assert.equal(fs.existsSync(MODELS_CACHE_PATH), false)
  const coldUpdated = await storageManager.updateModelsSettings({
    selectedModels: {
      antigravity: 'custom-cold-model',
      claude: 'claude-cold-model'
    }
  })
  assert.deepEqual(coldUpdated.selectedModels, {
    cursor: 'cursor-fast', // preservado do estado anterior (merge parcial)
    antigravity: 'custom-cold-model',
    claude: 'claude-cold-model'
  })
  assert.equal(fs.existsSync(MODELS_CACHE_PATH), false, 'Cold updateModelsSettings must not create models-cache.json')
  assert.equal(fs.existsSync(forbiddenSpawnLog), false, 'Cold updateModelsSettings must never spawn <cli> models')
  assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false, 'No residual .tmp file after atomic save')

  // Entradas de cache com source 'none' / 'error' / models: [] também aceitam sem spawnar subprocessos
  writeJsonAtomic(MODELS_CACHE_PATH, {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: {
      antigravity: {
        agentId: 'antigravity',
        fetchedAt: new Date().toISOString(),
        source: 'error',
        models: [],
        error: 'timeout'
      },
      gemini: {
        agentId: 'gemini',
        fetchedAt: new Date().toISOString(),
        source: 'none',
        models: []
      }
    }
  })
  const errorCacheUpdated = await storageManager.updateModelsSettings({
    selectedModels: {
      antigravity: 'agy-while-cache-error',
      gemini: 'gemini-2.5-pro'
    }
  })
  assert.equal(errorCacheUpdated.selectedModels.antigravity, 'agy-while-cache-error')
  assert.equal(errorCacheUpdated.selectedModels.gemini, 'gemini-2.5-pro')
  assert.equal(fs.existsSync(forbiddenSpawnLog), false)

  // 4. Cache populado (models-cache.json com source 'cli', 'codex-cache' e 'claude-cache'): valida existência estritamente
  writeJsonAtomic(MODELS_CACHE_PATH, {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: {
      antigravity: {
        agentId: 'antigravity',
        fetchedAt: new Date().toISOString(),
        source: 'cli',
        models: [
          { id: 'agy-alpha', label: 'Agy Alpha' },
          { id: 'agy-beta', label: 'Agy Beta' }
        ]
      },
      codex: {
        agentId: 'codex',
        fetchedAt: new Date().toISOString(),
        source: 'codex-cache',
        models: [
          { id: 'o3', label: 'o3' },
          { id: 'o4-mini', label: 'o4-mini' }
        ]
      },
      claude: {
        agentId: 'claude',
        fetchedAt: new Date().toISOString(),
        source: 'claude-cache',
        models: [
          { id: 'claude-opus-5-5', label: 'Opus 5.5' },
          { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }
        ]
      }
    }
  })

  // Modelo válido no cache é aceito; '' (Padrão da CLI) também é aceito mesmo com cache populado
  const warmValid = await storageManager.updateModelsSettings({
    selectedModels: {
      antigravity: 'agy-beta',
      codex: 'o4-mini',
      claude: 'claude-opus-5-5'
    }
  })
  assert.equal(warmValid.selectedModels.antigravity, 'agy-beta')
  assert.equal(warmValid.selectedModels.codex, 'o4-mini')
  assert.equal(warmValid.selectedModels.claude, 'claude-opus-5-5')

  const warmClearedToDefault = await storageManager.updateModelsSettings({
    selectedModels: {
      antigravity: '',
      claude: ''
    }
  })
  assert.equal(warmClearedToDefault.selectedModels.antigravity, '')
  assert.equal(warmClearedToDefault.selectedModels.claude, '')
  assert.equal(warmClearedToDefault.selectedModels.codex, 'o4-mini')
  assert.equal(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')).selectedModels.antigravity, '')
  assert.equal(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')).selectedModels.claude, '')

  // Modelo ausente no cache populado é rejeitado sem tocar em config.json
  const snapshotBeforeInvalidModel = fs.readFileSync(CONFIG_PATH, 'utf-8')
  await assert.rejects(
    () =>
      storageManager.updateModelsSettings({
        selectedModels: { antigravity: 'agy-non-existent' }
      }),
    /Modelo indisponível: agy-non-existent/
  )
  await assert.rejects(
    () =>
      storageManager.updateModelsSettings({
        selectedModels: { codex: 'gpt-missing' }
      }),
    /Modelo indisponível: gpt-missing/
  )
  await assert.rejects(
    () =>
      storageManager.updateModelsSettings({
        selectedModels: { claude: 'claude-non-existent' }
      }),
    /Modelo indisponível: claude-non-existent/
  )
  assert.equal(
    fs.readFileSync(CONFIG_PATH, 'utf-8'),
    snapshotBeforeInvalidModel,
    'Rejected model against warm cache must leave config.json byte-for-byte identical'
  )
  assert.equal(fs.existsSync(forbiddenSpawnLog), false)

  // 5. Merge parcial e limpeza de hiddenModels (incluindo ocultar modelo atualmente selecionado)
  const hiddenMerged1 = await storageManager.updateModelsSettings({
    hiddenModels: {
      codex: ['o3', 'o4-mini', 'o3'], // o4-mini está selecionado e pode ser ocultado no seletor
      claude: ['claude-sonnet-5-5']
    }
  })
  assert.deepEqual(hiddenMerged1.hiddenModels, {
    codex: ['o3', 'o4-mini'],
    claude: ['claude-sonnet-5-5']
  })
  assert.equal(hiddenMerged1.selectedModels.codex, 'o4-mini')

  const hiddenMerged2 = await storageManager.updateModelsSettings({
    hiddenModels: {
      gemini: ['gemini-1.5-flash']
    }
  })
  assert.deepEqual(hiddenMerged2.hiddenModels, {
    codex: ['o3', 'o4-mini'],
    claude: ['claude-sonnet-5-5'],
    gemini: ['gemini-1.5-flash']
  })

  // Limpar apenas codex com [] remove a chave codex e preserva claude e gemini
  const hiddenClearedCodex = await storageManager.updateModelsSettings({
    hiddenModels: {
      codex: []
    }
  })
  assert.deepEqual(hiddenClearedCodex.hiddenModels, {
    claude: ['claude-sonnet-5-5'],
    gemini: ['gemini-1.5-flash']
  })
  assert.equal('codex' in hiddenClearedCodex.hiddenModels, false)

  // Limpar todos os restantes remove hiddenModels do config.json no disco
  const hiddenClearedAll = await storageManager.updateModelsSettings({
    hiddenModels: {
      claude: [],
      gemini: []
    }
  })
  assert.deepEqual(hiddenClearedAll.hiddenModels, {})
  assert.equal('hiddenModels' in JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')), false)

  // Restaurar um hiddenModels para testar preservação posterior
  await storageManager.updateModelsSettings({
    hiddenModels: { claude: ['claude-sonnet-5-5'] }
  })

  // 6. Reconciliação de selectedAgentId quando desabilitado preservando routingMode
  storageManager.updateRouting('MANUAL', 'cursor')
  await storageManager.updateModelsSettings({
    agentPriority: ['claude', 'gemini', 'antigravity', 'codex', 'cursor']
  })
  assert.equal(storageManager.getConfig()?.routingMode, 'MANUAL')
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'cursor')

  // Desabilitar 'cursor' reconcilia selectedAgentId para 'claude' (maior prioridade habilitado e disponível) mantendo MANUAL
  await storageManager.updateModelsSettings({
    enabledAgents: ['gemini', 'claude']
  })
  const afterDisableSelected = storageManager.getConfig()!
  assert.equal(afterDisableSelected.routingMode, 'MANUAL', 'routingMode must never be changed by updateModelsSettings')
  assert.equal(afterDisableSelected.selectedAgentId, 'claude', 'selectedAgentId must reconcile via resolveFallbackAgentId')
  assert.deepEqual(afterDisableSelected.enabledAgents, ['gemini', 'claude'])

  // Quando enabledAgents fica vazio ([]), selectedAgentId e routingMode permanecem intactos
  await storageManager.updateModelsSettings({
    enabledAgents: []
  })
  const afterEmptyEnabled = storageManager.getConfig()!
  assert.equal(afterEmptyEnabled.routingMode, 'MANUAL')
  assert.equal(afterEmptyEnabled.selectedAgentId, 'claude')
  assert.deepEqual(afterEmptyEnabled.enabledAgents, [])

  // 7. Inalterabilidade byte-a-byte de config.json em patches rejeitados
  const byteSnapshot = fs.readFileSync(CONFIG_PATH, 'utf-8')
  const rejectedPatches: unknown[] = [
    null,
    [],
    { unknownTopKey: 1 },
    JSON.parse('{"__proto__":{"polluted":true}}'),
    { enabledAgents: [RETIRED_KIMIKA_AGENT_ID] },
    { agentPriority: [RETIRED_KIMIKA_AGENT_ID] },
    { selectedModels: { [RETIRED_KIMIKA_AGENT_ID]: 'kimi-k2' } },
    { hiddenModels: { [RETIRED_KIMIKA_AGENT_ID]: ['kimi-k2'] } },
    { agentPriority: ['cursor', 'cursor'] },
    { selectedModels: { codex: '   ' } },
    { hiddenModels: { codex: [''] } }
  ]

  for (const bad of rejectedPatches) {
    await assert.rejects(() => storageManager.updateModelsSettings(bad))
  }
  // Valida que rejeição de kimika lança exatamente RETIRED_KIMIKA_ERROR_MESSAGE
  await assert.rejects(
    () => storageManager.updateModelsSettings({ enabledAgents: [RETIRED_KIMIKA_AGENT_ID] }),
    (err: unknown) => err instanceof Error && err.message === RETIRED_KIMIKA_ERROR_MESSAGE
  )
  assert.equal(
    fs.readFileSync(CONFIG_PATH, 'utf-8'),
    byteSnapshot,
    'All rejected patches must keep config.json byte-for-byte unchanged'
  )
  assert.equal(fs.existsSync(\`\${CONFIG_PATH}.tmp\`), false)

  // 8. initializeSetup preserva selectedModels e hiddenModels existentes
  const beforeSetupModels = storageManager.getModelsSettings()
  assert.ok(Object.keys(beforeSetupModels.selectedModels).length > 0)
  assert.deepEqual(beforeSetupModels.hiddenModels, { claude: ['claude-sonnet-5-5'] })

  const reinit = storageManager.initializeSetup(
    ['cursor', 'claude'],
    [
      {
        id: 'cursor',
        name: 'Cursor Agent',
        command: 'cursor-agent',
        description: 'Cursor CLI',
        resolvedPath: '/usr/local/bin/cursor-agent',
        version: '1.0.0',
        available: true,
        enabled: true,
        quotaStatus: 'ready'
      },
      {
        id: 'claude',
        name: 'Claude Code',
        command: 'claude',
        description: 'Claude Code CLI',
        resolvedPath: '/usr/local/bin/claude',
        version: '2.1.345 (Claude Code)',
        available: true,
        enabled: true,
        quotaStatus: 'ready'
      }
    ],
    tmpHome
  )

  assert.deepEqual(reinit.selectedModels, beforeSetupModels.selectedModels)
  assert.deepEqual(reinit.hiddenModels, beforeSetupModels.hiddenModels)
  const diskAfterReinit = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
  assert.deepEqual(diskAfterReinit.selectedModels, beforeSetupModels.selectedModels)
  assert.deepEqual(diskAfterReinit.hiddenModels, beforeSetupModels.hiddenModels)
  assert.equal(RETIRED_KIMIKA_AGENT_ID in (diskAfterReinit.selectedModels || {}), false)
  assert.equal(RETIRED_KIMIKA_AGENT_ID in (diskAfterReinit.hiddenModels || {}), false)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('modelsSettingsUtils: monograms, version/detail formatting, pill states, provider rows, default model select, available models search & patch/queue helpers', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-models-settings-utils-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  PROVIDER_CLI_META,
  DEFAULT_AGENT_PRIORITY,
  hasAnyAvailableProvider,
  formatProviderVersion,
  formatProviderDetail,
  getProviderPillState,
  buildProviderRows,
  buildDefaultModelSelectOptions,
  selectDefaultModelPatch,
  toggleModelVisibilityPatch,
  toggleAgentEnabledPatch,
  reorderAutoQueue,
  buildAvailableModelsList,
  filterAvailableModels
} from '${relFrom(tmpRoot, 'src/renderer/src/components/settings/modelsSettingsUtils')}'
import type { AgentInfo, CliModelsCacheMap } from '${relFrom(tmpRoot, 'src/renderer/src/types')}'

// 1. Monograms & canonical priority (no retired provider)
assert.deepEqual(DEFAULT_AGENT_PRIORITY, ['cursor', 'codex', 'antigravity', 'gemini', 'claude'])
assert.equal((DEFAULT_AGENT_PRIORITY as readonly string[]).includes('kimika'), false)
assert.equal('kimika' in PROVIDER_CLI_META, false)
assert.equal(PROVIDER_CLI_META.cursor.monogram, 'CU')
assert.equal(PROVIDER_CLI_META.codex.monogram, 'CX')
assert.equal(PROVIDER_CLI_META.antigravity.monogram, 'AG')
assert.equal(PROVIDER_CLI_META.gemini.monogram, 'GE')
assert.equal(PROVIDER_CLI_META.claude.monogram, 'CL')
assert.equal(PROVIDER_CLI_META.claude.defaultName, 'Claude Code')
assert.equal(PROVIDER_CLI_META.claude.defaultCommand, 'claude')

// 2. hasAnyAvailableProvider
assert.equal(hasAnyAvailableProvider([]), false)
assert.equal(
  hasAnyAvailableProvider([{ available: false }, { available: false }]),
  false
)
assert.equal(
  hasAnyAvailableProvider([{ available: false }, { available: true }]),
  true
)

// 3. formatProviderVersion & formatProviderDetail
assert.equal(formatProviderVersion('1.5.9'), 'v1.5.9')
assert.equal(formatProviderVersion('v2.0.0'), 'v2.0.0')
assert.equal(formatProviderVersion('V2.1.0'), 'v2.1.0')
assert.equal(formatProviderVersion('  vv3.0.1  '), 'v3.0.1')
assert.equal(formatProviderVersion(null), null)
assert.equal(formatProviderVersion(undefined), null)
assert.equal(formatProviderVersion(''), null)
assert.equal(formatProviderVersion('   '), null)
assert.equal(formatProviderVersion('v'), null)

assert.equal(
  formatProviderDetail({
    available: false,
    resolvedPath: '/usr/bin/codex',
    version: '1.0.0',
    modelCount: 2
  }),
  'Não encontrado no $PATH'
)
assert.equal(
  formatProviderDetail({
    available: true,
    resolvedPath: '/usr/local/bin/agy',
    version: '1.5.9',
    modelCount: 0
  }),
  '/usr/local/bin/agy · v1.5.9 · 0 modelos'
)
assert.equal(
  formatProviderDetail({
    available: true,
    resolvedPath: '/usr/local/bin/agy',
    version: 'v1.5.9',
    modelCount: 1
  }),
  '/usr/local/bin/agy · v1.5.9 · 1 modelo'
)
assert.equal(
  formatProviderDetail({
    available: true,
    resolvedPath: '/usr/local/bin/claude',
    version: null,
    modelCount: 2
  }),
  '/usr/local/bin/claude · 2 modelos'
)
assert.equal(
  formatProviderDetail({
    available: true,
    resolvedPath: null,
    version: '2.1.345 (Claude Code)',
    modelCount: 3
  }),
  'v2.1.345 (Claude Code) · 3 modelos'
)

// 4. getProviderPillState
assert.deepEqual(getProviderPillState('exhausted', false, true), {
  kind: 'testing',
  label: 'Testando…'
})
assert.deepEqual(getProviderPillState('exhausted', false, false), {
  kind: 'unavailable',
  label: 'Não encontrado'
})
assert.deepEqual(getProviderPillState('unavailable', true, false), {
  kind: 'unavailable',
  label: 'Não encontrado'
})
assert.deepEqual(getProviderPillState('exhausted', true, false), {
  kind: 'exhausted',
  label: 'Esgotado'
})
assert.deepEqual(getProviderPillState('ready', true, false), {
  kind: 'connected',
  label: 'Conectado'
})
assert.deepEqual(getProviderPillState('running', true, false), {
  kind: 'connected',
  label: 'Conectado'
})

// 5. buildProviderRows
const sampleAgents: AgentInfo[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'claude',
    resolvedPath: '/home/u/.local/bin/claude',
    available: true,
    version: '2.1.345 (Claude Code)',
    description: 'Claude Code',
    enabled: true,
    quotaStatus: 'exhausted'
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    command: 'codex',
    resolvedPath: '/usr/local/bin/codex',
    available: true,
    version: 'v0.2.0',
    description: 'Codex',
    enabled: true,
    quotaStatus: 'ready'
  },
  {
    id: 'cursor',
    name: 'Cursor Agent',
    command: 'cursor-agent',
    resolvedPath: null,
    available: false,
    version: null,
    description: 'Cursor',
    enabled: false,
    quotaStatus: 'unavailable'
  }
]

const sampleCache: CliModelsCacheMap = {
  codex: {
    agentId: 'codex',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    source: 'codex-cache',
    models: [
      { id: 'default', label: 'Ignored Default' },
      { id: 'o3', label: 'OpenAI o3' },
      { id: 'o4-mini', label: 'o4 mini', isDefault: true }
    ]
  },
  claude: {
    agentId: 'claude',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    source: 'claude-cache',
    models: [
      { id: 'claude-opus-5-5', label: 'Opus 5.5 Rápido' },
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }
    ]
  }
}

const rows = buildProviderRows(sampleAgents, sampleCache, ['cursor', 'codex'])
assert.deepEqual(
  rows.map((r) => r.id),
  ['cursor', 'codex', 'antigravity', 'gemini', 'claude']
)
assert.equal(rows[0].monogram, 'CU')
assert.equal(rows[0].enabled, false, 'Unavailable cursor cannot remain enabled')
assert.equal(rows[1].monogram, 'CX')
assert.equal(rows[1].enabled, true)
assert.equal(rows[1].modelCount, 2, 'default entry must be excluded from modelCount')
assert.equal(rows[4].monogram, 'CL')
assert.equal(rows[4].quotaStatus, 'exhausted')
assert.equal(rows[4].enabled, false)
assert.equal(rows[4].modelCount, 2)

// 6. buildDefaultModelSelectOptions
const emptySelect = buildDefaultModelSelectOptions('gemini', sampleCache, '')
assert.deepEqual(emptySelect, { disabled: true, value: '', options: [] })

const codexSelectDefault = buildDefaultModelSelectOptions('codex', sampleCache, 'default')
assert.equal(codexSelectDefault.disabled, false)
assert.equal(codexSelectDefault.value, '')
assert.deepEqual(codexSelectDefault.options[0], { value: '', label: 'Padrão da CLI' })
assert.deepEqual(codexSelectDefault.options[1], {
  value: 'o3',
  label: 'OpenAI o3',
  description: 'o3',
  descriptionMono: true
})
assert.deepEqual(codexSelectDefault.options[2], {
  value: 'o4-mini',
  label: 'o4 mini',
  description: 'o4-mini',
  descriptionMono: true
})

const codexSelectCustom = buildDefaultModelSelectOptions('codex', sampleCache, '  gpt-5-preview  ')
assert.equal(codexSelectCustom.value, 'gpt-5-preview')
assert.deepEqual(codexSelectCustom.options[1], {
  value: 'gpt-5-preview',
  label: 'gpt-5-preview',
  description: 'gpt-5-preview',
  descriptionMono: true
})

const claudeSelect = buildDefaultModelSelectOptions('claude', sampleCache, 'claude-opus-5-5')
assert.equal(claudeSelect.disabled, false)
assert.equal(claudeSelect.value, 'claude-opus-5-5')
assert.equal(claudeSelect.options.length, 3)

// 7. buildAvailableModelsList & filterAvailableModels
const availItems = buildAvailableModelsList(sampleAgents, sampleCache, {
  selectedModels: { claude: 'claude-opus-5-5' },
  hiddenModels: {
    codex: ['o3', 'o4-mini'], // o4-mini has model.isDefault=true so isInSelector must stay true
    claude: ['claude-sonnet-5-5', 'claude-opus-5-5'] // claude-opus-5-5 is selectedDefault so isDefault=true & isInSelector=true
  }
})
assert.equal(availItems.length, 4)
const o3Item = availItems.find((i) => i.key === 'codex:o3')!
const o4Item = availItems.find((i) => i.key === 'codex:o4-mini')!
const claudeOpusItem = availItems.find((i) => i.key === 'claude:claude-opus-5-5')!
const claudeSonnetItem = availItems.find((i) => i.key === 'claude:claude-sonnet-5-5')!

assert.equal(o3Item.isDefault, false)
assert.equal(o3Item.isInSelector, false)
assert.equal(o4Item.isDefault, true)
assert.equal(o4Item.isInSelector, true, 'Model marked isDefault in cache cannot be hidden')
assert.equal(claudeOpusItem.isDefault, true)
assert.equal(claudeOpusItem.isInSelector, true, 'Model selected as default cannot be hidden')
assert.equal(claudeSonnetItem.isDefault, false)
assert.equal(claudeSonnetItem.isInSelector, false)

// filterAvailableModels: empty query, id, accent-insensitive label, CLI name/command, no match
assert.equal(filterAvailableModels(availItems, '   ').length, 4)
assert.deepEqual(
  filterAvailableModels(availItems, 'o4-mini').map((i) => i.key),
  ['codex:o4-mini']
)
assert.deepEqual(
  filterAvailableModels(availItems, 'RAPIDO').map((i) => i.key),
  ['claude:claude-opus-5-5']
)
assert.deepEqual(
  filterAvailableModels(availItems, 'OpenAI Codex').map((i) => i.key),
  ['codex:o3', 'codex:o4-mini']
)
assert.deepEqual(
  filterAvailableModels(availItems, 'claude').map((i) => i.key),
  ['claude:claude-opus-5-5', 'claude:claude-sonnet-5-5']
)
assert.deepEqual(
  filterAvailableModels(availItems, 'Claude Code').map((i) => i.key),
  ['claude:claude-opus-5-5', 'claude:claude-sonnet-5-5']
)
assert.deepEqual(filterAvailableModels(availItems, 'modelo-inexistente'), [])

// 8. selectDefaultModelPatch (including auto-unhide)
assert.deepEqual(selectDefaultModelPatch({ hiddenModels: { codex: ['o3'] } }, 'codex', 'default'), {
  selectedModels: { codex: '' }
})
assert.deepEqual(selectDefaultModelPatch({ hiddenModels: { codex: ['o3'] } }, 'codex', '   '), {
  selectedModels: { codex: '' }
})
assert.deepEqual(
  selectDefaultModelPatch({ hiddenModels: { codex: ['o3', 'o4-mini'] } }, 'codex', 'o3'),
  {
    selectedModels: { codex: 'o3' },
    hiddenModels: { codex: ['o4-mini'] }
  }
)
assert.deepEqual(
  selectDefaultModelPatch({ hiddenModels: { codex: ['o4-mini'] } }, 'codex', 'o3'),
  {
    selectedModels: { codex: 'o3' }
  }
)

// 9. toggleModelVisibilityPatch
assert.deepEqual(
  toggleModelVisibilityPatch({ codex: ['o3', '  o3  ', ''] }, 'codex', 'o4-mini', false),
  { hiddenModels: { codex: ['o3', 'o4-mini'] } }
)
assert.deepEqual(
  toggleModelVisibilityPatch({ codex: ['o3', 'o4-mini'] }, 'codex', 'o3', true),
  { hiddenModels: { codex: ['o4-mini'] } }
)

// 10. toggleAgentEnabledPatch
assert.deepEqual(toggleAgentEnabledPatch(['cursor', 'codex', 'cursor'], 'codex', false), {
  enabledAgents: ['cursor']
})
assert.deepEqual(toggleAgentEnabledPatch(['cursor'], 'claude', true), {
  enabledAgents: ['cursor', 'claude']
})

// 11. reorderAutoQueue
assert.deepEqual(
  reorderAutoQueue(['cursor', 'codex'], 'claude', 'cursor'),
  ['claude', 'cursor', 'codex', 'antigravity', 'gemini']
)
assert.deepEqual(
  reorderAutoQueue(['cursor', 'codex', 'antigravity', 'gemini', 'claude'], 'codex', 'codex'),
  ['cursor', 'codex', 'antigravity', 'gemini', 'claude']
)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('getVisibleModelsForProvider & resolveModelOption: hides hiddenModels while preserving default, isDefault and current selectedModelId (incl. claude-cache)', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-visible-models-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_MODEL_OPTION,
  getVisibleModelsForProvider,
  isModelAvailableInCache,
  resolveModelOption
} from '${relFrom(tmpRoot, 'src/renderer/src/constants/models')}'
import type { CliModelsCacheMap } from '${relFrom(tmpRoot, 'src/renderer/src/types')}'

const cache: CliModelsCacheMap = {
  codex: {
    agentId: 'codex',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    source: 'codex-cache',
    models: [
      { id: 'o3', label: 'OpenAI o3' },
      { id: 'o4-mini', label: 'o4-mini (CLI Default)', isDefault: true },
      { id: 'gpt-4.1', label: 'GPT-4.1 Custom' }
    ]
  },
  claude: {
    agentId: 'claude',
    fetchedAt: '2026-01-01T00:00:00.000Z',
    source: 'claude-cache',
    models: [
      { id: 'claude-opus-5-5', label: 'Opus 5.5' },
      { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
      { id: 'claude-haiku-5-5', label: 'Haiku 5.5' }
    ]
  }
}

// 1. Without hiddenModelIds returns DEFAULT_MODEL_OPTION + all models
const allVisible = getVisibleModelsForProvider(cache, 'codex')
assert.deepEqual(
  allVisible.map((m) => m.id),
  ['default', 'o3', 'o4-mini', 'gpt-4.1']
)
assert.deepEqual(allVisible[0], DEFAULT_MODEL_OPTION)

// 2. Hides o3 and gpt-4.1, but NEVER hides 'default' or isDefault=true
const filtered = getVisibleModelsForProvider(cache, 'codex', {
  hiddenModelIds: ['default', 'o3', 'o4-mini', 'gpt-4.1']
})
assert.deepEqual(
  filtered.map((m) => m.id),
  ['default', 'o4-mini']
)

// 3. Never hides currently selectedModelId even when listed in hiddenModelIds
const withSelectedProtected = getVisibleModelsForProvider(cache, 'codex', {
  hiddenModelIds: ['  o3  ', 'gpt-4.1'],
  selectedModelId: 'gpt-4.1'
})
assert.deepEqual(
  withSelectedProtected.map((m) => m.id),
  ['default', 'o4-mini', 'gpt-4.1']
)

// 4. resolveModelOption still resolves label for a hidden model
const resolvedHidden = resolveModelOption(cache, 'codex', 'o3')
assert.equal(resolvedHidden.id, 'o3')
assert.equal(resolvedHidden.label, 'OpenAI o3')

// 5. claude-cache visibility & cache availability
const claudeVisible = getVisibleModelsForProvider(cache, 'claude', {
  hiddenModelIds: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
  selectedModelId: 'claude-sonnet-5-5'
})
assert.deepEqual(
  claudeVisible.map((m) => m.id),
  ['default', 'claude-opus-5-5', 'claude-sonnet-5-5']
)
assert.equal(isModelAvailableInCache(cache, 'claude', 'claude-opus-5-5'), true)
assert.equal(isModelAvailableInCache(cache, 'claude', 'claude-missing'), false)
assert.equal(isModelAvailableInCache(cache, 'claude', 'default'), true)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('StorageManager.updateModelsSettings: AUTO vs MANUAL selectedAgentId reconciliation when agentPriority or enabledAgents changes', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-models-auto-reconcile-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import { storageManager } from '${relFrom(tmpRoot, 'src/main/storage')}'
import type { AgentInfo } from '${relFrom(tmpRoot, 'src/renderer/src/types')}'

const tmpHome = ${JSON.stringify(tmpHome)}

async function run() {
  const scanned: AgentInfo[] = [
    {
      id: 'cursor',
      name: 'Cursor Agent',
      command: 'cursor-agent',
      resolvedPath: '/usr/local/bin/cursor-agent',
      available: true,
      version: '1.0.0',
      description: 'Cursor',
      enabled: true,
      quotaStatus: 'ready'
    },
    {
      id: 'codex',
      name: 'OpenAI Codex CLI',
      command: 'codex',
      resolvedPath: '/usr/local/bin/codex',
      available: true,
      version: '0.2.0',
      description: 'Codex',
      enabled: true,
      quotaStatus: 'ready'
    },
    {
      id: 'claude',
      name: 'Claude Code',
      command: 'claude',
      resolvedPath: '/usr/local/bin/claude',
      available: true,
      version: '2.1.345 (Claude Code)',
      description: 'Claude Code',
      enabled: true,
      quotaStatus: 'ready'
    }
  ]

  const init = storageManager.initializeSetup(['cursor', 'codex', 'claude'], scanned, tmpHome)
  assert.equal(init.routingMode, 'AUTO')
  assert.equal(init.selectedAgentId, 'cursor')

  // 1. AUTO + reorder agentPriority -> selectedAgentId reconciles to new top enabled/available CLI
  await storageManager.updateModelsSettings({
    agentPriority: ['claude', 'codex', 'cursor', 'antigravity', 'gemini']
  })
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'claude')

  // 2. AUTO + disable current top -> selectedAgentId reconciles to next enabled in priority
  await storageManager.updateModelsSettings({
    enabledAgents: ['cursor', 'codex']
  })
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'codex')

  // 3. AUTO + re-enable higher priority CLI -> selectedAgentId reconciles back to top of agentPriority
  await storageManager.updateModelsSettings({
    enabledAgents: ['cursor', 'codex', 'claude']
  })
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'claude')

  // 4. MANUAL + reorder agentPriority -> selectedAgentId remains unchanged
  storageManager.updateRouting('MANUAL', 'codex')
  await storageManager.updateModelsSettings({
    agentPriority: ['cursor', 'claude', 'codex', 'antigravity', 'gemini']
  })
  assert.equal(storageManager.getConfig()?.routingMode, 'MANUAL')
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'codex')

  // 5. AUTO + empty enabledAgents -> selectedAgentId remains intact
  storageManager.updateRouting('AUTO', 'codex')
  await storageManager.updateModelsSettings({
    enabledAgents: []
  })
  assert.equal(storageManager.getConfig()?.routingMode, 'AUTO')
  assert.equal(storageManager.getConfig()?.selectedAgentId, 'codex')
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('models-settings static audit: no "Em breve" in models section, exact SECTION_DESCRIPTIONS.models, Claude Code active, zero Kimika/Kimi/Moonshot references, and theme-token compliance', () => {
  const settingsDir = path.join(ROOT_DIR, 'src/renderer/src/components/settings')
  const modelsFiles = [
    path.join(settingsDir, 'ModelsSettings.tsx'),
    path.join(settingsDir, 'ProviderRow.tsx'),
    path.join(settingsDir, 'AutoQueue.tsx'),
    path.join(settingsDir, 'AvailableModels.tsx'),
    path.join(settingsDir, 'modelsSettingsUtils.ts')
  ]

  const expectedDescription = 'Quais CLIs os agentes usam, em que ordem e com qual modelo'

  const settingsViewSrc = fs.readFileSync(path.join(settingsDir, 'SettingsView.tsx'), 'utf-8')
  assert.ok(
    settingsViewSrc.includes(`models: '${expectedDescription}'`),
    'SettingsView SECTION_DESCRIPTIONS.models must match PRD exact string'
  )
  assert.ok(
    /activeSection\s*===\s*'models'\s*\?\s*\(\s*<ModelsSettings/.test(settingsViewSrc),
    'SettingsView must render <ModelsSettings /> when activeSection === "models"'
  )
  assert.equal(
    /kimika|kimi|moonshot/i.test(settingsViewSrc),
    false,
    'SettingsView.tsx must not mention Kimika, Kimi, or Moonshot'
  )

  const modelsSettingsSrc = fs.readFileSync(path.join(settingsDir, 'ModelsSettings.tsx'), 'utf-8')
  assert.ok(
    modelsSettingsSrc.includes('title="Modelos e provedores"'),
    'ModelsSettings must render SettingsHeader with title "Modelos e provedores"'
  )
  assert.ok(
    modelsSettingsSrc.includes(`description="${expectedDescription}"`),
    'ModelsSettings must render SettingsHeader with exact PRD description'
  )
  assert.equal(
    modelsSettingsSrc.includes('Em breve'),
    false,
    'ModelsSettings.tsx must not contain "Em breve"'
  )
  assert.ok(
    modelsSettingsSrc
      .replace(/\s+/g, ' ')
      .includes(
        'Instale o Codex, Cursor Agent, Antigravity, Gemini ou Claude Code e clique em Reconfigurar CLIs.'
      ),
    'ModelsSettings.tsx empty state must mention Claude Code exactly as specified in PRD'
  )

  for (const filePath of modelsFiles) {
    const content = fs.readFileSync(filePath, 'utf-8')
    const rel = path.relative(ROOT_DIR, filePath)
    assert.equal(
      /kimika|kimi|moonshot/i.test(content),
      false,
      `${rel} must not contain any mention of Kimika, Kimi, or Moonshot`
    )
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${rel} must not contain hardcoded hex colors`
    )
    assert.equal(
      /rgba\(\s*255\s*,\s*255\s*,\s*255/.test(content),
      false,
      `${rel} must not contain hardcoded rgba(255,255,255,...)`
    )
    assert.equal(
      content.includes('[color-scheme:dark]'),
      false,
      `${rel} must not contain [color-scheme:dark]`
    )
  }

  // Verify shared primitives & wiring contracts
  const toggleSrc = fs.readFileSync(path.join(settingsDir, 'Toggle.tsx'), 'utf-8')
  assert.ok(toggleSrc.includes('title?: string'), 'Toggle.tsx must accept optional title prop')

  const inlineSelectSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/renderer/src/components/shared/InlineSelect.tsx'),
    'utf-8'
  )
  assert.ok(
    inlineSelectSrc.includes('descriptionMono?: boolean'),
    'InlineSelect.tsx must accept optional descriptionMono prop'
  )

  const modalSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/renderer/src/components/ModelSelectorModal.tsx'),
    'utf-8'
  )
  assert.ok(
    modalSrc.includes('getVisibleModelsForProvider'),
    'ModelSelectorModal.tsx must use getVisibleModelsForProvider'
  )
  assert.ok(
    modalSrc.includes('hiddenModels'),
    'ModelSelectorModal.tsx must accept and apply hiddenModels'
  )

  const chatInputSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/renderer/src/components/ChatInput.tsx'),
    'utf-8'
  )
  assert.ok(chatInputSrc.includes('hiddenModels'), 'ChatInput.tsx must pass hiddenModels to modal')
})

test('normalizePermissionsSettings & validatePermissionsSettingsPatch: presets, custom detection, limits, control chars & forbidden keys', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-perm-shared-'))
  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_ALLOWED_COMMANDS,
  DEFAULT_BLOCKED_COMMANDS,
  DEFAULT_PERMISSIONS_SETTINGS,
  MAX_COMMAND_LIST_SIZE,
  MAX_COMMAND_PREFIX_LENGTH,
  PERMISSION_LEVEL_PRESETS,
  arePermissionsSettingsEqual,
  detectMatchingPresetLevel,
  findCoveringBlockedPrefix,
  matchesCommandPrefix,
  normalizePermissionsSettings,
  resolveEffectivePermissions,
  validatePermissionsSettingsPatch
} from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Defaults e presets
const fromUndefined = normalizePermissionsSettings(undefined)
assert.deepEqual(fromUndefined, DEFAULT_PERMISSIONS_SETTINGS)
assert.equal(fromUndefined.level, 'balanced')
assert.equal(fromUndefined.restrictToProject, true)
assert.deepEqual(fromUndefined.allowedCommands, [...DEFAULT_ALLOWED_COMMANDS])
assert.deepEqual(fromUndefined.blockedCommands, [...DEFAULT_BLOCKED_COMMANDS])

for (const preset of ['always-ask', 'balanced', 'automatic'] as const) {
  const norm = normalizePermissionsSettings({
    level: preset,
    actions: { ...PERMISSION_LEVEL_PRESETS[preset] }
  })
  assert.equal(norm.level, preset)
  assert.equal(detectMatchingPresetLevel(norm.actions), preset)
}

// 2. Transição automática para custom e volta para preset
const customNorm = normalizePermissionsSettings({
  level: 'balanced',
  actions: { ...PERMISSION_LEVEL_PRESETS.balanced, readFiles: 'ask' }
})
assert.equal(customNorm.level, 'custom')
assert.equal(detectMatchingPresetLevel(customNorm.actions), null)

const restoredNorm = normalizePermissionsSettings({
  level: 'custom',
  actions: { ...PERMISSION_LEVEL_PRESETS.balanced }
})
assert.equal(restoredNorm.level, 'balanced')

// 3. Normalização de espaços, limites (120 chars / 100 itens), controle e precedência blocked > allowed
const longCmd = 'a'.repeat(MAX_COMMAND_PREFIX_LENGTH + 1)
const manyCmds = Array.from({ length: MAX_COMMAND_LIST_SIZE + 5 }, (_, i) => \`cmd-\${i}\`)
const sanitized = normalizePermissionsSettings({
  allowedCommands: ['  git   status  ', 'bad\\ncmd', longCmd, 'sudo', 'LS', 'ls'],
  blockedCommands: ['sudo', 'rm -rf', ...manyCmds]
})
assert.equal(sanitized.blockedCommands.length, MAX_COMMAND_LIST_SIZE)
assert.equal(sanitized.allowedCommands.includes('sudo'), false, 'blockedCommands must prevail over allowedCommands')
assert.equal(sanitized.allowedCommands.includes('git status'), true)
assert.equal(sanitized.allowedCommands.includes('LS'), true, 'comparison must be case-sensitive')
assert.equal(sanitized.allowedCommands.includes('ls'), true)
assert.equal(sanitized.allowedCommands.some((c) => c.includes('\\n')), false)
assert.equal(arePermissionsSettingsEqual(sanitized, normalizePermissionsSettings(sanitized)), true)

// 4. validatePermissionsSettingsPatch: rejeições estritas
assert.throws(() => validatePermissionsSettingsPatch(null))
assert.throws(() => validatePermissionsSettingsPatch(JSON.parse('{"__proto__":{}}')))
assert.throws(() => validatePermissionsSettingsPatch({ constructor: {} }))
assert.throws(() => validatePermissionsSettingsPatch({ unknownKey: true }))
assert.throws(() => validatePermissionsSettingsPatch({ actions: { invalidAction: 'allow' } }))
assert.throws(() => validatePermissionsSettingsPatch({ actions: { readFiles: 'invalid' } }))
assert.throws(() => validatePermissionsSettingsPatch({ allowedCommands: ['echo\\nhello'] }))
assert.throws(() => validatePermissionsSettingsPatch({ allowedCommands: [longCmd] }))
assert.throws(() => validatePermissionsSettingsPatch({ allowedCommands: manyCmds }))

// Patch válido com interseção exata ou subprefixo: blockedCommands prevalece
const validPatch = validatePermissionsSettingsPatch({
  allowedCommands: ['npm test', 'rm -rf', 'sudo apt update', 'su', 'git'],
  blockedCommands: ['rm -rf', 'sudo', 'git push --force']
})
assert.deepEqual(validPatch.allowedCommands, ['npm test', 'su', 'git'])
assert.deepEqual(validPatch.blockedCommands, ['rm -rf', 'sudo', 'git push --force'])

// M1: helper de cobertura por fronteira de palavra + normalize + resolveEffectivePermissions sem agente
assert.equal(matchesCommandPrefix('sudo apt update', 'sudo'), true)
assert.equal(matchesCommandPrefix('sudo', 'sudo'), true)
assert.equal(matchesCommandPrefix('sudo', 'su'), false)
assert.equal(matchesCommandPrefix('git status', 'git'), true)
assert.equal(findCoveringBlockedPrefix('sudo apt update', ['su', 'sudo']), 'sudo')
assert.equal(findCoveringBlockedPrefix('sudo', ['su']), null)

const subprefixNorm = normalizePermissionsSettings({
  allowedCommands: ['sudo apt update', 'su', 'git', 'git status'],
  blockedCommands: ['sudo', 'git push --force']
})
assert.deepEqual(subprefixNorm.allowedCommands, ['su', 'git', 'git status'])
assert.deepEqual(subprefixNorm.blockedCommands, ['sudo', 'git push --force'])

const globalSubprefix = resolveEffectivePermissions(
  {
    ...DEFAULT_PERMISSIONS_SETTINGS,
    allowedCommands: ['sudo apt update', 'git status', 'su'],
    blockedCommands: ['sudo', 'git push --force']
  },
  null
)
assert.equal(globalSubprefix.source, 'global')
assert.deepEqual(globalSubprefix.allowedCommands, ['git status', 'su'])
`
  try {
    runTsDriver(tmpRoot, tmpRoot, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('StorageManager.getPermissionsSettings & updatePermissionsSettings: legacy idempotency, atomic persistence, conflict rejection & setup preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-perm-storage-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_GLOBAL_SHORTCUT,
  DEFAULT_PERMISSIONS_SETTINGS,
  PERMISSION_LEVEL_PRESETS
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import { DEFAULT_AGENT_PRIORITY } from '${relFrom(tmpRoot, 'src/shared/agents')}'
import { CONFIG_PATH, WINESS_DIR, storageManager } from '${relFrom(tmpRoot, 'src/main/storage')}'

const tmpHome = ${JSON.stringify(tmpHome)}

fs.mkdirSync(WINESS_DIR, { recursive: true })
const fixedTs = '2026-01-20T12:00:00.000Z'
const legacyConfig = {
  version: '1.0.0',
  createdAt: fixedTs,
  updatedAt: fixedTs,
  routingMode: 'AUTO',
  selectedAgentId: 'claude',
  enabledAgents: ['claude'],
  agentPriority: [...DEFAULT_AGENT_PRIORITY],
  workingDirectory: tmpHome,
  general: {
    language: 'pt-BR',
    defaultProjectsDir: tmpHome,
    openAtLogin: false,
    startMinimized: false,
    closeToTray: true,
    globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
    onOpen: 'resume',
    confirmQuitWithRunningAgents: true
  },
  appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
  detectedAgents: {}
}
const rawLegacy = JSON.stringify(legacyConfig, null, 2)
fs.writeFileSync(CONFIG_PATH, rawLegacy, 'utf-8')

// 1. Legacy config sem permissions: getConfig/getPermissionsSettings NÃO regrava nem muda updatedAt
const loaded = storageManager.getConfig()
assert.ok(loaded)
assert.equal(loaded.updatedAt, fixedTs)
assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), rawLegacy)
assert.deepEqual(storageManager.getPermissionsSettings(), DEFAULT_PERMISSIONS_SETTINGS)
assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), rawLegacy)

// 2. updatePermissionsSettings persiste atomicamente e aplica presets
const updatedAuto = storageManager.updatePermissionsSettings({ level: 'automatic' })
assert.equal(updatedAuto.level, 'automatic')
assert.deepEqual(updatedAuto.actions, PERMISSION_LEVEL_PRESETS.automatic)
assert.deepEqual(storageManager.getPermissionsSettings(), updatedAuto)

// 3. Conflito allowed vs blocked (exato e subprefixo) é rejeitado
assert.throws(
  () => storageManager.updatePermissionsSettings({ allowedCommands: ['npm test', 'sudo'] }),
  /bloqueados/i
)
assert.throws(
  () => storageManager.updatePermissionsSettings({ allowedCommands: ['npm test', 'sudo apt update'] }),
  /"sudo"/
)

// 4. Adicionar em blockedCommands remove atomicamente de allowedCommands (exato e subprefixo)
const moved = storageManager.updatePermissionsSettings({
  blockedCommands: [...updatedAuto.blockedCommands, 'npm test']
})
assert.equal(moved.blockedCommands.includes('npm test'), true)
assert.equal(moved.allowedCommands.includes('npm test'), false)

const movedSubprefix = storageManager.updatePermissionsSettings({
  blockedCommands: [...moved.blockedCommands, 'git']
})
assert.equal(movedSubprefix.blockedCommands.includes('git'), true)
assert.equal(movedSubprefix.allowedCommands.includes('git status'), false)

// 5. initializeSetup preserva config.permissions existente
const afterSetup = storageManager.initializeSetup(['claude'], [], tmpHome)
assert.deepEqual(afterSetup.permissions, movedSubprefix)
`
  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('permissionsUtils & resolveEffectivePermissions: UI chip helpers and global + agent override matrix with legacy mode/tools ceilings', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-perm-utils-'))
  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_PERMISSIONS_SETTINGS,
  PERMISSION_LEVEL_PRESETS,
  resolveEffectivePermissions
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import {
  applyActionSelectChange,
  applyAddAllowedCommand,
  applyAddBlockedCommand,
  applyPresetSelection,
  applyRemoveCommand,
  formatGlobalLevelSummary,
  validateCommandChipDraft
} from '${relFrom(tmpRoot, 'src/renderer/src/components/settings/permissionsUtils')}'
import {
  buildPermissionsPayload,
  readPermissionsDraft
} from '${relFrom(tmpRoot, 'src/renderer/src/components/agents/agentPermissionsDraft')}'

// 1. permissionsUtils
assert.deepEqual(validateCommandChipDraft('   ', []), { status: 'empty' })
assert.equal(validateCommandChipDraft('bad\\ncmd', []).status, 'invalid')
assert.equal(validateCommandChipDraft('ls', ['ls']).status, 'invalid')
assert.deepEqual(validateCommandChipDraft('  pnpm   test ', ['ls']), { status: 'valid', value: 'pnpm test' })

const afterCustom = applyActionSelectChange(DEFAULT_PERMISSIONS_SETTINGS, 'readFiles', 'ask')
assert.equal(afterCustom.level, 'custom')
assert.deepEqual(formatGlobalLevelSummary({ ...DEFAULT_PERMISSIONS_SETTINGS, level: 'custom' }), 'Personalizado')

const afterPreset = applyPresetSelection('automatic')
assert.equal(afterPreset.level, 'automatic')
assert.deepEqual(afterPreset.actions, PERMISSION_LEVEL_PRESETS.automatic)

const conflictAllowed = applyAddAllowedCommand(DEFAULT_PERMISSIONS_SETTINGS, 'sudo')
assert.equal(conflictAllowed.patch, null)
assert.ok(conflictAllowed.error)

const conflictSubprefix = applyAddAllowedCommand(DEFAULT_PERMISSIONS_SETTINGS, 'sudo apt update')
assert.equal(conflictSubprefix.patch, null)
assert.ok(conflictSubprefix.error)
assert.match(conflictSubprefix.error, /"sudo"/)

const allowedSu = applyAddAllowedCommand(DEFAULT_PERMISSIONS_SETTINGS, 'su')
assert.ok(allowedSu.patch)
assert.equal(allowedSu.patch.allowedCommands?.includes('su'), true)

const addedAllowed = applyAddAllowedCommand(DEFAULT_PERMISSIONS_SETTINGS, 'pnpm test')
assert.ok(addedAllowed.patch)
assert.equal(addedAllowed.patch.allowedCommands?.includes('pnpm test'), true)

const movedBlocked = applyAddBlockedCommand(DEFAULT_PERMISSIONS_SETTINGS, 'npm test')
assert.ok(movedBlocked.patch)
assert.ok(movedBlocked.notice)
assert.equal(movedBlocked.patch.blockedCommands?.includes('npm test'), true)
assert.equal(movedBlocked.patch.allowedCommands?.includes('npm test'), false)

const movedBlockedSubprefix = applyAddBlockedCommand(
  {
    ...DEFAULT_PERMISSIONS_SETTINGS,
    allowedCommands: ['git status', 'git log', 'ls']
  },
  'git'
)
assert.ok(movedBlockedSubprefix.patch)
assert.ok(movedBlockedSubprefix.notice)
assert.deepEqual(movedBlockedSubprefix.patch.allowedCommands, ['ls'])

const removedPatch = applyRemoveCommand(DEFAULT_PERMISSIONS_SETTINGS, 'neutral', 'ls')
assert.deepEqual(removedPatch.allowedCommands, ['git status', 'npm test'])

// 2. resolveEffectivePermissions matriz global ⊕ agente x mode/tools legados
const globalOnly = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, null)
assert.equal(globalOnly.source, 'global')
assert.deepEqual(globalOnly.actions, DEFAULT_PERMISSIONS_SETTINGS.actions)

const allTools = ['read_files', 'write_files', 'terminal', 'browser', 'git'] as const
const autoOverride = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: [...allTools],
  permissions: { level: 'automatic', restrictToProject: false }
})
assert.equal(autoOverride.source, 'agent')
assert.equal(autoOverride.level, 'automatic')
assert.equal(autoOverride.restrictToProject, false)

// mode: 'manual' força writeFiles/deleteFiles/executeCommands = 'deny' mesmo com override automatic
const manualCeiling = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'manual',
  tools: [...allTools],
  permissions: { level: 'automatic' }
})
assert.equal(manualCeiling.actions.writeFiles, 'deny')
assert.equal(manualCeiling.actions.deleteFiles, 'deny')
assert.equal(manualCeiling.actions.executeCommands, 'deny')
assert.equal(manualCeiling.actions.readFiles, 'allow')

// Cada ferramenta legada desmarcada impõe deny e bloqueio de git
const noRead = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['write_files', 'terminal', 'browser', 'git'],
  permissions: { level: 'automatic' }
})
assert.equal(noRead.actions.readFiles, 'deny')

const noWrite = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'terminal', 'browser', 'git'],
  permissions: { level: 'automatic' }
})
assert.equal(noWrite.actions.writeFiles, 'deny')
assert.equal(noWrite.actions.deleteFiles, 'deny')

const noTerminal = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'write_files', 'browser', 'git'],
  permissions: { level: 'automatic' }
})
assert.equal(noTerminal.actions.executeCommands, 'deny')

// M2(a): ausência de 'browser' NÃO bloqueia webAccess (segue global/override)
const noBrowser = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'write_files', 'terminal', 'git'],
  permissions: { level: 'automatic' }
})
assert.equal(noBrowser.actions.webAccess, 'allow')

const noBrowserDefaultAgent = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'write_files', 'terminal', 'git']
})
assert.equal(noBrowserDefaultAgent.actions.webAccess, 'allow')

// M2(b): mode 'auto' sem override promove ask -> allow nas 3 ações mutáveis sem tocar deny/outras ações/listas
const autoNoOverride = resolveEffectivePermissions(
  {
    ...DEFAULT_PERMISSIONS_SETTINGS,
    actions: {
      ...DEFAULT_PERMISSIONS_SETTINGS.actions,
      deleteFiles: 'deny',
      useVault: 'ask',
      usePlugins: 'ask'
    }
  },
  {
    mode: 'auto',
    tools: ['read_files', 'write_files', 'terminal', 'git'],
    permissions: null
  }
)
assert.equal(autoNoOverride.actions.writeFiles, 'allow')
assert.equal(autoNoOverride.actions.executeCommands, 'allow')
assert.equal(autoNoOverride.actions.deleteFiles, 'deny', 'must never promote deny to allow')
assert.equal(autoNoOverride.actions.useVault, 'ask', 'must not promote useVault')
assert.equal(autoNoOverride.actions.usePlugins, 'ask', 'must not promote usePlugins')
assert.deepEqual(autoNoOverride.blockedCommands, DEFAULT_PERMISSIONS_SETTINGS.blockedCommands)
assert.deepEqual(autoNoOverride.allowedCommands, DEFAULT_PERMISSIONS_SETTINGS.allowedCommands)

// Override explícito não sofre promoção automática
const autoWithBalancedOverride = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'write_files', 'terminal', 'git'],
  permissions: { level: 'balanced' }
})
assert.equal(autoWithBalancedOverride.actions.writeFiles, 'ask')
assert.equal(autoWithBalancedOverride.actions.executeCommands, 'ask')

const noGit = resolveEffectivePermissions(DEFAULT_PERMISSIONS_SETTINGS, {
  mode: 'auto',
  tools: ['read_files', 'write_files', 'terminal', 'browser'],
  permissions: { level: 'automatic' }
})
assert.equal(noGit.blockedCommands.includes('git'), true)
assert.equal(noGit.allowedCommands.includes('git status'), false)

// 3. B3: agentPermissionsDraft (ressincronização e preservação de listas em presets e custom)
const previousWithLists = {
  level: 'balanced' as const,
  allowedCommands: ['pnpm test'],
  blockedCommands: ['rm -rf']
}
const draftFromPrevious = readPermissionsDraft(previousWithLists)
assert.equal(draftFromPrevious.choice, 'balanced')
assert.deepEqual(buildPermissionsPayload(draftFromPrevious, previousWithLists), {
  level: 'balanced',
  allowedCommands: ['pnpm test'],
  blockedCommands: ['rm -rf']
})
assert.deepEqual(
  buildPermissionsPayload({ choice: 'automatic', actions: {}, restrict: '' }, previousWithLists),
  {
    level: 'automatic',
    allowedCommands: ['pnpm test'],
    blockedCommands: ['rm -rf']
  }
)
assert.deepEqual(
  buildPermissionsPayload(
    { choice: 'custom', actions: { writeFiles: 'allow' }, restrict: 'off' },
    previousWithLists
  ),
  {
    level: 'custom',
    actions: { writeFiles: 'allow' },
    restrictToProject: false,
    allowedCommands: ['pnpm test'],
    blockedCommands: ['rm -rf']
  }
)
assert.equal(buildPermissionsPayload({ choice: '', actions: {}, restrict: '' }, previousWithLists), null)
`
  try {
    runTsDriver(tmpRoot, tmpRoot, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('resolvePluginsForRun: filters MCP tools by usePlugins policy (allow, ask read-only, deny all)', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-perm-plugins-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DEFAULT_APPEARANCE_SETTINGS, DEFAULT_GLOBAL_SHORTCUT } from '${relFrom(tmpRoot, 'src/shared/settings')}'
import { DEFAULT_AGENT_PRIORITY } from '${relFrom(tmpRoot, 'src/shared/agents')}'
import { CONFIG_PATH, WINESS_DIR, storageManager } from '${relFrom(tmpRoot, 'src/main/storage')}'
import { pluginStorage } from '${relFrom(tmpRoot, 'src/main/plugins/storage')}'
import { resolvePluginsForRun } from '${relFrom(tmpRoot, 'src/main/plugins/resolver')}'

const tmpHome = ${JSON.stringify(tmpHome)}

fs.mkdirSync(WINESS_DIR, { recursive: true })
storageManager.saveConfig({
  version: '1.0.0',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  routingMode: 'AUTO',
  selectedAgentId: 'claude',
  enabledAgents: ['claude'],
  agentPriority: [...DEFAULT_AGENT_PRIORITY],
  workingDirectory: tmpHome,
  general: {
    language: 'pt-BR',
    defaultProjectsDir: tmpHome,
    openAtLogin: false,
    startMinimized: false,
    closeToTray: true,
    globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
    onOpen: 'resume',
    confirmQuitWithRunningAgents: true
  },
  appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
  detectedAgents: {}
})

const created = pluginStorage.createPlugin({
  name: 'Demo MCP',
  type: 'stdio',
  command: 'node',
  args: ['-e', '0'],
  availability: { scope: 'all' },
  enabled: true,
  tools: [
    { name: 'list_items', description: 'Read items', access: 'read', enabled: true },
    { name: 'create_item', description: 'Write item', access: 'write', enabled: true }
  ]
})

const ctx = {
  runToken: 'run-perm-1',
  source: 'chat' as const,
  createdAt: Date.now(),
  loggedSkippedPluginIds: new Set<string>()
}

// 1. allow -> read e write expostos
storageManager.updatePermissionsSettings({ actions: { usePlugins: 'allow' } })
const resAllow = resolvePluginsForRun(ctx)
assert.equal(resAllow.usePluginsPolicy, 'allow')
assert.deepEqual(resAllow.tools.map((t) => t.originalToolName), ['list_items', 'create_item'])
assert.equal(resAllow.blockedWriteToolNames.size, 0)

// 2. ask -> apenas tool.access === 'read'; write vai para blockedWriteToolNames
storageManager.updatePermissionsSettings({ actions: { usePlugins: 'ask' } })
const resAsk = resolvePluginsForRun(ctx)
assert.equal(resAsk.usePluginsPolicy, 'ask')
assert.deepEqual(resAsk.tools.map((t) => t.originalToolName), ['list_items'])
assert.equal(resAsk.blockedWriteToolNames.size, 1)

// 3. deny -> zero plugins e zero ferramentas
storageManager.updatePermissionsSettings({ actions: { usePlugins: 'deny' } })
const resDeny = resolvePluginsForRun(ctx)
assert.equal(resDeny.usePluginsPolicy, 'deny')
assert.equal(resDeny.allowedPlugins.length, 0)
assert.equal(resDeny.tools.length, 0)
`
  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('permissions-settings static audit: no "Em breve" in permissions, exact SECTION_DESCRIPTIONS.permissions, theme-token compliance & zero kimika', () => {
  const settingsDir = path.join(ROOT_DIR, 'src/renderer/src/components/settings')
  const settingsViewSrc = fs.readFileSync(path.join(settingsDir, 'SettingsView.tsx'), 'utf-8')
  const settingsUtilsSrc = fs.readFileSync(path.join(settingsDir, 'settingsUtils.ts'), 'utf-8')

  assert.ok(
    settingsViewSrc.includes(
      "permissions: 'O que os agentes podem fazer sozinhos ou com sua confirmação'"
    ),
    'SECTION_DESCRIPTIONS.permissions must match exact PRD string'
  )

  const permissionsBranchMatch = settingsViewSrc.match(
    /activeSection === 'permissions'\s*\?([\s\S]*?)\)\s*:\s*\(/
  )
  assert.ok(permissionsBranchMatch, 'SettingsView.tsx must have activeSection === "permissions" branch')
  assert.equal(
    permissionsBranchMatch[0].includes('Em breve'),
    false,
    'SettingsView.tsx permissions branch must not contain "Em breve"'
  )
  assert.ok(
    permissionsBranchMatch[0].includes('<PermissionsSettings'),
    'SettingsView.tsx must render <PermissionsSettings />'
  )

  const levelCardSrc = fs.readFileSync(path.join(settingsDir, 'PermissionLevelCard.tsx'), 'utf-8')
  const permSettingsSrc = fs.readFileSync(path.join(settingsDir, 'PermissionsSettings.tsx'), 'utf-8')
  assert.ok(levelCardSrc.includes('showIcon &&'), 'PermissionLevelCard must render Shield conditionally via showIcon')
  assert.ok(
    permSettingsSrc.includes("showIcon={card.value === 'always-ask'}"),
    'PermissionsSettings must pass showIcon only for always-ask'
  )

  const newFiles = [
    'src/renderer/src/components/settings/PermissionsSettings.tsx',
    'src/renderer/src/components/settings/PermissionLevelCard.tsx',
    'src/renderer/src/components/settings/PermissionSelect.tsx',
    'src/renderer/src/components/settings/CommandChips.tsx',
    'src/renderer/src/components/settings/permissionsUtils.ts'
  ]

  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8')
    assert.equal(
      /\b(kimika|kimi|moonshot)\b/i.test(content),
      false,
      `${rel} must not mention Kimika, Kimi, or Moonshot`
    )
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${rel} must not contain hardcoded hex colors`
    )
    assert.equal(
      /rgba\(\s*(255\s*,\s*255\s*,\s*255|229\s*,\s*72\s*,\s*77)/.test(content),
      false,
      `${rel} must not contain hardcoded rgba(255,255,255,...) or rgba(229,72,77,...)`
    )
    assert.equal(
      content.includes('[color-scheme:dark]'),
      false,
      `${rel} must not contain [color-scheme:dark]`
    )
  }
})

test('chat-settings: normalizeChatSettings, areChatSettingsEqual & validateChatSettingsPatch', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-chat-schema-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const settingsTs = relFrom(tmpRoot, 'src/shared/settings')

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_CHAT_SETTINGS,
  normalizeChatSettings,
  areChatSettingsEqual,
  validateChatSettingsPatch
} from '${settingsTs}'

// 1. Defaults match product decisions
assert.deepEqual(DEFAULT_CHAT_SETTINGS, {
  sendKey: 'enter',
  defaultMode: 'AUTO',
  manualAgentId: 'codex',
  manualModelId: '',
  contextMessages: 10,
  includeMemory: true,
  includeProjectSkills: true,
  showMessageTimestamps: true,
  wrapCodeBlocks: true,
  showProviderInResponses: true
})

assert.deepEqual(normalizeChatSettings(undefined), DEFAULT_CHAT_SETTINGS)
assert.deepEqual(normalizeChatSettings(null), DEFAULT_CHAT_SETTINGS)
assert.deepEqual(normalizeChatSettings('invalid'), DEFAULT_CHAT_SETTINGS)

// 2. Lenient normalization heals invalid fields without throwing
const healed = normalizeChatSettings({
  sendKey: 'ctrl-enter',
  defaultMode: 'INVALID',
  manualAgentId: 'kimika',
  manualModelId: '  gpt-5-codex  ',
  contextMessages: 999,
  includeMemory: 'yes',
  includeProjectSkills: false,
  showMessageTimestamps: 0,
  wrapCodeBlocks: false,
  showProviderInResponses: false
})
assert.deepEqual(healed, {
  sendKey: 'ctrl-enter',
  defaultMode: 'AUTO',
  manualAgentId: 'codex',
  manualModelId: 'gpt-5-codex',
  contextMessages: 10,
  includeMemory: true,
  includeProjectSkills: false,
  showMessageTimestamps: true,
  wrapCodeBlocks: false,
  showProviderInResponses: false
})

// 3. areChatSettingsEqual
assert.equal(areChatSettingsEqual(DEFAULT_CHAT_SETTINGS, DEFAULT_CHAT_SETTINGS), true)
assert.equal(areChatSettingsEqual({ ...DEFAULT_CHAT_SETTINGS, extra: 1 }, DEFAULT_CHAT_SETTINGS), false)
assert.equal(areChatSettingsEqual({ sendKey: 'enter' }, DEFAULT_CHAT_SETTINGS), false)

// 4. validateChatSettingsPatch accepts valid partial updates
const validPatch = validateChatSettingsPatch({
  sendKey: 'ctrl-enter',
  defaultMode: 'MANUAL',
  manualAgentId: 'claude',
  manualModelId: ' claude-sonnet-4-5 ',
  contextMessages: 20,
  includeMemory: false,
  includeProjectSkills: false,
  showMessageTimestamps: false,
  wrapCodeBlocks: false,
  showProviderInResponses: false
})
assert.deepEqual(validPatch, {
  sendKey: 'ctrl-enter',
  defaultMode: 'MANUAL',
  manualAgentId: 'claude',
  manualModelId: 'claude-sonnet-4-5',
  contextMessages: 20,
  includeMemory: false,
  includeProjectSkills: false,
  showMessageTimestamps: false,
  wrapCodeBlocks: false,
  showProviderInResponses: false
})

// 5. Strict rejections
assert.throws(() => validateChatSettingsPatch(null), /plain object/)
assert.throws(() => validateChatSettingsPatch([]), /plain object/)
assert.throws(() => validateChatSettingsPatch({ unknownKey: true }), /Unknown chat setting key/)
assert.throws(() => validateChatSettingsPatch(JSON.parse('{"__proto__":{}}')), /Unknown chat setting key/)
assert.throws(() => validateChatSettingsPatch({ constructor: {} }), /Unknown chat setting key/)
assert.throws(() => validateChatSettingsPatch({ prototype: {} }), /Unknown chat setting key/)
assert.throws(() => validateChatSettingsPatch({ sendKey: 'shift-enter' }), /sendKey/)
assert.throws(() => validateChatSettingsPatch({ defaultMode: 'HYBRID' }), /defaultMode/)
assert.throws(() => validateChatSettingsPatch({ manualAgentId: 'kimika' }), /Kimika/)
assert.throws(() => validateChatSettingsPatch({ manualAgentId: 'unknown' }), /manualAgentId/)
assert.throws(() => validateChatSettingsPatch({ contextMessages: 15 }), /contextMessages/)
assert.throws(() => validateChatSettingsPatch({ contextMessages: '10' }), /contextMessages/)
assert.throws(() => validateChatSettingsPatch({ includeMemory: 'true' }), /boolean/)
assert.throws(() => validateChatSettingsPatch({ includeProjectSkills: 1 }), /boolean/)
assert.throws(() => validateChatSettingsPatch({ manualModelId: 'line1\\nline2' }), /manualModelId/)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('chat-settings: StorageManager idempotent legacy read, atomic update & initializeSetup preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-chat-storage-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const storageTs = relFrom(tmpRoot, 'src/main/storage')

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { storageManager, CONFIG_PATH, WINESS_DIR } from '${storageTs}'
import { DEFAULT_APPEARANCE_SETTINGS, DEFAULT_GLOBAL_SHORTCUT } from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Legacy config without "chat" field: getChatSettings returns defaults WITHOUT rewriting config.json
storageManager.ensureDir()
const legacyConfig = {
  version: '1.0.0',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  routingMode: 'AUTO',
  selectedAgentId: 'codex',
  enabledAgents: ['codex'],
  agentPriority: ['cursor', 'codex', 'antigravity', 'gemini', 'claude'],
  workingDirectory: process.cwd(),
  general: {
    language: 'pt-BR',
    defaultProjectsDir: ${JSON.stringify(tmpHome)},
    openAtLogin: true,
    startMinimized: false,
    closeToTray: true,
    globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
    onOpen: 'resume',
    confirmQuitWithRunningAgents: true
  },
  appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
  detectedAgents: {}
}
fs.writeFileSync(CONFIG_PATH, JSON.stringify(legacyConfig, null, 2), 'utf-8')
const beforeRead = fs.readFileSync(CONFIG_PATH, 'utf-8')
const initialChat = storageManager.getChatSettings()
assert.equal(initialChat.includeProjectSkills, true)
assert.equal(initialChat.wrapCodeBlocks, true)
assert.equal(initialChat.contextMessages, 10)
const afterRead = fs.readFileSync(CONFIG_PATH, 'utf-8')
assert.equal(afterRead, beforeRead, 'Legacy config.json without chat must not be rewritten on read')

// 2. updateChatSettings persists atomically with no residual .tmp file
const updated = storageManager.updateChatSettings({
  sendKey: 'ctrl-enter',
  defaultMode: 'MANUAL',
  manualAgentId: 'claude',
  manualModelId: 'claude-sonnet-4-5',
  contextMessages: 20,
  includeMemory: false,
  includeProjectSkills: false,
  showMessageTimestamps: false,
  wrapCodeBlocks: false,
  showProviderInResponses: false
})
assert.equal(updated.sendKey, 'ctrl-enter')
assert.equal(updated.defaultMode, 'MANUAL')
assert.equal(updated.manualAgentId, 'claude')
assert.equal(updated.manualModelId, 'claude-sonnet-4-5')
assert.equal(updated.contextMessages, 20)
assert.equal(updated.includeMemory, false)
assert.equal(updated.includeProjectSkills, false)
assert.equal(updated.showMessageTimestamps, false)
assert.equal(updated.wrapCodeBlocks, false)
assert.equal(updated.showProviderInResponses, false)

const tmpFiles = fs.readdirSync(WINESS_DIR).filter((f) => f.endsWith('.tmp'))
assert.equal(tmpFiles.length, 0, 'No .tmp file should remain after updateChatSettings')

// 3. initializeSetup preserves existing config.chat
const reinit = storageManager.initializeSetup(['codex', 'claude'], [])
assert.deepEqual(reinit.chat, updated)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('chat-settings: chatSettingsUtils context summary, defaults check & safe manual fallback', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-chat-utils-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const utilsTs = relFrom(tmpRoot, 'src/renderer/src/components/settings/chatSettingsUtils')
  const settingsTs = relFrom(tmpRoot, 'src/shared/settings')

  const driverSource = `
import assert from 'node:assert/strict'
import type { AgentInfo, CliModelsCacheMap } from '${relFrom(tmpRoot, 'src/renderer/src/types')}'
import { DEFAULT_CHAT_SETTINGS } from '${settingsTs}'
import {
  formatChatContextSummary,
  isChatSettingsAtDefault,
  resolveManualAgentForNewChat,
  resolveManualModelForNewChat
} from '${utilsTs}'

assert.equal(
  formatChatContextSummary({ contextMessages: 5, includeMemory: false, includeProjectSkills: false }),
  'Contexto atual ≈ 5 mensagens'
)
assert.equal(
  formatChatContextSummary({ contextMessages: 10, includeMemory: true, includeProjectSkills: false }),
  'Contexto atual ≈ 10 mensagens + MEMORY.md'
)
assert.equal(
  formatChatContextSummary({ contextMessages: 20, includeMemory: false, includeProjectSkills: true }),
  'Contexto atual ≈ 20 mensagens + skills do projeto'
)
assert.equal(
  formatChatContextSummary({ contextMessages: 50, includeMemory: true, includeProjectSkills: true }),
  'Contexto atual ≈ 50 mensagens + MEMORY.md + skills do projeto'
)

assert.equal(isChatSettingsAtDefault(DEFAULT_CHAT_SETTINGS), true)
assert.equal(isChatSettingsAtDefault({ ...DEFAULT_CHAT_SETTINGS, sendKey: 'ctrl-enter' }), false)

const agents: AgentInfo[] = [
  { id: 'codex', name: 'OpenAI Codex CLI', command: 'codex', resolvedPath: null, available: false, version: null, description: '', enabled: true, quotaStatus: 'unavailable' },
  { id: 'claude', name: 'Claude Code', command: 'claude', resolvedPath: '/usr/bin/claude', available: true, version: '1.0', description: '', enabled: true, quotaStatus: 'ready' }
]
// Falls back to available+enabled claude when codex is unavailable
assert.equal(resolveManualAgentForNewChat({ manualAgentId: 'codex' }, agents, null), 'claude')

// Falls back to undefined when model is hidden or missing from non-empty cache
const cache: CliModelsCacheMap = {
  claude: {
    agentId: 'claude',
    source: 'cli',
    models: [{ id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' }],
    fetchedAt: '2026-01-01T00:00:00.000Z'
  }
}
assert.equal(
  resolveManualModelForNewChat('claude', { manualAgentId: 'claude', manualModelId: 'claude-sonnet-4-5' }, cache),
  'claude-sonnet-4-5'
)
assert.equal(
  resolveManualModelForNewChat('claude', { manualAgentId: 'claude', manualModelId: 'missing-model' }, cache),
  undefined
)
assert.equal(
  resolveManualModelForNewChat('claude', { manualAgentId: 'claude', manualModelId: 'claude-sonnet-4-5' }, cache, { claude: ['claude-sonnet-4-5'] }),
  undefined
)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('chat-settings static audit: no "Em breve" in chat, pt-BR copy, theme-token compliance & zero kimika', () => {
  const settingsDir = path.join(ROOT_DIR, 'src/renderer/src/components/settings')
  const settingsViewSrc = fs.readFileSync(path.join(settingsDir, 'SettingsView.tsx'), 'utf-8')
  const chatSettingsSrc = fs.readFileSync(path.join(settingsDir, 'ChatSettings.tsx'), 'utf-8')
  const chatPreviewSrc = fs.readFileSync(path.join(settingsDir, 'ChatPreview.tsx'), 'utf-8')

  assert.ok(
    settingsViewSrc.includes("chat: 'Preferências do compositor, histórico e exibição de respostas'"),
    'SECTION_DESCRIPTIONS.chat must match exact pt-BR string'
  )

  const chatBranchMatch = settingsViewSrc.match(/activeSection === 'chat'\s*\?([\s\S]*?)\)\s*:\s*\(/)
  assert.ok(chatBranchMatch, 'SettingsView.tsx must have activeSection === "chat" branch')
  assert.equal(
    chatBranchMatch[0].includes('Em breve'),
    false,
    'SettingsView.tsx chat branch must not contain "Em breve"'
  )
  assert.ok(
    chatBranchMatch[0].includes('<ChatSettings'),
    'SettingsView.tsx must render <ChatSettings />'
  )

  for (const text of [
    'Compositor',
    'Tecla de envio',
    'Modo padrão em novos chats',
    'Provider e modelo no modo Manual',
    'Contexto e histórico',
    'Mensagens enviadas como contexto',
    'Incluir MEMORY.md',
    'Incluir skills do projeto',
    'Exibição',
    'Mostrar horário nas mensagens',
    'Quebrar linhas longas em blocos de código',
    'Mostrar o provider em cada resposta',
    'Restaurar padrões'
  ]) {
    assert.ok(chatSettingsSrc.includes(text), `ChatSettings.tsx must include "${text}"`)
  }

  assert.ok(chatPreviewSrc.includes('Prévia'), 'ChatPreview.tsx must include "Prévia"')
  assert.equal(
    chatPreviewSrc.includes('gpt-5-codex'),
    false,
    'ChatPreview.tsx must NOT include "gpt-5-codex" (Decision 5)'
  )

  const newFiles = [
    'src/renderer/src/components/settings/ChatSettings.tsx',
    'src/renderer/src/components/settings/ChatPreview.tsx',
    'src/renderer/src/components/settings/chatSettingsUtils.ts'
  ]

  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8')
    assert.equal(
      /\b(kimika|kimi|moonshot)\b/i.test(content),
      false,
      `${rel} must not mention Kimika, Kimi, or Moonshot`
    )
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${rel} must not contain hardcoded hex colors`
    )
    assert.equal(
      /rgba\(\s*(255\s*,\s*255\s*,\s*255|229\s*,\s*72\s*,\s*77)/.test(content),
      false,
      `${rel} must not contain hardcoded rgba(255,255,255,...) or rgba(229,72,77,...)`
    )
    assert.equal(
      content.includes('[color-scheme:dark]'),
      false,
      `${rel} must not contain [color-scheme:dark]`
    )
  }
})

test('notifications-settings normalization, validation & equality (src/shared/settings.ts)', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-notif-schema-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const settingsTsPath = relFrom(tmpRoot, 'src/shared/settings')

  const driverSource = `
import assert from 'node:assert/strict'
import {
  DEFAULT_NOTIFICATIONS_SETTINGS,
  normalizeNotificationsSettings,
  areNotificationsSettingsEqual,
  isValidTimeHHMM,
  validateNotificationsSettingsPatch
} from '${settingsTsPath}'

// Defaults per Decision 1
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.enabled, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.onlyInBackground, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.sound, false)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.chatCompleted, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.chatMinDurationSec, 30)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.agentFinished, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.routineRan, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.routineFilter, 'failures-only')
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.cliError, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.kanbanDueReminder, true)
assert.equal(normalizeNotificationsSettings({}).kanbanDueReminder, true)
assert.equal(normalizeNotificationsSettings({ kanbanDueReminder: 'x' }).kanbanDueReminder, true)
assert.equal(normalizeNotificationsSettings({ kanbanDueReminder: false }).kanbanDueReminder, false)
assert.deepEqual(validateNotificationsSettingsPatch({ kanbanDueReminder: false }), {
  kanbanDueReminder: false
})
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.pauseMode, 'none')
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.pausedUntil, null)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursEnabled, false)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursStart, '22:00')
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.quietHoursEnd, '08:00')
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.showPreview, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.clickOpensTarget, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.unreadBadge, true)
assert.equal(DEFAULT_NOTIFICATIONS_SETTINGS.toastDuration, 'normal')

assert.deepEqual(normalizeNotificationsSettings(undefined), DEFAULT_NOTIFICATIONS_SETTINGS)
assert.deepEqual(normalizeNotificationsSettings(null), DEFAULT_NOTIFICATIONS_SETTINGS)
assert.deepEqual(normalizeNotificationsSettings('bad'), DEFAULT_NOTIFICATIONS_SETTINGS)

// Tolerant curing of invalid fields
const cured = normalizeNotificationsSettings({
  enabled: 'yes',
  chatMinDurationSec: 999,
  routineFilter: 'invalid',
  pauseMode: '1h',
  pausedUntil: null, // missing timestamp cures pauseMode to 'none'
  quietHoursStart: '25:99',
  quietHoursEnd: '07:30',
  toastDuration: 'forever',
  extraKey: 123
})
assert.equal(cured.enabled, true)
assert.equal(cured.chatMinDurationSec, 30)
assert.equal(cured.routineFilter, 'failures-only')
assert.equal(cured.pauseMode, 'none')
assert.equal(cured.pausedUntil, null)
assert.equal(cured.quietHoursStart, '22:00')
assert.equal(cured.quietHoursEnd, '07:30')
assert.equal(cured.toastDuration, 'normal')

assert.equal(areNotificationsSettingsEqual(DEFAULT_NOTIFICATIONS_SETTINGS, DEFAULT_NOTIFICATIONS_SETTINGS), true)
assert.equal(areNotificationsSettingsEqual({ ...DEFAULT_NOTIFICATIONS_SETTINGS, extra: 1 }, DEFAULT_NOTIFICATIONS_SETTINGS), false)

assert.equal(isValidTimeHHMM('00:00'), true)
assert.equal(isValidTimeHHMM('23:59'), true)
assert.equal(isValidTimeHHMM('24:00'), false)
assert.equal(isValidTimeHHMM('8:00'), false)
assert.equal(isValidTimeHHMM('12:60'), false)

// Strict patch validation
const validPatch = validateNotificationsSettingsPatch({
  enabled: false,
  chatMinDurationSec: 120,
  routineFilter: 'always',
  pauseMode: 'tomorrow',
  pausedUntil: '2026-12-15T08:00:00.000Z',
  quietHoursEnabled: true,
  quietHoursStart: '21:30',
  quietHoursEnd: '07:00',
  toastDuration: 'persistent'
})
assert.equal(validPatch.enabled, false)
assert.equal(validPatch.chatMinDurationSec, 120)
assert.equal(validPatch.toastDuration, 'persistent')

assert.throws(() => validateNotificationsSettingsPatch(null), /plain object/)
assert.throws(() => validateNotificationsSettingsPatch({ unknownKey: true }), /Unknown notifications setting key/)
assert.throws(() => validateNotificationsSettingsPatch(JSON.parse('{"__proto__": {"a": 1}}')), /Unknown notifications setting key/)
assert.throws(() => validateNotificationsSettingsPatch({ chatMinDurationSec: 5 }), /chatMinDurationSec/)
assert.throws(() => validateNotificationsSettingsPatch({ quietHoursStart: '99:00' }), /HH:mm/)
assert.throws(() => validateNotificationsSettingsPatch({ toastDuration: 'infinite' }), /toastDuration/)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('notifications rules: shouldNotify, quiet hours midnight wrap, pause expiry, showPreview & secret masking', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-notif-rules-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const settingsTsPath = relFrom(tmpRoot, 'src/shared/settings')
  const rulesTsPath = relFrom(tmpRoot, 'src/main/notifications/rules')

  const driverSource = `
import assert from 'node:assert/strict'
import { DEFAULT_NOTIFICATIONS_SETTINGS } from '${settingsTsPath}'
import {
  isPaused,
  isInQuietHours,
  shouldNotify,
  formatNotificationContent
} from '${rulesTsPath}'

const base = { ...DEFAULT_NOTIFICATIONS_SETTINGS }
const now = new Date(2026, 11, 14, 14, 0, 0) // 14:00 local

// Master switch
assert.deepEqual(
  shouldNotify({ ...base, enabled: false }, { kind: 'agent_finished', agentName: 'Revisor' }, { isInBackground: true, now }),
  { notify: false, reason: 'disabled' }
)

// Background vs foreground
assert.deepEqual(
  shouldNotify(base, { kind: 'agent_finished', agentName: 'Revisor' }, { isInBackground: false, now }),
  { notify: false, reason: 'foreground' }
)
assert.deepEqual(
  shouldNotify({ ...base, onlyInBackground: false }, { kind: 'agent_finished', agentName: 'Revisor' }, { isInBackground: false, now }),
  { notify: true }
)

// Pause active vs expired
const futureIso = new Date(now.getTime() + 30 * 60_000).toISOString()
const pastIso = new Date(now.getTime() - 60_000).toISOString()
assert.equal(isPaused({ pauseMode: '1h', pausedUntil: futureIso }, now), true)
assert.equal(isPaused({ pauseMode: '1h', pausedUntil: pastIso }, now), false)
assert.equal(isPaused({ pauseMode: 'indefinite', pausedUntil: null }, now), true)

assert.deepEqual(
  shouldNotify({ ...base, pauseMode: '1h', pausedUntil: futureIso }, { kind: 'agent_finished', agentName: 'Revisor' }, { isInBackground: true, now }),
  { notify: false, reason: 'paused' }
)
assert.deepEqual(
  shouldNotify({ ...base, pauseMode: '1h', pausedUntil: pastIso }, { kind: 'agent_finished', agentName: 'Revisor' }, { isInBackground: true, now }),
  { notify: true }
)

// Quiet hours: normal window (09:00-17:00) & midnight wrap (22:00-08:00)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 12, 0), '09:00', '17:00'), true)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 18, 0), '09:00', '17:00'), false)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 23, 30), '22:00', '08:00'), true)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 7, 59), '22:00', '08:00'), true)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 8, 0), '22:00', '08:00'), false)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 14, 0), '22:00', '08:00'), false)
assert.equal(isInQuietHours(new Date(2026, 11, 14, 14, 0), '14:00', '14:00'), false)

assert.deepEqual(
  shouldNotify(
    { ...base, quietHoursEnabled: true, quietHoursStart: '22:00', quietHoursEnd: '08:00' },
    { kind: 'agent_finished', agentName: 'Revisor' },
    { isInBackground: true, now: new Date(2026, 11, 14, 23, 0) }
  ),
  { notify: false, reason: 'quiet_hours' }
)

// Chat duration threshold
assert.deepEqual(
  shouldNotify(base, { kind: 'chat_completed', durationMs: 29_999, agentName: 'Codex' }, { isInBackground: true, now }),
  { notify: false, reason: 'below_min_duration' }
)
assert.deepEqual(
  shouldNotify(base, { kind: 'chat_completed', durationMs: 30_000, agentName: 'Codex' }, { isInBackground: true, now }),
  { notify: true }
)

// Routine filter: failures-only vs always
assert.deepEqual(
  shouldNotify(base, { kind: 'routine_ran', success: true, agentName: 'Backup' }, { isInBackground: true, now }),
  { notify: false, reason: 'routine_success_filtered' }
)
assert.deepEqual(
  shouldNotify(base, { kind: 'routine_ran', success: false, agentName: 'Backup' }, { isInBackground: true, now }),
  { notify: true }
)
assert.deepEqual(
  shouldNotify({ ...base, routineFilter: 'always' }, { kind: 'routine_ran', success: true, agentName: 'Backup' }, { isInBackground: true, now }),
  { notify: true }
)

// Formatting with showPreview ON/OFF & secret masking
const secret = 'sk-super-secret-token-987654'
const withPreview = formatNotificationContent(
  {
    kind: 'chat_completed',
    agentName: 'Codex',
    contextLabel: 'proj-a',
    previewText: 'Use token ' + secret + ' no terminal'
  },
  true,
  [secret]
)
assert.equal(withPreview.title, 'Resposta pronta · proj-a')
assert.equal(withPreview.body.includes(secret), false)
assert.equal(withPreview.body.startsWith('Codex terminou: Use token '), true)

const withoutPreview = formatNotificationContent(
  {
    kind: 'chat_completed',
    agentName: 'Codex',
    contextLabel: 'proj-a',
    previewText: 'Conteúdo sensível ' + secret
  },
  false,
  [secret]
)
assert.equal(withoutPreview.title, 'Resposta pronta')
assert.equal(withoutPreview.body, 'Codex terminou')
assert.equal(withoutPreview.body.includes(secret), false)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('notifications persistence in StorageManager: legacy read, atomic write & initializeSetup preservation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-notif-storage-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const storageTsPath = relFrom(tmpRoot, 'src/main/storage/index')
  const settingsTsPath = relFrom(tmpRoot, 'src/shared/settings')

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { StorageManager } from '${storageTsPath}'
import { DEFAULT_NOTIFICATIONS_SETTINGS } from '${settingsTsPath}'

const winessDir = path.join(os.homedir(), '.winess')
const configPath = path.join(winessDir, 'config.json')
fs.mkdirSync(winessDir, { recursive: true })

// Legacy config without notifications field should not be rewritten on read
const legacyConfig = {
  version: '1.0.0',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  routingMode: 'AUTO',
  selectedAgentId: 'codex',
  enabledAgents: ['codex'],
  agentPriority: ['codex', 'claude', 'gemini', 'cursor', 'antigravity'],
  workingDirectory: os.homedir(),
  detectedAgents: {}
}
fs.writeFileSync(configPath, JSON.stringify(legacyConfig, null, 2), 'utf-8')
const beforeRaw = fs.readFileSync(configPath, 'utf-8')

const sm = new StorageManager()
assert.deepEqual(sm.getNotificationsSettings(), DEFAULT_NOTIFICATIONS_SETTINGS)
// Note: getConfig normalizes general/appearance if missing, so let's write a config with general/appearance
const normalizedBefore = sm.getConfig()
assert.equal(normalizedBefore?.notifications, undefined)

// Update notifications atomically
const updated = sm.updateNotificationsSettings({
  sound: true,
  chatMinDurationSec: 60,
  toastDuration: 'short'
})
assert.equal(updated.sound, true)
assert.equal(updated.chatMinDurationSec, 60)
assert.equal(updated.toastDuration, 'short')

// No leftover .tmp files
const files = fs.readdirSync(winessDir)
assert.equal(files.some((f) => f.includes('.tmp')), false)

// initializeSetup preserves existing notifications settings
const reinit = sm.initializeSetup(['codex'], [])
assert.equal(reinit.notifications?.sound, true)
assert.equal(reinit.notifications?.chatMinDurationSec, 60)
assert.equal(reinit.notifications?.toastDuration, 'short')
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('notifications-settings UI helpers & static audit: no "Em breve", pt-BR copy, theme-token compliance & zero kimika', () => {
  const settingsDir = path.join(ROOT_DIR, 'src/renderer/src/components/settings')
  const settingsViewSrc = fs.readFileSync(path.join(settingsDir, 'SettingsView.tsx'), 'utf-8')
  const notifSettingsSrc = fs.readFileSync(
    path.join(settingsDir, 'NotificationsSettings.tsx'),
    'utf-8'
  )
  const notifPreviewSrc = fs.readFileSync(
    path.join(settingsDir, 'NotificationPreview.tsx'),
    'utf-8'
  )

  assert.ok(
    settingsViewSrc.includes("notifications: 'Avisos do sistema, eventos e horários de silêncio'"),
    'SECTION_DESCRIPTIONS.notifications must match exact pt-BR string'
  )

  const notifBranchMatch = settingsViewSrc.match(
    /activeSection === 'notifications'\s*\?([\s\S]*?)\)\s*:\s*\(/
  )
  assert.ok(notifBranchMatch, 'SettingsView.tsx must have activeSection === "notifications" branch')
  assert.equal(
    notifBranchMatch[0].includes('Em breve'),
    false,
    'SettingsView.tsx notifications branch must not contain "Em breve"'
  )
  assert.ok(
    notifBranchMatch[0].includes('<NotificationsSettings'),
    'SettingsView.tsx must render <NotificationsSettings />'
  )

  for (const text of [
    'Notificações',
    'Avisos do sistema, eventos e horários de silêncio',
    'Geral',
    'Ativar notificações do sistema',
    'Só quando o Winess estiver em segundo plano',
    'Som',
    'Notificação de teste',
    'Enviar teste',
    'Eventos',
    'Resposta do chat concluída',
    'Agente terminou uma execução',
    'Rotina agendada rodou',
    'Sempre',
    'Só falhas',
    'Erro de CLI',
    'Não perturbe',
    'Pausar notificações',
    'Horário silencioso',
    'Conteúdo e privacidade',
    'Mostrar prévia da mensagem',
    'Clicar abre o chat ou agente',
    'Avisos no app',
    'Contador de não lidos na bandeja e no ícone',
    'Duração dos avisos internos'
  ]) {
    assert.ok(notifSettingsSrc.includes(text), `NotificationsSettings.tsx must include "${text}"`)
  }

  assert.ok(notifPreviewSrc.includes('Prévia'), 'NotificationPreview.tsx must include "Prévia"')
  assert.ok(
    notifPreviewSrc.includes('Codex terminou'),
    'NotificationPreview.tsx must include "Codex terminou" when preview is off'
  )

  const newFiles = [
    'src/renderer/src/components/settings/NotificationsSettings.tsx',
    'src/renderer/src/components/settings/NotificationPreview.tsx',
    'src/renderer/src/components/settings/notificationSettingsUtils.ts',
    'src/main/notifications/rules.ts',
    'src/main/notifications/badge.ts',
    'src/main/notifications/index.ts'
  ]

  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8')
    assert.equal(
      /\b(kimika|kimi|moonshot)\b/i.test(content),
      false,
      `${rel} must not mention Kimika, Kimi, or Moonshot`
    )
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${rel} must not contain hardcoded hex colors`
    )
    assert.equal(
      /rgba\(\s*(255\s*,\s*255\s*,\s*255|229\s*,\s*72\s*,\s*77)/.test(content),
      false,
      `${rel} must not contain hardcoded rgba(255,255,255,...) or rgba(229,72,77,...)`
    )
    assert.equal(
      content.includes('[color-scheme:dark]'),
      false,
      `${rel} must not contain [color-scheme:dark]`
    )
  }
})

test('normalizeShortcutsSettings, validateShortcutsSettingsPatch & StorageManager shortcuts persistence', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-shortcuts-settings-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(path.join(tmpHome, 'Documentos'), { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_SHORTCUTS_SETTINGS,
  SHORTCUT_DEFAULTS,
  areShortcutsSettingsEqual,
  normalizeShortcutsSettings,
  validateShortcutsSettingsPatch
} from '${relFrom(tmpRoot, 'src/shared/settings')}'
import { StorageManager, CONFIG_PATH, WINESS_DIR } from '${relFrom(tmpRoot, 'src/main/storage')}'

// 1. Defaults for invalid/empty inputs
for (const input of [undefined, null, [], 'bad', 42, {}]) {
  assert.deepEqual(normalizeShortcutsSettings(input), DEFAULT_SHORTCUTS_SETTINGS)
}

// 2. Drops overrides equal to default, preserves custom overrides & null (disabled), drops invalid
const norm = normalizeShortcutsSettings({
  singleKeyKanban: false,
  overrides: {
    'general.newChat': 'CommandOrControl+N', // same as default -> dropped
    'general.toggleSidebar': 'ctrl+shift+s', // canonicalized -> kept
    'chat.searchFiles': null, // disabled -> kept
    'workspace.switchPanelTab': 'Alt+1-4', // valid range -> kept
    'general.openSettings': 'F2', // no modifier outside Kanban -> dropped
    'kanban.search': 'F', // single key in Kanban -> kept
    'unknown.action': 'CommandOrControl+P' // unknown -> dropped
  }
})
assert.deepEqual(norm, {
  singleKeyKanban: false,
  overrides: {
    'general.toggleSidebar': 'Control+Shift+S',
    'chat.searchFiles': null,
    'workspace.switchPanelTab': 'Alt+1-4',
    'kanban.search': 'F'
  }
})

assert.equal(areShortcutsSettingsEqual(norm, norm), true)
assert.equal(areShortcutsSettingsEqual({ ...norm, extra: 1 }, norm), false)
assert.equal(
  areShortcutsSettingsEqual(
    { singleKeyKanban: false, overrides: { ...norm.overrides, 'general.newChat': 'CommandOrControl+N' } },
    norm
  ),
  false
)

// 3. Patch validation rejections
const protoPatch = JSON.parse('{"__proto__":{"polluted":true}}')
const protoOverrides = JSON.parse('{"overrides":{"__proto__":"CommandOrControl+K"}}')
const invalidPatches: unknown[] = [
  null,
  undefined,
  [],
  'str',
  { unknownKey: true },
  protoPatch,
  protoOverrides,
  { singleKeyKanban: 'yes' },
  { singleKeyKanban: undefined },
  { overrides: null },
  { overrides: [] },
  { overrides: { 'unknown.id': 'CommandOrControl+K' } },
  { overrides: { 'general.newChat': undefined } },
  { overrides: { 'general.newChat': 'N' } }, // no modifier outside Kanban
  { overrides: { 'chat.searchFiles': 'K' } }, // no modifier outside Kanban
  { overrides: { 'workspace.togglePanel': 'B' } }, // no modifier outside Kanban
  { overrides: { 'workspace.switchPanelTab': '1-4' } }, // range without modifier
  { overrides: { 'workspace.switchPanelTab': 'CommandOrControl+1-5' } }, // invalid range
  { overrides: { 'kanban.search': '' } },
  { overrides: { 'kanban.search': 'Control' } } // modifier-only
]

for (const bad of invalidPatches) {
  assert.throws(
    () => validateShortcutsSettingsPatch(bad),
    \`Expected invalid shortcuts patch to throw: \${JSON.stringify(bad)}\`
  )
}

// Valid patches
const validPatch = validateShortcutsSettingsPatch({
  singleKeyKanban: false,
  overrides: {
    'general.toggleSidebar': 'ctrl+shift+s',
    'chat.searchFiles': null,
    'workspace.switchPanelTab': 'alt+1-4',
    'kanban.newTask': 't'
  }
})
assert.deepEqual(validPatch, {
  singleKeyKanban: false,
  overrides: {
    'general.toggleSidebar': 'Control+Shift+S',
    'chat.searchFiles': null,
    'workspace.switchPanelTab': 'Alt+1-4',
    'kanban.newTask': 'T'
  }
})

// 4. StorageManager behavior: missing shortcuts field is NOT auto-created on legacy config
const sm = new StorageManager()
assert.deepEqual(sm.getShortcutsSettings(), DEFAULT_SHORTCUTS_SETTINGS)
assert.equal(fs.existsSync(CONFIG_PATH), false)

sm.initializeSetup(['codex'], [])
const initialConfig = sm.getConfig()
assert.equal(initialConfig?.shortcuts, undefined, 'Legacy/initial config without shortcuts must keep shortcuts undefined')

// Update shortcuts atomically
const updated = sm.updateShortcutsSettings({
  singleKeyKanban: false,
  overrides: {
    'general.toggleSidebar': 'CommandOrControl+Shift+S',
    'chat.searchFiles': null
  }
})
assert.deepEqual(updated, {
  singleKeyKanban: false,
  overrides: {
    'general.toggleSidebar': 'CommandOrControl+Shift+S',
    'chat.searchFiles': null
  }
})

// Restoring single action back to default removes it from stored overrides
const restoredOne = sm.updateShortcutsSettings({
  overrides: {
    'general.toggleSidebar': SHORTCUT_DEFAULTS['general.toggleSidebar']
  }
})
assert.deepEqual(restoredOne, {
  singleKeyKanban: false,
  overrides: {
    'chat.searchFiles': null
  }
})

// No residual .tmp files
const files = fs.readdirSync(WINESS_DIR)
assert.equal(files.some((f) => f.includes('.tmp')), false)

// initializeSetup preserves existing shortcuts settings
const reinit = sm.initializeSetup(['codex'], [])
assert.deepEqual(reinit.shortcuts, restoredOne)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('shortcutsUtils: matching, strict modifiers, editable guards, conflicts & formatting', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-shortcuts-utils-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })

  const driverSource = `
import assert from 'node:assert/strict'
import {
  SHORTCUT_ACTIONS,
  canTriggerInEditableTarget,
  captureShortcutFromEvent,
  findShortcutConflict,
  formatAcceleratorText,
  formatAcceleratorTokens,
  isActionDisabledBySingleKeyToggle,
  isEditableTarget,
  matchShortcutEvent
} from '${relFrom(tmpRoot, 'src/renderer/src/components/shortcuts/shortcutsUtils')}'
import { DEFAULT_SHORTCUTS_SETTINGS } from '${relFrom(tmpRoot, 'src/shared/settings')}'

// 1. Strict modifier matching: Ctrl+B vs Ctrl+Shift+B
assert.equal(
  matchShortcutEvent('CommandOrControl+B', { key: 'b', code: 'KeyB', ctrlKey: true }, 'linux').matched,
  true
)
assert.equal(
  matchShortcutEvent('CommandOrControl+B', { key: 'B', code: 'KeyB', ctrlKey: true, shiftKey: true }, 'linux').matched,
  false
)
assert.equal(
  matchShortcutEvent('CommandOrControl+Shift+B', { key: 'B', code: 'KeyB', ctrlKey: true, shiftKey: true }, 'linux').matched,
  true
)
assert.equal(
  matchShortcutEvent('CommandOrControl+Shift+B', { key: 'b', code: 'KeyB', ctrlKey: true }, 'linux').matched,
  false
)

// 2. Range shortcut Ctrl+1-4
const rangeHit = matchShortcutEvent('CommandOrControl+1-4', { key: '3', code: 'Digit3', ctrlKey: true }, 'linux')
assert.deepEqual(rangeHit, { matched: true, rangeDigit: 3 })
assert.equal(
  matchShortcutEvent('CommandOrControl+1-4', { key: '5', code: 'Digit5', ctrlKey: true }, 'linux').matched,
  false
)

// 3. singleKeyKanban toggle disables /, N, E (without modifier) and keeps Delete active
const singleKeyOff = { overrides: {}, singleKeyKanban: false }
assert.equal(isActionDisabledBySingleKeyToggle('kanban.search', singleKeyOff), true)
assert.equal(isActionDisabledBySingleKeyToggle('kanban.newTask', singleKeyOff), true)
assert.equal(isActionDisabledBySingleKeyToggle('kanban.runCard', singleKeyOff), true)
assert.equal(isActionDisabledBySingleKeyToggle('kanban.deleteCard', singleKeyOff), false)

// Rebound Kanban shortcut WITH modifier stays active even when singleKeyKanban is false
const reboundKanban = { overrides: { 'kanban.search': 'CommandOrControl+F' }, singleKeyKanban: false }
assert.equal(isActionDisabledBySingleKeyToggle('kanban.search', reboundKanban), false)

// 4. Editable target blocking (input, textarea, CodeMirror .cm-editor) except Esc and Ctrl combos
assert.equal(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget), true)
assert.equal(isEditableTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget), true)
assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget), true)
assert.equal(
  isEditableTarget({ tagName: 'DIV', closest: (sel: string) => (sel === '.cm-editor' ? {} : null) } as unknown as EventTarget),
  true
)
assert.equal(
  isEditableTarget({ tagName: 'DIV', closest: () => null } as unknown as EventTarget),
  false
)
assert.equal(canTriggerInEditableTarget({ key: 'Escape' }, 'linux'), true)
assert.equal(canTriggerInEditableTarget({ key: 'k', ctrlKey: true }, 'linux'), true)
assert.equal(canTriggerInEditableTarget({ key: 'n' }, 'linux'), false)
assert.equal(canTriggerInEditableTarget({ key: '/' }, 'linux'), false)

// 5. Capture validation
assert.deepEqual(captureShortcutFromEvent('general.newChat', { key: 'Escape' }, 'linux'), { kind: 'cancel' })
assert.deepEqual(captureShortcutFromEvent('general.newChat', { key: 'Backspace' }, 'linux'), { kind: 'disable' })
assert.equal(captureShortcutFromEvent('general.newChat', { key: 'f' }, 'linux').kind, 'invalid')
assert.deepEqual(captureShortcutFromEvent('kanban.search', { key: 'f' }, 'linux'), {
  kind: 'captured',
  accelerator: 'F'
})
assert.deepEqual(
  captureShortcutFromEvent('workspace.switchPanelTab', { key: '2', code: 'Digit2', altKey: true }, 'linux'),
  { kind: 'captured', accelerator: 'Alt+1-4' }
)
assert.equal(
  captureShortcutFromEvent('workspace.switchPanelTab', { key: 'k', ctrlKey: true }, 'linux').kind,
  'invalid'
)

// 6. Conflict detection: action-vs-action, range overlap, and global shortcut block
const confK = findShortcutConflict(
  'general.newChat',
  'CommandOrControl+K',
  DEFAULT_SHORTCUTS_SETTINGS,
  'CommandOrControl+Shift+Space',
  'linux'
)
assert.deepEqual(confK, {
  kind: 'action',
  actionId: 'chat.searchFiles',
  label: 'Buscar em arquivos',
  accelerator: 'CommandOrControl+K'
})

// Ctrl+2 conflicts with Ctrl+1-4
const confRange = findShortcutConflict(
  'general.newChat',
  'CommandOrControl+2',
  DEFAULT_SHORTCUTS_SETTINGS,
  'CommandOrControl+Shift+Space',
  'linux'
)
assert.equal(confRange?.kind, 'action')
if (confRange?.kind === 'action') {
  assert.equal(confRange.actionId, 'workspace.switchPanelTab')
}

// Ctrl+1-4 conflicts with an action already bound to Ctrl+2
const confReverseRange = findShortcutConflict(
  'workspace.switchPanelTab',
  'CommandOrControl+1-4',
  { overrides: { 'general.newChat': 'CommandOrControl+2' }, singleKeyKanban: true },
  'CommandOrControl+Shift+Space',
  'linux'
)
assert.equal(confReverseRange?.kind, 'action')

// Conflict against global shortcut
const confGlobal = findShortcutConflict(
  'general.newChat',
  'CommandOrControl+Shift+Space',
  DEFAULT_SHORTCUTS_SETTINGS,
  'CommandOrControl+Shift+Space',
  'linux'
)
assert.equal(confGlobal?.kind, 'global')

// 7. Formatting never outputs "Mod" and formats range as Ctrl+1–4
assert.equal(formatAcceleratorText('CommandOrControl+1-4', 'linux'), 'Ctrl+1–4')
assert.equal(formatAcceleratorText('CommandOrControl+Shift+B', 'linux').includes('Mod'), false)
assert.deepEqual(
  formatAcceleratorTokens('CommandOrControl+1-4', 'linux'),
  [
    { kind: 'key', label: 'Ctrl' },
    { kind: 'plus', label: '+' },
    { kind: 'key', label: '1' },
    { kind: 'dash', label: '–' },
    { kind: 'key', label: '4' }
  ]
)
assert.equal(SHORTCUT_ACTIONS.length, 12)
`

  try {
    runTsDriver(tmpRoot, tmpHome, driverSource)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('shortcuts-settings UI & static audit: no "Em breve", pt-BR copy, theme-token compliance & zero kimika', () => {
  const settingsDir = path.join(ROOT_DIR, 'src/renderer/src/components/settings')
  const shortcutsDir = path.join(ROOT_DIR, 'src/renderer/src/components/shortcuts')
  const settingsViewSrc = fs.readFileSync(path.join(settingsDir, 'SettingsView.tsx'), 'utf-8')
  const shortcutsSettingsSrc = fs.readFileSync(
    path.join(settingsDir, 'ShortcutsSettings.tsx'),
    'utf-8'
  )
  const shortcutsUtilsSrc = fs.readFileSync(
    path.join(shortcutsDir, 'shortcutsUtils.ts'),
    'utf-8'
  )
  const shortcutsSheetSrc = fs.readFileSync(
    path.join(shortcutsDir, 'ShortcutsSheet.tsx'),
    'utf-8'
  )

  assert.ok(
    settingsViewSrc.includes("shortcuts: 'Teclas do app e o atalho global do sistema'"),
    'SECTION_DESCRIPTIONS.shortcuts must match exact pt-BR string'
  )

  const shortcutsBranchMatch = settingsViewSrc.match(
    /activeSection === 'shortcuts'\s*\?([\s\S]*?)\)\s*:\s*\(/
  )
  assert.ok(shortcutsBranchMatch, 'SettingsView.tsx must have activeSection === "shortcuts" branch')
  assert.equal(
    shortcutsBranchMatch[0].includes('Em breve'),
    false,
    'SettingsView.tsx shortcuts branch must not contain "Em breve"'
  )
  assert.ok(
    shortcutsBranchMatch[0].includes('<ShortcutsSettings'),
    'SettingsView.tsx must render <ShortcutsSettings />'
  )

  for (const text of [
    'Atalhos',
    'Teclas do app e o atalho global do sistema',
    'Buscar por ação ou tecla',
    'Restaurar padrões',
    'Atalho global',
    'Mostrar/ocultar Winess',
    'Registrado',
    'Em uso por outro app',
    'A tecla de envio é configurada em',
    'Pressione a combinação…',
    'Esc cancela · Backspace desativa',
    'Substituir?',
    'Atalhos de uma tecla',
    'Desligue se você esbarra em /, N e E sem querer'
  ]) {
    assert.ok(
      shortcutsSettingsSrc.includes(text),
      `ShortcutsSettings.tsx must include "${text}"`
    )
  }

  for (const label of [
    'Novo chat',
    'Abrir configurações',
    'Ver todos os atalhos',
    'Fechar configurações',
    'Mostrar/ocultar sidebar',
    'Buscar em arquivos',
    'Abrir/fechar painel',
    'Trocar aba do painel',
    'Buscar',
    'Nova tarefa',
    'Executar card',
    'Excluir card'
  ]) {
    assert.ok(shortcutsUtilsSrc.includes(label), `shortcutsUtils.ts must include "${label}"`)
  }

  assert.ok(
    shortcutsSheetSrc.includes('Atalhos de teclado'),
    'ShortcutsSheet.tsx must include title'
  )

  const newFiles = [
    'src/renderer/src/components/settings/ShortcutsSettings.tsx',
    'src/renderer/src/components/shortcuts/shortcutsUtils.ts',
    'src/renderer/src/components/shortcuts/useShortcut.ts',
    'src/renderer/src/components/shortcuts/ShortcutsSheet.tsx'
  ]

  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf-8')
    assert.equal(
      /\b(kimika|kimi|moonshot)\b/i.test(content),
      false,
      `${rel} must not mention Kimika, Kimi, or Moonshot`
    )
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${rel} must not contain hardcoded hex colors`
    )
    assert.equal(
      /rgba\(\s*(255\s*,\s*255\s*,\s*255|229\s*,\s*72\s*,\s*77)/.test(content),
      false,
      `${rel} must not contain hardcoded rgba(255,255,255,...) or rgba(229,72,77,...)`
    )
    assert.equal(
      content.includes('[color-scheme:dark]'),
      false,
      `${rel} must not contain [color-scheme:dark]`
    )
  }
})
