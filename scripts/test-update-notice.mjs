import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

/** Compila o driver TypeScript com o tsc do repositório e o executa fora dele. */
function runTsDriver(name, body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-update-notice-${name}-`))
  const rel = (repoSubPath) =>
    path.relative(tmpRoot, path.join(ROOT_DIR, repoSubPath)).replace(/\\/g, '/')
  try {
    const driverPath = path.join(tmpRoot, 'driver.ts')
    fs.writeFileSync(driverPath, body(rel), 'utf-8')

    const outDir = path.join(tmpRoot, 'compiled')
    const compileRes = spawnSync(
      process.execPath,
      [
        path.join(ROOT_DIR, 'node_modules/typescript/bin/tsc'),
        driverPath,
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

    const findDriverJs = (dir) => {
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
      env: { ...process.env, NODE_PATH: path.join(ROOT_DIR, 'node_modules') },
      encoding: 'utf-8'
    })
    assert.equal(
      runRes.status,
      0,
      `Driver execution failed:\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

const read = (repoSubPath) => fs.readFileSync(path.join(ROOT_DIR, repoSubPath), 'utf-8')

const prelude = (rel) => `
import assert from 'node:assert/strict'
import {
  getNoticeContent,
  getUpdateBadge,
  isNoticeDismissed,
  nextPendingUpdate,
  parseDismissal,
  subscribeUpdaterStatus,
  type PendingUpdate
} from '${rel('src/renderer/src/components/updates/updateNoticeUtils')}'
import type { UpdaterState, UpdaterStatus } from '${rel('src/shared/updater')}'

const state = (status: UpdaterStatus, extra: Partial<UpdaterState> = {}): UpdaterState => ({
  status,
  currentVersion: '1.0.0',
  latestVersion: '1.1.0',
  manualOnly: false,
  ...extra
})
const pending = (stage: PendingUpdate['stage'], extra: Partial<PendingUpdate> = {}): PendingUpdate => ({
  version: '1.1.0',
  stage,
  manualOnly: false,
  ...extra
})
`

test('nextPendingUpdate cobre todas as transições', () => {
  runTsDriver(
    'transitions',
    (rel) => `${prelude(rel)}
assert.deepEqual(nextPendingUpdate(null, state('available')), pending('available'))
assert.deepEqual(
  nextPendingUpdate(null, state('downloading', { percent: 41.6 })),
  pending('downloading', { percent: 42 })
)
assert.deepEqual(nextPendingUpdate(pending('downloading'), state('ready')), pending('ready'))

for (const status of ['checking', 'error', 'idle'] as const) {
  assert.equal(nextPendingUpdate(null, state(status)), null)
  assert.deepEqual(nextPendingUpdate(pending('available'), state(status)), pending('available'))
  assert.deepEqual(nextPendingUpdate(pending('ready'), state(status)), pending('ready'))
  assert.deepEqual(
    nextPendingUpdate(pending('downloading', { percent: 10 }), state(status)),
    pending('available')
  )
}

for (const status of ['none', 'dev'] as const) {
  assert.equal(nextPendingUpdate(pending('available'), state(status)), null)
}
`
  )
})

test('dispensa: esconde a versão, reaparece em ready e ignora valor inválido', () => {
  runTsDriver(
    'dismissal',
    (rel) => `${prelude(rel)}
const early = parseDismissal(JSON.stringify({ version: '1.1.0', stage: 'available' }))
assert.equal(isNoticeDismissed(pending('available'), early), true)
assert.equal(isNoticeDismissed(pending('downloading'), early), true)
assert.equal(isNoticeDismissed(pending('ready'), early), false)

const final = parseDismissal(JSON.stringify({ version: '1.1.0', stage: 'ready' }))
for (const stage of ['available', 'downloading', 'ready'] as const) {
  assert.equal(isNoticeDismissed(pending(stage), final), true)
  assert.equal(isNoticeDismissed(pending(stage, { version: '1.2.0' }), final), false)
}
assert.equal(isNoticeDismissed(pending('available'), null), false)

for (const raw of [null, '', '{', 'null', '42', '{}', '{"version":"1.1.0"}', '{"version":1,"stage":"ready"}', '{"version":"1.1.0","stage":"other"}']) {
  assert.equal(parseDismissal(raw), null, String(raw))
}
`
  )
})

test('banner: textos, ações e botão ocupado conforme o estágio', () => {
  runTsDriver(
    'banner',
    (rel) => `${prelude(rel)}
import { UpdateBanner } from '${rel('src/renderer/src/components/updates/UpdateBanner')}'

// O driver fica fora do repositório: react só resolve em tempo de execução, via NODE_PATH.
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const cases: Array<[PendingUpdate, string, string, string]> = [
  [pending('available'), 'Nova versão v1.1.0 disponível', 'Baixar', 'download'],
  [
    pending('available', { manualOnly: true }),
    'Nova versão v1.1.0 disponível para instalação manual',
    'Abrir releases',
    'releases'
  ],
  [pending('downloading', { percent: 42 }), 'Baixando v1.1.0…', 'Ver detalhes', 'details'],
  [pending('ready'), 'Atualização v1.1.0 pronta para instalar', 'Ver e instalar', 'details']
]

const render = (value: PendingUpdate, busy = false): string =>
  renderToStaticMarkup(
    createElement(UpdateBanner, { pending: value, busy, onAction: () => {}, onDismiss: () => {} })
  )

for (const [value, message, actionLabel, action] of cases) {
  assert.equal(getNoticeContent(value).action, action)
  const html = render(value)
  assert.ok(html.includes('>' + message + '</span>'), html)
  assert.ok(html.includes('>' + actionLabel + '</button>'), html)
  assert.ok(html.includes('aria-label="Dispensar aviso de atualização"'))
}

const downloading = render(pending('downloading', { percent: 42 }), true)
assert.ok(downloading.includes('>42%</span>'))
assert.ok(!/role="status"[^>]*>[^<]*42%/.test(downloading))
assert.ok(!downloading.includes('disabled=""'))
assert.ok(render(pending('available'), true).includes('disabled=""'))

assert.deepEqual(getUpdateBadge(pending('available')), {
  label: 'atualização v1.1.0 disponível',
  dotClass: 'bg-[var(--accent)]'
})
assert.deepEqual(getUpdateBadge(pending('ready')), {
  label: 'atualização v1.1.0 pronta',
  dotClass: 'bg-[var(--green)]'
})
`
  )
})

test('subscribeUpdaterStatus: snapshot antigo não sobrescreve evento', () => {
  runTsDriver(
    'subscribe',
    (rel) => `${prelude(rel)}
const flush = () => new Promise((resolve) => setImmediate(resolve))

function fakeSource() {
  const calls: string[] = []
  let emit = (_state: UpdaterState): void => {}
  let resolveState = (_state: UpdaterState): void => {}
  return {
    calls,
    emit: (value: UpdaterState) => emit(value),
    resolveState: (value: UpdaterState) => resolveState(value),
    source: {
      getState: () => {
        calls.push('getState')
        return new Promise<UpdaterState>((resolve) => { resolveState = resolve })
      },
      onStatus: (callback: (value: UpdaterState) => void) => {
        calls.push('onStatus')
        emit = callback
        return () => { calls.push('unsubscribe') }
      }
    }
  }
}

async function main() {
  const snapshotOnly = fakeSource()
  const first: UpdaterStatus[] = []
  subscribeUpdaterStatus(snapshotOnly.source, (s) => first.push(s.status))
  assert.deepEqual(snapshotOnly.calls, ['onStatus', 'getState'])
  snapshotOnly.resolveState(state('available'))
  await flush()
  assert.deepEqual(first, ['available'])

  const eventFirst = fakeSource()
  const second: UpdaterStatus[] = []
  const unsubscribe = subscribeUpdaterStatus(eventFirst.source, (s) => second.push(s.status))
  eventFirst.emit(state('ready'))
  eventFirst.resolveState(state('available'))
  await flush()
  assert.deepEqual(second, ['ready'])

  unsubscribe()
  eventFirst.emit(state('none'))
  assert.deepEqual(second, ['ready'])
  assert.ok(eventFirst.calls.includes('unsubscribe'))
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
`
  )
})

test('auditoria estática: ligações no app, dispose no encerramento e banner sem cor fixa', () => {
  const app = read('src/renderer/src/App.tsx')
  assert.match(app, /useUpdateNotice\(\)/)
  assert.match(app, /<UpdateBanner/)
  assert.match(app, /pendingUpdate=\{pendingUpdate\}/)

  for (const file of [
    'src/renderer/src/components/Header.tsx',
    'src/renderer/src/components/Sidebar.tsx',
    'src/renderer/src/components/settings/SettingsNav.tsx'
  ]) {
    assert.match(read(file), /getUpdateBadge\(pendingUpdate\)/, file)
  }

  const main = read('src/main/index.ts')
  const willQuit = main.slice(main.indexOf("app.on('will-quit'"))
  assert.match(willQuit, /updaterService\?\.dispose\(\)/)

  const banner = read('src/renderer/src/components/updates/UpdateBanner.tsx')
  assert.doesNotMatch(banner, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/)

  assert.doesNotMatch(
    read('src/renderer/src/components/settings/AboutSettings.tsx'),
    /Atualização pronta para instalar|prevUpdaterStatusRef/
  )
})
