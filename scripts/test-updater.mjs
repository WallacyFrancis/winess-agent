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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-updater-${prefix}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  return { tmpRoot, tmpHome }
}

function driverPrelude(tmpRoot) {
  return `
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  MAC_SIGNED,
  RELEASES_URL,
  UpdaterService,
  formatUpdaterError,
  isManualOnlyUpdate,
  normalizeReleaseNotes,
  type AutoUpdaterLike
} from '${relFrom(tmpRoot, 'src/main/updater')}'
import type { UpdaterState } from '${relFrom(tmpRoot, 'src/shared/updater')}'

class FakeAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  checkCalls = 0
  downloadCalls = 0
  quitAndInstallCalls: Array<{ isSilent?: boolean; isForceRunAfter?: boolean }> = []
  checkImpl: () => Promise<unknown> = async () => ({})
  downloadImpl: () => Promise<unknown> = async () => ({})

  async checkForUpdates(): Promise<unknown> {
    this.checkCalls += 1
    return this.checkImpl()
  }

  async downloadUpdate(): Promise<unknown> {
    this.downloadCalls += 1
    return this.downloadImpl()
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.quitAndInstallCalls.push({ isSilent, isForceRunAfter })
  }
}
`
}

test('isManualOnlyUpdate detecta macOS sem assinatura e Linux .deb vs AppImage', () => {
  const { tmpRoot, tmpHome } = setup('manual-only')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
assert.equal(MAC_SIGNED, false)
assert.equal(isManualOnlyUpdate('darwin', {}), true)
assert.equal(isManualOnlyUpdate('linux', {}), true)
assert.equal(isManualOnlyUpdate('linux', { APPIMAGE: '/tmp/Winess-Agent.AppImage' }), false)
assert.equal(isManualOnlyUpdate('win32', {}), false)
`
  )
})

test('dev mode bloqueia check, download e install sem chamar autoUpdater', () => {
  const { tmpRoot, tmpHome } = setup('dev-guard')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
async function main() {
  const fakeUpdater = new FakeAutoUpdater()
  const openedUrls: string[] = []
  let markedQuitting = 0
  const service = new UpdaterService({
    isPackaged: false,
    appVersion: '0.1.0',
    platform: 'linux',
    env: { APPIMAGE: '/tmp/Winess.AppImage' },
    autoUpdater: fakeUpdater,
    openExternal: async (url) => {
      openedUrls.push(url)
    },
    markQuitting: () => {
      markedQuitting += 1
    }
  })

  assert.deepEqual(service.getState(), {
    status: 'dev',
    currentVersion: '0.1.0',
    manualOnly: false
  })

  const checkRes = await service.check()
  assert.equal(checkRes.ok, false)
  assert.equal(fakeUpdater.checkCalls, 0)

  const dlRes = await service.download()
  assert.equal(dlRes.ok, false)
  assert.equal(fakeUpdater.downloadCalls, 0)

  const installRes = await service.install()
  assert.equal(installRes.ok, false)
  assert.equal(markedQuitting, 0)
  assert.equal(fakeUpdater.quitAndInstallCalls.length, 0)

  const openRes = await service.openReleases()
  assert.equal(openRes.ok, true)
  assert.deepEqual(openedUrls, [RELEASES_URL])
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
`
  )
})

