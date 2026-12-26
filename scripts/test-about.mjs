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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-about-${prefix}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  return { tmpRoot, tmpHome }
}

function driverPrelude(tmpRoot) {
  return `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AboutService } from '${relFrom(tmpRoot, 'src/main/about')}'
import { WINESS_DIR } from '${relFrom(tmpRoot, 'src/main/storage')}'
import type { AgentInfo } from '${relFrom(tmpRoot, 'src/renderer/src/types')}'

const HOME = os.homedir()
const OUTSIDE = path.join(HOME, 'outside')
const REPO_ROOT = ${JSON.stringify(ROOT_DIR)}

function makeService(overrides: Partial<ConstructorParameters<typeof AboutService>[0]> = {}) {
  const openedPaths: string[] = []
  const openedUrls: string[] = []
  const clipboardWrites: string[] = []
  const service = new AboutService({
    winessDir: WINESS_DIR,
    appPath: REPO_ROOT,
    appVersion: '0.1.0',
    isPackaged: false,
    versions: { electron: '33.3.1', chrome: '130.0.0', node: '20.18.1', v8: '13.0' },
    platform: 'linux',
    arch: 'x64',
    osRelease: '6.8.0',
    getAgents: () => [],
    getKnownSecrets: () => [],
    openPath: async (targetPath) => {
      openedPaths.push(targetPath)
      return ''
    },
    openExternal: async (url) => {
      openedUrls.push(url)
    },
    writeClipboard: (text) => {
      clipboardWrites.push(text)
    },
    ...overrides
  })
  return { service, openedPaths, openedUrls, clipboardWrites }
}
`
}

test('validateAboutOpenPathRequest, validateHttpsExternalUrl e extractPackageExternalLinks', () => {
  const { tmpRoot, tmpHome } = setup('shared')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  ABOUT_PATHS,
  extractPackageExternalLinks,
  validateAboutOpenExternalRequest,
  validateAboutOpenPathRequest,
  validateHttpsExternalUrl
} from '${relFrom(tmpRoot, 'src/shared/about')}'

assert.deepEqual(ABOUT_PATHS.map((p) => p.id), ['winessDir', 'config', 'memory'])
for (const target of ['winessDir', 'config', 'memory'] as const) {
  assert.deepEqual(validateAboutOpenPathRequest({ target }), { target })
}

for (const bad of [
  undefined,
  null,
  'winessDir',
  [],
  {},
  { target: '../etc/passwd' },
  { target: 'unknown' },
  { target: 'config', extra: true }
]) {
  assert.throws(() => validateAboutOpenPathRequest(bad), Error, JSON.stringify(bad))
}

assert.equal(validateHttpsExternalUrl('https://winess.dev/docs'), 'https://winess.dev/docs')
for (const badUrl of [
  '',
  '   ',
  'http://winess.dev',
  'file:///etc/passwd',
  'javascript:alert(1)',
  'https://user:pass@winess.dev',
  'https://user@winess.dev',
  'https://',
  123,
  null,
  'https://winess.dev/' + 'a'.repeat(2050)
]) {
  assert.throws(() => validateHttpsExternalUrl(badUrl), Error, String(badUrl))
}

assert.deepEqual(validateAboutOpenExternalRequest({ url: 'https://winess.dev' }), {
  url: 'https://winess.dev/'
})
assert.throws(() => validateAboutOpenExternalRequest({ url: 'https://winess.dev', x: 1 }))

const realPkg = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(ROOT_DIR)}, 'package.json'), 'utf-8'))
assert.deepEqual(extractPackageExternalLinks(realPkg), [
  { id: 'homepage', url: 'https://github.com/WallacyFrancis/winess-agent' },
  { id: 'repository', url: 'https://github.com/WallacyFrancis/winess-agent' }
])

const fixtureLinks = extractPackageExternalLinks({
  homepage: 'https://winess.dev',
  repository: { type: 'git', url: 'git+https://github.com/winess/winess-agent.git' }
})
assert.deepEqual(fixtureLinks, [
  { id: 'homepage', url: 'https://winess.dev/' },
  { id: 'repository', url: 'https://github.com/winess/winess-agent' }
])

