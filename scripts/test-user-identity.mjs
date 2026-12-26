import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

/** Compila o driver TypeScript com o tsc do repositório e o executa sob um HOME temporário. */
function runTsDriver(tmpRoot, tmpHome, driverSource) {
  const driverPath = path.join(tmpRoot, 'driver.ts')
  fs.writeFileSync(driverPath, driverSource, 'utf-8')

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
    env: {
      ...process.env,
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      NODE_PATH: path.join(ROOT_DIR, 'node_modules')
    },
    encoding: 'utf-8'
  })
  assert.equal(
    runRes.status,
    0,
    `Driver execution failed:\nSTDOUT:\n${runRes.stdout}\nSTDERR:\n${runRes.stderr}`
  )
}

function withTempHome(name, body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-identity-${name}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const rel = (repoSubPath) =>
    path.relative(tmpRoot, path.join(ROOT_DIR, repoSubPath)).replace(/\\/g, '/')
  try {
    runTsDriver(tmpRoot, tmpHome, body(rel))
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

const read = (repoSubPath) => fs.readFileSync(path.join(ROOT_DIR, repoSubPath), 'utf-8')

test('detectUserDisplayName: basename do HOME em Linux/Windows com fallback para o usuário do SO', () => {
  withTempHome(
    'detect',
    (rel) => `
import assert from 'node:assert/strict'
import { detectUserDisplayName } from '${rel('src/main/system/userName')}'

const run = (platform: NodeJS.Platform, home: string, user = 'fallback-user') =>
  detectUserDisplayName({ platform, homedir: () => home, username: () => user })
const fail = (): string => { throw new Error('indisponível') }

assert.equal(run('linux', '/home/dev-user'), 'dev-user')
assert.equal(run('linux', '/home/dev-user///'), 'dev-user')
assert.equal(run('win32', 'C:\\\\Users\\\\Alex\\\\'), 'Alex')
assert.equal(run('win32', 'C:\\\\Users\\\\\\\\Alex'), 'Alex')
assert.equal(run('linux', '/home/José da Silva'), 'José da Silva')

for (const [platform, home] of [
  ['linux', '/'],
  ['linux', ''],
  ['linux', '.'],
  ['linux', '/home/..'],
  ['win32', 'C:\\\\'],
  ['win32', 'H:\\\\'],
  ['win32', '']
] as Array<[NodeJS.Platform, string]>) {
  assert.equal(run(platform, home), 'fallback-user', platform + ' ' + JSON.stringify(home))
}

assert.equal(
  detectUserDisplayName({ platform: 'linux', homedir: fail, username: () => 'dev-user' }),
  'dev-user'
)
assert.equal(
  detectUserDisplayName({ platform: 'linux', homedir: () => '/home/Alex', username: fail }),
  'Alex'
)
assert.equal(detectUserDisplayName({ platform: 'linux', homedir: fail, username: fail }), '')
assert.equal(typeof detectUserDisplayName(), 'string')
`
  )
})

test('normalizeUserDisplayName e resolveUserDisplay: limpeza, limite, rótulo e inicial', () => {
  withTempHome(
    'normalize',
    (rel) => `
import assert from 'node:assert/strict'
import {
  normalizeUserDisplayName as norm,
  resolveUserDisplay,
  validateUserDisplayName
} from '${rel('src/shared/userProfile')}'

for (const raw of [undefined, null, 42, {}, []]) {
  assert.equal(norm(raw), '')
  assert.throws(() => validateUserDisplayName(raw), /Nome inválido/)
}
assert.equal(validateUserDisplayName('  Alex  '), 'Alex')
assert.equal(norm('Alex\\n\\tDev\\u0000'), 'Alex Dev')
assert.equal(norm('\\u202EAl\\u200Bex\\uFEFF\\u2066'), 'Alex')
assert.equal(norm('  dev    user  '), 'dev user')
assert.equal(norm("Ana-Maria D'Ávila"), "Ana-Maria D'Ávila")
assert.equal(norm('e\\u0301rica'), 'érica')
assert.equal(norm('\\u200D\\u200D'), '')

const family = '\\u{1F468}\\u200D\\u{1F469}'
assert.equal(norm(family), family)

assert.equal(norm('a'.repeat(40)), 'a'.repeat(40))
assert.equal(norm('a'.repeat(41)), 'a'.repeat(40))
assert.equal(norm('a'.repeat(39) + ' b'), 'a'.repeat(39))
assert.equal(norm('a'.repeat(39) + '\\u{1F600}x'), 'a'.repeat(39) + '\\u{1F600}')

for (const raw of ['  x  y ', 'a'.repeat(39) + ' bc', '\\u202Eabc', 'e\\u0301']) {
  assert.equal(norm(norm(raw)), norm(raw))
}

assert.deepEqual(resolveUserDisplay('Alex'), { label: 'Alex', initial: 'A' })
assert.deepEqual(resolveUserDisplay('dev-user'), { label: 'dev-user', initial: 'D' })
assert.equal(resolveUserDisplay('érica').initial, 'É')
assert.equal(resolveUserDisplay('ß').initial, 'S')
assert.equal(resolveUserDisplay('\\u{1F600} Alex').initial, '\\u{1F600}')
for (const raw of [undefined, '', '   ']) {
  assert.deepEqual(resolveUserDisplay(raw), { label: 'Usuário', initial: 'U' })
}
`
  )
})

test('storage: leitura, atualização e initializeSetup preservam userDisplayName', () => {
  withTempHome(
    'storage',
    (rel) => `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CONFIG_PATH, storageManager } from '${rel('src/main/storage')}'

const file = () => fs.readFileSync(CONFIG_PATH, 'utf-8')
const onDisk = () => JSON.parse(file())
const writeConfig = (patch: Record<string, unknown>) =>
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...onDisk(), ...patch }, null, 2), 'utf-8')

assert.throws(() => storageManager.updateUserDisplayName('Alex'), /configuração inicial/)

const first = storageManager.initializeSetup(['claude'], [])
assert.ok(!('userDisplayName' in first))

// Sem o campo, a leitura não reescreve o arquivo.
storageManager.getConfig()
const before = file()
assert.equal(storageManager.getConfig()?.userDisplayName, undefined)
assert.equal(file(), before)

writeConfig({ userDisplayName: '  Alex \\n Dev ' })
assert.equal(storageManager.getConfig()?.userDisplayName, 'Alex Dev')
assert.equal(onDisk().userDisplayName, 'Alex Dev')

for (const bad of [42, null, { name: 'Alex' }]) {
  writeConfig({ userDisplayName: bad })
  assert.equal(storageManager.getConfig()?.userDisplayName, undefined)
  assert.ok(!('userDisplayName' in onDisk()))
}

writeConfig({ userDisplayName: '' })
assert.equal(storageManager.getConfig()?.userDisplayName, '')

const intact = file()
assert.throws(() => storageManager.updateUserDisplayName(7), /Nome inválido/)
assert.equal(file(), intact)

writeConfig({ routingMode: 'MANUAL', activeProjectId: 'proj-1' })
const priority = onDisk().agentPriority
const updated = storageManager.updateUserDisplayName('  Alex  ')
assert.equal(updated.userDisplayName, 'Alex')
assert.equal(updated.routingMode, 'MANUAL')
assert.equal(updated.activeProjectId, 'proj-1')
assert.deepEqual(updated.agentPriority, priority)

assert.equal(storageManager.initializeSetup(['claude'], []).userDisplayName, 'Alex')
assert.equal(
  storageManager.initializeSetup(['claude'], [], undefined, 'dev-user').userDisplayName,
  'dev-user'
)
assert.equal(storageManager.initializeSetup(['claude'], [], undefined, '').userDisplayName, '')
assert.equal(onDisk().userDisplayName, '')
`
  )
})

test('UserAvatar e UserIdentityStep renderizam nas duas variantes', () => {
  withTempHome(
    'render',
    (rel) => `
import assert from 'node:assert/strict'
import { UserAvatar } from '${rel('src/renderer/src/components/UserAvatar')}'
import { UserIdentityStep } from '${rel('src/renderer/src/components/UserIdentityStep')}'

// O driver fica fora do repositório: react só resolve em tempo de execução, via NODE_PATH.
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const avatar = renderToStaticMarkup(createElement(UserAvatar, { initial: 'A', title: 'Alex' }))
assert.ok(avatar.includes('>A<') && avatar.includes('title="Alex"'))

const noop = async (): Promise<void> => {}
const onboarding = renderToStaticMarkup(
  createElement(UserIdentityStep, {
    initialName: 'dev-user',
    suggestedName: 'dev-user',
    stepLabel: 'Etapa 1 de 2',
    onSubmit: noop
  })
)
for (const text of [
  'Como podemos chamar você?',
  'Seu nome',
  'value="dev-user"',
  'maxLength="40"',
  'Sugerimos o nome de usuário deste computador',
  '~/.winess/config.json',
  'Etapa 1 de 2',
  'Continuar',
  '<form'
]) {
  assert.ok(onboarding.includes(text), 'faltou: ' + text)
}
assert.ok(!onboarding.includes('Agora não'))

const standalone = renderToStaticMarkup(
  createElement(UserIdentityStep, {
    initialName: '',
    suggestedName: '',
    onSubmit: noop,
    onSkip: noop
  })
)
assert.ok(standalone.includes('Salvar') && standalone.includes('Agora não'))
assert.ok(standalone.includes('Digite como prefere ser chamado.'))
assert.ok(standalone.includes('Se deixar em branco, usaremos “Usuário”.'))
assert.ok(!standalone.includes('Continuar') && !standalone.includes('Etapa '))
`
  )
})

test('ligações: Sidebar, preload e IPC usam o nome persistido', () => {
  const sidebar = read('src/renderer/src/components/Sidebar.tsx')
  assert.ok(sidebar.includes('resolveUserDisplay(userDisplayName)'))
  assert.equal(sidebar.match(/<UserAvatar/g)?.length, 2)
  assert.ok(!/>\s*Usuário\s*</.test(sidebar), 'rodapé ainda fixo em "Usuário"')

  assert.ok(
    read('src/renderer/src/components/ChatWindow.tsx').includes(
      'userDisplayName={config?.userDisplayName}'
    )
  )

  for (const preload of ['src/preload/index.ts', 'src/preload/index.d.ts']) {
    const source = read(preload)
    assert.ok(source.includes('setUserDisplayName: (name: string)'), preload)
    assert.ok(source.includes('suggestedUserName: string'), preload)
    assert.ok(source.includes('userDisplayName?: string'), preload)
  }
  assert.ok(read('src/preload/index.ts').includes("'winess:set-user-display-name'"))

  const main = read('src/main/index.ts')
  const handler = main.slice(main.indexOf("'winess:set-user-display-name'"))
  assert.ok(handler.slice(0, 200).includes('assertAuthorizedMainFrame(event)'))
  assert.ok(main.includes('suggestedUserName: detectUserDisplayName()'))

  const app = read('src/renderer/src/App.tsx')
  assert.ok(app.includes('config.userDisplayName === undefined'))
  assert.ok(app.includes('window.winessAPI.setUserDisplayName('))
})