test('transições completas: idle -> checking -> available -> downloading -> ready -> install', () => {
  const { tmpRoot, tmpHome } = setup('flow')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
async function main() {
  const fakeUpdater = new FakeAutoUpdater()
  const events: UpdaterState[] = []
  const callOrder: string[] = []
  const fixedNow = new Date('2026-12-23T19:00:00.000Z')

  fakeUpdater.checkImpl = async () => {
    fakeUpdater.emit('checking-for-update')
    fakeUpdater.emit('update-available', {
      version: '0.2.0',
      releaseName: 'v0.2.0',
      releaseNotes: [{ note: 'Correções e melhorias' }]
    })
  }

  fakeUpdater.downloadImpl = async () => {
    fakeUpdater.emit('download-progress', {
      percent: 42.5,
      bytesPerSecond: 2048000,
      transferred: 5000000,
      total: 12000000
    })
    fakeUpdater.emit('update-downloaded', {
      version: '0.2.0',
      releaseName: 'v0.2.0'
    })
  }

  const service = new UpdaterService({
    isPackaged: true,
    appVersion: '0.1.0',
    platform: 'win32',
    env: {},
    autoUpdater: fakeUpdater,
    openExternal: async () => {},
    markQuitting: () => {
      callOrder.push('markQuitting')
    },
    scheduleImmediate: (fn) => {
      callOrder.push('scheduleImmediate')
      fn()
    },
    onStateChange: (s) => events.push(s),
    now: () => fixedNow
  })

  assert.equal(service.getState().status, 'idle')

  // install before ready fails
  const earlyInstall = await service.install()
  assert.equal(earlyInstall.ok, false)

  const checkRes = await service.check()
  assert.equal(checkRes.ok, true)
  assert.equal(service.getState().status, 'available')
  assert.equal(service.getState().latestVersion, '0.2.0')
  assert.equal(service.getState().releaseNotes, 'Correções e melhorias')
  assert.equal(service.getState().checkedAt, '2026-12-23T19:00:00.000Z')

  const dlRes = await service.download()
  assert.equal(dlRes.ok, true)
  assert.equal(service.getState().status, 'ready')
  assert.equal(service.getState().percent, 100)

  const installRes = await service.install()
  assert.equal(installRes.ok, true)
  assert.deepEqual(callOrder, ['markQuitting', 'scheduleImmediate'])
  assert.deepEqual(fakeUpdater.quitAndInstallCalls, [{ isSilent: false, isForceRunAfter: true }])
  assert.ok(events.some((e) => e.status === 'downloading' && e.percent === 42.5))
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
`
  )
})

test('manualOnly abre RELEASES_URL no download e erros são tratados sem crash', () => {
  const { tmpRoot, tmpHome } = setup('manual-and-error')
  runTsDriver(
    tmpRoot,
    tmpHome,
    `${driverPrelude(tmpRoot)}
async function main() {
  const fakeUpdater = new FakeAutoUpdater()
  const openedUrls: string[] = []
  const errorsLogged: unknown[] = []

  const service = new UpdaterService({
    isPackaged: true,
    appVersion: '0.1.0',
    platform: 'linux',
    env: {}, // sem APPIMAGE -> manualOnly = true
    autoUpdater: fakeUpdater,
    openExternal: async (url) => {
      openedUrls.push(url)
    },
    markQuitting: () => {},
    logger: {
      info: () => {},
      warn: () => {},
      error: (...args) => errorsLogged.push(args)
    }
  })

  assert.equal(service.getState().manualOnly, true)

  const dlRes = await service.download()
  assert.equal(dlRes.ok, true)
  assert.equal(fakeUpdater.downloadCalls, 0)
  assert.deepEqual(openedUrls, [RELEASES_URL])

  fakeUpdater.checkImpl = async () => {
    throw new Error('net::ERR_INTERNET_DISCONNECTED\\nstack line')
  }
  const checkErr = await service.check()
  assert.equal(checkErr.ok, false)
  assert.equal(service.getState().status, 'error')
  assert.equal(service.getState().error, 'net::ERR_INTERNET_DISCONNECTED')
  assert.equal(errorsLogged.length, 1)

  assert.equal(normalizeReleaseNotes('  Notas  '), 'Notas')
  assert.equal(normalizeReleaseNotes([{ note: 'A' }, { note: 'B' }]), 'A\\n\\nB')
  assert.equal(normalizeReleaseNotes(null), undefined)
  assert.equal(formatUpdaterError(new Error('Linha 1\\nLinha 2')), 'Linha 1')
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
`
  )
})

function runScenario(prefix, body) {
  const { tmpRoot, tmpHome } = setup(prefix)
  try {
    runTsDriver(
      tmpRoot,
      tmpHome,
      `${driverPrelude(tmpRoot)}
class FakeTimers {
  private nextId = 0
  timeouts = new Map<number, { fn: () => void; ms: number }>()
  intervals = new Map<number, { fn: () => void; ms: number }>()
  unrefCalls = 0
  private handle(id: number) {
    return { id, unref: () => { this.unrefCalls += 1 } }
  }
  setTimeout = (fn: () => void, ms: number) => {
    this.timeouts.set(++this.nextId, { fn, ms })
    return this.handle(this.nextId)
  }
  setInterval = (fn: () => void, ms: number) => {
    this.intervals.set(++this.nextId, { fn, ms })
    return this.handle(this.nextId)
  }
  clearTimeout = (handle: unknown) => { this.timeouts.delete((handle as { id: number }).id) }
  clearInterval = (handle: unknown) => { this.intervals.delete((handle as { id: number }).id) }
}

function createService(overrides: Partial<ConstructorParameters<typeof UpdaterService>[0]> = {}) {
  const fake = new FakeAutoUpdater()
  const timers = new FakeTimers()
  const events: UpdaterState[] = []
  const service = new UpdaterService({
    isPackaged: true,
    appVersion: '0.1.0',
    platform: 'win32',
    env: {},
    autoUpdater: fake,
    openExternal: async () => {},
    markQuitting: () => {},
    onStateChange: (s) => events.push(s),
    timers,
    ...overrides
  })
  return { fake, timers, events, service }
}

// Simula o electron-updater: emite o evento e resolve a promise da checagem.
const announce = (fake: FakeAutoUpdater) => async () => {
  fake.emit('checking-for-update')
  fake.emit('update-available', { version: '0.2.0' })
  return {}
}
const failCheck = (fake: FakeAutoUpdater) => async () => {
  fake.emit('checking-for-update')
  const err = new Error('net::ERR_INTERNET_DISCONNECTED')
  fake.emit('error', err)
  throw err
}
const flush = () => new Promise((resolve) => setImmediate(resolve))

async function main() {
${body}
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

test('start agenda 5 s e 6 h sem duplicar, e dispose limpa tudo', () => {
  runScenario(
    'schedule',
    `
  const { fake, timers, service } = createService()
  service.start()
  service.start()
  assert.deepEqual([...timers.timeouts.values()].map((t) => t.ms), [5000])
  assert.deepEqual([...timers.intervals.values()].map((t) => t.ms), [6 * 60 * 60 * 1000])
  assert.equal(timers.unrefCalls, 2)

  const [startup] = [...timers.timeouts.values()]
  const [interval] = [...timers.intervals.values()]
  startup.fn()
  await flush()
  interval.fn()
  await flush()
  assert.equal(fake.checkCalls, 2)

  service.dispose()
  service.dispose()
  assert.equal(timers.timeouts.size, 0)
  assert.equal(timers.intervals.size, 0)
  interval.fn()
  await service.check({ silent: true })
  service.start()
  assert.equal(fake.checkCalls, 2)
  assert.equal(timers.intervals.size, 0)

  const dev = createService({ isPackaged: false })
  dev.service.start()
  assert.equal(dev.timers.timeouts.size, 0)
  assert.equal(dev.timers.intervals.size, 0)
`
  )
})

test('falha silenciosa preserva o estado anterior; falha manual publica erro', () => {
  runScenario(
    'silent-failure',
    `
  const { fake, events, service } = createService()
  fake.checkImpl = announce(fake)
  await service.check({ silent: true })
  assert.deepEqual(events.map((e) => e.status), ['available'])

  fake.checkImpl = failCheck(fake)
  const silent = await service.check({ silent: true })
  assert.equal(silent.ok, false)
  assert.equal(service.getState().status, 'available')
  assert.equal(events.length, 1)

  const manual = await service.check()
  assert.equal(manual.ok, false)
  assert.equal(service.getState().status, 'error')
`
  )
})

test('ready e downloading não são rebaixados, nem por evento atrasado', () => {
  runScenario(
    'no-downgrade',
    `
  const { fake, service } = createService()
  fake.checkImpl = announce(fake)
  await service.check()

  let finishDownload = () => {}
  fake.downloadImpl = () => new Promise<void>((resolve) => { finishDownload = () => resolve() })
  const download = service.download()

  for (const silent of [true, false]) {
    assert.equal((await service.check({ silent })).ok, true)
  }
  assert.equal(fake.checkCalls, 1)
  fake.emit('checking-for-update')
  fake.emit('update-available', { version: '0.3.0' })
  fake.emit('update-not-available', { version: '0.1.0' })
  assert.equal(service.getState().status, 'downloading')

  fake.emit('update-downloaded', { version: '0.2.0' })
  finishDownload()
  await download

  for (const silent of [true, false]) {
    await service.check({ silent })
  }
  assert.equal(fake.checkCalls, 1)
  fake.emit('update-available', { version: '0.3.0' })
  fake.emit('update-not-available', { version: '0.1.0' })
  assert.equal(service.getState().status, 'ready')
  assert.equal(service.getState().latestVersion, '0.2.0')
`
  )
})

test('checagem manual durante a silenciosa torna o resultado visível', () => {
  runScenario(
    'silent-then-manual',
    `
  const { fake, service } = createService()
  let rejectCheck = (_err: Error) => {}
  const shared = new Promise<unknown>((_resolve, reject) => { rejectCheck = reject })
  fake.checkImpl = () => shared

  const silent = service.check({ silent: true })
  assert.equal(service.getState().status, 'idle')
  const manual = service.check()
  assert.equal(service.getState().status, 'checking')

  const err = new Error('net::ERR_TIMED_OUT')
  fake.emit('error', err)
  rejectCheck(err)
  await Promise.all([silent, manual])
  assert.equal(service.getState().status, 'error')
  assert.equal(service.getState().error, 'net::ERR_TIMED_OUT')
`
  )
})

test('retorno null não trava em checking', () => {
  runScenario(
    'inactive',
    `
  const { fake, events, service } = createService()
  fake.checkImpl = async () => null

  assert.equal((await service.check({ silent: true })).ok, true)
  assert.equal(service.getState().status, 'idle')
  assert.equal(events.length, 0)

  const manual = await service.check()
  assert.equal(manual.ok, false)
  assert.equal(service.getState().status, 'error')
  assert.equal(service.getState().error, 'Atualização automática indisponível nesta instalação.')
`
  )
})

test('instalação .deb chega a available com manualOnly', () => {
  runScenario(
    'deb',
    `
  const { fake, service } = createService({ platform: 'linux', env: {} })
  fake.checkImpl = announce(fake)
  await service.check({ silent: true })
  assert.equal(service.getState().status, 'available')
  assert.equal(service.getState().manualOnly, true)
`
  )
})
