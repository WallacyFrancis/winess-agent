import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

function runTsDriver(tmpRoot, tmpHome, driverSource) {
  const driverScriptPath = path.join(tmpRoot, 'driver.ts')
  fs.writeFileSync(driverScriptPath, driverSource, 'utf-8')

  const tsxBin = path.join(ROOT_DIR, 'node_modules/.bin/tsx')
  if (fs.existsSync(tsxBin)) {
    const res = spawnSync(tsxBin, [driverScriptPath], {
      cwd: ROOT_DIR,
      env: { ...process.env, HOME: tmpHome },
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
      '--resolveJsonModule',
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

function setup(prefix) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-privacy-${prefix}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  return { tmpRoot, tmpHome }
}

// Cabeçalho comum dos drivers: serviço real + donos reais dos arquivos sob HOME temporário.
function driverPrelude(tmpRoot) {
  return `
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PrivacyService, resolveInsideWinessDir, writeDiagnosticFile } from '${relFrom(tmpRoot, 'src/main/privacy')}'
import { storageManager, WINESS_DIR } from '${relFrom(tmpRoot, 'src/main/storage')}'
import { agentStorage } from '${relFrom(tmpRoot, 'src/main/agents/storage')}'
import { modelDiscoveryService } from '${relFrom(tmpRoot, 'src/main/agents/models')}'
import { usageStore } from '${relFrom(tmpRoot, 'src/main/usage/store')}'
import { libraryStorage } from '${relFrom(tmpRoot, 'src/main/library/storage')}'

const HOME = os.homedir()
const OUTSIDE = path.join(HOME, 'outside')
function w(rel: string, content: string): void {
  const p = path.join(WINESS_DIR, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, content)
}
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const st = fs.lstatSync(full)
      const rel = path.relative(WINESS_DIR, full)
      if (st.isSymbolicLink()) out[rel] = 'link'
      else if (st.isDirectory()) walk(full)
      else out[rel] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')
    }
  }
  walk(WINESS_DIR)
  return out
}
const appInfo = () => ({ version: '0.0.0', platform: 'linux', arch: 'x64', electron: '33' })
function makeService(running = 0, secrets: string[] = []) {
  return new PrivacyService({
    winessDir: WINESS_DIR,
    getRunningCount: () => running,
    getKnownSecrets: () => secrets,
    getAppInfo: appInfo,
    owners: {
      sessions: () => storageManager.saveSessions([]),
      agentRuns: () => agentStorage.clearAllRuns(),
      usage: () => usageStore.clearAll(),
      modelsCache: () => modelDiscoveryService.clearCache(),
      library: () => libraryStorage.clearAll()
    }
  })
}
const FIXTURE: Record<string, string> = {
  'sessions.json': JSON.stringify([{ id: 's1', title: 'conversa-um', messages: [] }]),
  'agent-runs/a1.jsonl': '{"id":"r1"}\\n',
  'usage.jsonl': '{"id":"u1"}\\n{"id":"u2"}\\n',
  'usage-limits.jsonl': '{"id":"l1"}\\n',
  'models-cache.json': '{"version":1,"entries":{}}',
  'library.json': '{"version":1,"items":[{"id":"x"}]}',
  'library/files/x/v1/a.txt': 'a'.repeat(500),
  'config.json': '{"version":1}',
  'MEMORY.md': 'mem',
  'projects.json': '[]',
  'kanban.json': '{}',
  'agents.json': '{"version":1,"agents":[]}',
  'skills.json': '{"version":1,"skills":[]}',
  'skills/k/SKILL.md': 'skill',
  'plugins.json': '{"version":1,"plugins":[]}',
  'vault.json': '{}',
  'secrets.bin': 'bin',
  'machine.json': '{}',
  'run/x.sock': 'sock',
  'sobra.tmp': '12345'
}
function seed(): void {
  for (const [rel, content] of Object.entries(FIXTURE)) w(rel, content)
  fs.mkdirSync(OUTSIDE, { recursive: true })
  fs.writeFileSync(path.join(OUTSIDE, 'keep.txt'), 'x'.repeat(1000))
}
`
}

test('validatePrivacyClearRequest, normalizePrivacyExportOptions e formatBytes', () => {
  const { tmpRoot, tmpHome } = setup('shared')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `
import assert from 'node:assert/strict'
import {
  PRIVACY_CATEGORIES,
  buildExportFileName,
  formatBytes,
  normalizePrivacyExportOptions,
  validatePrivacyClearRequest
} from '${relFrom(tmpRoot, 'src/shared/privacy')}'

const clearable = ['sessions', 'agentRuns', 'usage', 'modelsCache', 'library'] as const
assert.equal(PRIVACY_CATEGORIES.length, 13)
assert.deepEqual(PRIVACY_CATEGORIES.filter((c) => c.clearable).map((c) => c.id), [...clearable])
for (const id of clearable) {
  assert.deepEqual(validatePrivacyClearRequest({ categories: [id] }), { categories: [id] })
}
assert.equal(validatePrivacyClearRequest({ categories: [...clearable] }).categories.length, 5)

const bad: unknown[] = [
  undefined, null, 'sessions', 42, [], {},
  { categories: 'sessions' }, { categories: [] }, { categories: ['usage', 'usage'] },
  { categories: ['nope'] }, { categories: ['vault'] }, { categories: ['config'] },
  { categories: ['../config'] }, { categories: ['usage'], path: '/etc' },
  { categories: [1] }, { categories: Array(100).fill('usage') }
]
for (const raw of bad) {
  assert.throws(() => validatePrivacyClearRequest(raw), Error, JSON.stringify(raw))
}

assert.deepEqual(normalizePrivacyExportOptions(undefined), { includeSessions: false })
assert.deepEqual(normalizePrivacyExportOptions({ includeSessions: 'sim', x: 1 }), { includeSessions: false })
assert.deepEqual(normalizePrivacyExportOptions({ includeSessions: true }), { includeSessions: true })

assert.equal(formatBytes(0), '0 B')
assert.equal(formatBytes(1023), '1023 B')
assert.equal(formatBytes(1024), '1,0 KB')
assert.equal(formatBytes(1.5 * 1024 * 1024), '1,5 MB')
assert.equal(formatBytes(2 * 1024 ** 3), '2,0 GB')
assert.equal(buildExportFileName(new Date(2026, 0, 2, 3, 4, 5)), 'winess-diagnostico-20260102-030405.json')
`
  )
})

test('resolveInsideWinessDir recusa absoluto, .. e symlink do pai para fora', () => {
  const { tmpRoot, tmpHome } = setup('resolve')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
seed()
fs.symlinkSync(OUTSIDE, path.join(WINESS_DIR, 'escape'))
assert.throws(() => resolveInsideWinessDir(WINESS_DIR, '/etc/passwd'))
assert.throws(() => resolveInsideWinessDir(WINESS_DIR, '../x'))
assert.throws(() => resolveInsideWinessDir(WINESS_DIR, 'library/../../x'))
assert.throws(() => resolveInsideWinessDir(WINESS_DIR, 'escape/keep.txt'))
assert.equal(resolveInsideWinessDir(WINESS_DIR, 'library/files'), path.join(WINESS_DIR, 'library/files'))
assert.equal(resolveInsideWinessDir(WINESS_DIR, 'nao/existe'), path.join(WINESS_DIR, 'nao/existe'))
`
  )
})

test('getStorageUsage mede por categoria, soma Outros e ignora symlinks', () => {
  const { tmpRoot, tmpHome } = setup('usage')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
seed()
fs.symlinkSync(path.join(OUTSIDE, 'keep.txt'), path.join(WINESS_DIR, 'library', 'link.txt'))
const usage = makeService(2).getStorageUsage()
const row = (id: string) => usage.rows.find((r) => r.id === id)!
const size = (...rels: string[]) => rels.reduce((n, r) => n + Buffer.byteLength(FIXTURE[r]), 0)
assert.equal(row('sessions').bytes, size('sessions.json'))
assert.equal(row('sessions').items, 1)
assert.equal(row('agentRuns').items, 1)
assert.equal(row('usage').bytes, size('usage.jsonl', 'usage-limits.jsonl'))
assert.equal(row('usage').items, 3)
assert.equal(row('library').bytes, size('library.json', 'library/files/x/v1/a.txt'))
assert.equal(row('library').items, 1)
assert.equal(row('vault').bytes, size('vault.json', 'secrets.bin'))
assert.equal(row('system').bytes, size('machine.json', 'run/x.sock'))
assert.equal(usage.otherBytes, size('sobra.tmp'))
assert.equal(usage.totalBytes, size(...Object.keys(FIXTURE)))
assert.equal(usage.runningAgents, 2)
assert.equal(usage.rootPath, WINESS_DIR)
`
  )
})

test('getStorageUsage em ~/.winess vazio não lança', () => {
  const { tmpRoot, tmpHome } = setup('empty')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
const usage = makeService().getStorageUsage()
assert.equal(usage.totalBytes, 0)
assert.ok(usage.rows.every((r) => !r.exists && r.bytes === 0 && r.items === 0))
`
  )
})

test('clearCategories altera só os caminhos da categoria e não segue symlinks', () => {
  const { tmpRoot, tmpHome } = setup('clear')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
const changedBy: Record<string, string[]> = {
  sessions: ['sessions.json'],
  agentRuns: ['agent-runs/a1.jsonl', 'agent-runs/link.jsonl'],
  usage: ['usage.jsonl', 'usage-limits.jsonl'],
  modelsCache: ['models-cache.json'],
  library: ['library.json', 'library/files/x/v1/a.txt', 'library/link.txt']
}
async function main(): Promise<void> {
  for (const [id, expected] of Object.entries(changedBy)) {
    fs.rmSync(WINESS_DIR, { recursive: true, force: true })
    seed()
    fs.symlinkSync(path.join(OUTSIDE, 'keep.txt'), path.join(WINESS_DIR, 'library', 'link.txt'))
    fs.symlinkSync(path.join(OUTSIDE, 'keep.txt'), path.join(WINESS_DIR, 'agent-runs', 'link.jsonl'))
    const before = snapshot()
    const result = await makeService().clearCategories({ categories: [id as any] })
    const after = snapshot()
    const changed = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k])
    assert.deepEqual(changed.sort(), [...expected].sort(), id)
    assert.deepEqual(result.cleared, [id])
    assert.equal(result.failed, undefined)
    assert.ok(result.freedBytes > 0, id)
    assert.equal(fs.readFileSync(path.join(OUTSIDE, 'keep.txt'), 'utf-8').length, 1000)
    if (id === 'sessions') assert.deepEqual(storageManager.getSessions(), [])
    if (id === 'library') assert.deepEqual(libraryStorage.listItems(), [])
  }

  // Diretório da categoria como symlink para fora: só o link é removido.
  fs.rmSync(WINESS_DIR, { recursive: true, force: true })
  seed()
  for (const dir of ['library', 'agent-runs']) {
    fs.rmSync(path.join(WINESS_DIR, dir), { recursive: true })
    fs.symlinkSync(OUTSIDE, path.join(WINESS_DIR, dir))
  }
  fs.writeFileSync(path.join(OUTSIDE, 'run.jsonl'), 'y')
  await makeService().clearCategories({ categories: ['library', 'agentRuns'] })
  assert.ok(fs.existsSync(path.join(OUTSIDE, 'keep.txt')))
  assert.ok(fs.existsSync(path.join(OUTSIDE, 'run.jsonl')))

  // Agentes em execução: rejeita sem tocar o disco.
  fs.rmSync(WINESS_DIR, { recursive: true, force: true })
  seed()
  const before = snapshot()
  for (const id of ['sessions', 'agentRuns', 'usage']) {
    await assert.rejects(
      makeService(1).clearCategories({ categories: ['modelsCache', id as any] }),
      /Aguarde os agentes em execução/
    )
  }
  await assert.rejects(makeService().clearCategories({ categories: ['vault'] }))
  assert.deepEqual(snapshot(), before)

  // Chamada simultânea falha.
  const service = makeService()
  const first = service.clearCategories({ categories: ['modelsCache'] })
  await assert.rejects(service.clearCategories({ categories: ['usage'] }), /Limpeza já em andamento/)
  await first

  // Falha parcial: reporta o que foi limpo e onde parou.
  const failing = new PrivacyService({
    winessDir: WINESS_DIR,
    getRunningCount: () => 0,
    getKnownSecrets: () => [],
    getAppInfo: appInfo,
    owners: {
      sessions: () => undefined,
      agentRuns: () => undefined,
      modelsCache: () => undefined,
      usage: () => { throw new Error('disco cheio') },
      library: () => undefined
    }
  })
  const partial = await failing.clearCategories({ categories: ['modelsCache', 'usage', 'library'] })
  assert.deepEqual(partial.cleared, ['modelsCache'])
  assert.deepEqual(partial.failed, { category: 'usage', error: 'disco cheio' })
}
main().catch((err) => { console.error(err); process.exit(1) })
`
  )
})