assert.deepEqual(
  extractPackageExternalLinks({
    homepage: 'http://insecure.local',
    repository: 'git@github.com:winess/winess-agent.git'
  }),
  []
)
`
  )
})

test('getInfo() e openPath() validam metadados, existência, criação de pasta e symlinks', () => {
  const { tmpRoot, tmpHome } = setup('paths')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
async function main(): Promise<void> {
  const { service, openedPaths } = makeService()
  const emptyInfo = service.getInfo()
  assert.equal(emptyInfo.app.name, 'Winess Agent')
  assert.equal(emptyInfo.app.version, '0.1.0')
  assert.equal(emptyInfo.app.license, 'MIT')
  assert.equal(emptyInfo.app.author, 'Wallacy Francis')
  assert.equal(emptyInfo.app.isPackaged, false)
  assert.deepEqual(emptyInfo.links, [
    { id: 'homepage', url: 'https://github.com/WallacyFrancis/winess-agent' },
    { id: 'repository', url: 'https://github.com/WallacyFrancis/winess-agent' }
  ])
  assert.ok(emptyInfo.paths.every((p) => !p.exists))

  // Abrir winessDir cria ~/.winess se ausente e chama openPath.
  const openDirRes = await service.openPath({ target: 'winessDir' })
  assert.deepEqual(openDirRes, { ok: true })
  assert.deepEqual(openedPaths, [WINESS_DIR])
  assert.ok(fs.existsSync(WINESS_DIR))

  // Arquivo ausente é recusado.
  const missingConfigRes = await service.openPath({ target: 'config' })
  assert.equal(missingConfigRes.ok, false)

  // Arquivo regular existente é detectado e aberto.
  fs.writeFileSync(path.join(WINESS_DIR, 'config.json'), '{}')
  fs.writeFileSync(path.join(WINESS_DIR, 'MEMORY.md'), '# mem')
  const populatedInfo = service.getInfo()
  assert.ok(populatedInfo.paths.every((p) => p.exists))
  assert.deepEqual(await service.openPath({ target: 'config' }), { ok: true })
  assert.deepEqual(await service.openPath({ target: 'memory' }), { ok: true })

  // Symlink malicioso apontando para fora é recusado tanto no getInfo quanto no openPath.
  fs.mkdirSync(OUTSIDE, { recursive: true })
  fs.writeFileSync(path.join(OUTSIDE, 'secret.txt'), 'nope')
  fs.rmSync(path.join(WINESS_DIR, 'MEMORY.md'))
  fs.symlinkSync(path.join(OUTSIDE, 'secret.txt'), path.join(WINESS_DIR, 'MEMORY.md'))

  const afterSymlink = service.getInfo()
  const memoryEntry = afterSymlink.paths.find((p) => p.id === 'memory')!
  assert.equal(memoryEntry.exists, false)
  const symlinkRes = await service.openPath({ target: 'memory' })
  assert.equal(symlinkRes.ok, false)
  assert.match(symlinkRes.error, /link simbólico/i)

  // Falha do shell.openPath propaga erro.
  const failing = makeService({ openPath: async () => 'xdg-open falhou' }).service
  const failRes = await failing.openPath({ target: 'config' })
  assert.deepEqual(failRes, { ok: false, error: 'xdg-open falhou' })

  // package.json ausente usa fallbacks seguros.
  const fallbackInfo = makeService({ appPath: path.join(HOME, 'nao-existe') }).service.getInfo()
  assert.equal(fallbackInfo.app.name, 'Winess Agent')
  assert.equal(fallbackInfo.app.license, 'Não informada')
  assert.equal(fallbackInfo.app.author, 'Winess')
}
main().catch((err) => { console.error(err); process.exit(1) })
`
  )
})

test('openExternal() bloqueia protocolos inválidos e URLs fora da allowlist do package.json', () => {
  const { tmpRoot, tmpHome } = setup('external')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
async function main(): Promise<void> {
  const { service: noLinksService, openedUrls: noneOpened } = makeService()
  for (const bad of [
    'http://winess.dev',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://evil.example.com'
  ]) {
    const res = await noLinksService.openExternal({ url: bad })
    assert.equal(res.ok, false, bad)
  }
  assert.equal(noneOpened.length, 0)

  const pkgDir = path.join(HOME, 'pkg-with-links')
  fs.mkdirSync(pkgDir, { recursive: true })
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({
      name: 'winess-agent',
      homepage: 'https://winess.dev',
      repository: 'git+https://github.com/winess/winess-agent.git'
    })
  )

  const { service: withLinksService, openedUrls } = makeService({ appPath: pkgDir })
  const blocked = await withLinksService.openExternal({ url: 'https://other.example.com' })
  assert.equal(blocked.ok, false)

  const allowed = await withLinksService.openExternal({ url: 'https://github.com/winess/winess-agent' })
  assert.deepEqual(allowed, { ok: true })
  assert.deepEqual(openedUrls, ['https://github.com/winess/winess-agent'])
}
main().catch((err) => { console.error(err); process.exit(1) })
`
  )
})

test('buildDiagnosticText() e copyDiagnostic() mascaram segredos, omitem kimika e não invocam scanner', () => {
  const { tmpRoot, tmpHome } = setup('diagnostic')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
fs.mkdirSync(WINESS_DIR, { recursive: true })
fs.writeFileSync(path.join(WINESS_DIR, 'config.json'), JSON.stringify({ secret: 'SHOULD_NOT_READ_CONFIG' }))

const LIVE_TOKEN = 'sk-live-abcdefghijklmnopqrstuvwxyz123456'
const VAULT_SECRET = 'MY_SUPER_VAULT_SECRET_987654'
const agents: AgentInfo[] = [
  {
    id: 'cursor',
    name: 'Cursor Agent',
    command: 'cursor-agent',
    resolvedPath: path.join(HOME, '.local/bin/cursor-agent'),
    available: true,
    version: '1.2.0',
    description: '',
    enabled: true,
    quotaStatus: 'ready'
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    command: 'codex',
    resolvedPath: path.join(HOME, 'bin/codex?token=' + LIVE_TOKEN),
    available: true,
    version: '0.9.0-' + VAULT_SECRET,
    description: '',
    enabled: true,
    quotaStatus: 'exhausted'
  },
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'claude',
    resolvedPath: '/usr/local/bin/claude',
    available: true,
    version: '2.0.1',
    description: '',
    enabled: false,
    quotaStatus: 'ready'
  },
  {
    id: 'kimika',
    name: 'Kimika',
    command: 'kimika',
    resolvedPath: '/usr/bin/kimika',
    available: true,
    version: '9.9.9',
    description: '',
    enabled: true,
    quotaStatus: 'ready'
  }
]

const { service, clipboardWrites } = makeService({
  getAgents: () => agents,
  getKnownSecrets: () => [VAULT_SECRET]
})

const result = service.copyDiagnostic()
assert.equal(result.ok, true)
if (!result.ok) throw new Error('expected ok')
const text = result.text

assert.equal(clipboardWrites.length, 1)
assert.equal(clipboardWrites[0], text)

assert.ok(text.includes('Winess Agent v0.1.0'))
assert.ok(text.includes('Electron: 33.3.1 | Chromium: 130.0.0 | Node.js: 20.18.1 | V8: 13.0'))
assert.ok(text.includes('Cursor Agent (cursor-agent): ativo · v1.2.0 · ~/.local/bin/cursor-agent'))
assert.ok(text.includes('OpenAI Codex CLI (codex): cota atingida'))
assert.ok(text.includes('Claude Code (claude): desativado'))
assert.ok(text.includes('Antigravity CLI (agy): não encontrado'))
assert.ok(text.includes('Gemini CLI (gemini): não encontrado'))
assert.ok(text.includes('~/.winess/config.json (presente)'))
assert.ok(text.includes('~/.winess/MEMORY.md (ausente)'))
assert.ok(text.includes('***REDACTED***'))

for (const forbidden of [HOME, LIVE_TOKEN, VAULT_SECRET, 'SHOULD_NOT_READ_CONFIG', 'kimika', 'Kimika']) {
  assert.ok(!text.includes(forbidden), 'Texto diagnóstico vazou: ' + forbidden)
}

// Resiliência quando getKnownSecrets lança erro.
const { service: brokenVaultService } = makeService({
  getAgents: () => agents,
  getKnownSecrets: () => { throw new Error('cofre bloqueado') }
})
const resilient = brokenVaultService.buildDiagnosticText()
assert.ok(!resilient.includes(LIVE_TOKEN))
assert.ok(resilient.includes('***REDACTED***'))
`
  )
})