test('buildDiagnostic nunca vaza segredos, mascara chaves e respeita includeSessions', () => {
  const { tmpRoot, tmpHome } = setup('diag')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
const API_KEY = 'sk-live-abcdefghijklmnopqrstuvwxyz123456'
seed()
w('vault.json', JSON.stringify({ value: 'SUPERSECRET123' }))
w('secrets.bin', 'SUPERSECRET123')
w('machine.json', JSON.stringify({ id: 'MACHINE-MARKER' }))
w('run/x.sock', 'RUN-MARKER')
w('plugins.json', JSON.stringify({ version: 1, plugins: [{ id: 'p1', name: 'P', enabled: true, envNames: ['API_KEY'], envValues: { API_KEY } }] }))
w('config.json', JSON.stringify({ version: 1, userDisplayName: 'Alex', apiToken: 'tok-config-999',note: 'usa SUPERSECRET123', header: 'Authorization: Bearer abcdefgh12345', workingDirectory: path.join(HOME, 'proj') }))
w('projects.json', JSON.stringify([{ id: 'p', name: 'Proj', path: path.join(HOME, 'proj') }]))
w('sessions.json', JSON.stringify([{ id: 's1', title: 'conversa-um', messages: [{ content: 'chave SUPERSECRET123' }] }]))

const service = makeService(0, ['SUPERSECRET123'])
const report = service.buildDiagnostic({ includeSessions: false })
const text = JSON.stringify(report)
for (const forbidden of ['SUPERSECRET123', API_KEY, 'tok-config-999', 'abcdefgh12345', 'MACHINE-MARKER', 'RUN-MARKER', HOME]) {
  assert.ok(!text.includes(forbidden), 'vazou: ' + forbidden)
}
assert.ok(text.includes('••••'))
assert.ok(!text.includes('userDisplayName') && !text.includes('Alex'), 'nome do usuário exportado')
assert.ok(!('machine' in report) && !('run' in report) && !('sessions' in report))
assert.equal(report.format, 'winess-diagnostic')
assert.deepEqual((report.plugins as any)[0].env, { API_KEY: '••••' })
assert.equal((report.projects as any)[0].path, '~/proj')
assert.equal((report.storage as any).rootPath, '~/.winess')
assert.deepEqual(report.vault, { secrets: 1 })

const full = JSON.stringify(service.buildDiagnostic({ includeSessions: true }))
assert.ok(full.includes('conversa-um'))
assert.ok(!full.includes('SUPERSECRET123'))

// Cofre indisponível e arquivos corrompidos/ausentes não abortam o export.
w('plugins.json', '{quebrado')
fs.rmSync(path.join(WINESS_DIR, 'config.json'))
const broken = new PrivacyService({
  winessDir: WINESS_DIR,
  getRunningCount: () => 0,
  getKnownSecrets: () => { throw new Error('cofre bloqueado') },
  getAppInfo: appInfo,
  owners: {} as any
}).buildDiagnostic({ includeSessions: false })
assert.equal(broken.config, null)
assert.deepEqual(broken.plugins, { error: 'arquivo ilegível' })
assert.ok(fs.existsSync(path.join(WINESS_DIR, 'plugins.json')), 'export não pode arquivar/mover arquivos')
`
  )
})

test('writeDiagnosticFile grava de forma atômica com 0o600', () => {
  const { tmpRoot, tmpHome } = setup('write')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
const dir = path.join(HOME, 'Downloads')
fs.mkdirSync(dir, { recursive: true })
const dest = path.join(dir, 'd.json')
fs.writeFileSync(dest, 'antigo', { mode: 0o644 })
const bytes = writeDiagnosticFile(dest, '{"a":1}')
assert.equal(bytes, 7)
assert.equal(fs.readFileSync(dest, 'utf-8'), '{"a":1}')
if (process.platform !== 'win32') assert.equal(fs.statSync(dest).mode & 0o777, 0o600)
assert.deepEqual(fs.readdirSync(dir), ['d.json'])
`
  )
})
