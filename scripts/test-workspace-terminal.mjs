import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

const PRELUDE = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WorkspaceTerminalService } from '@root/src/main/terminal/service'
import {
  MAX_INPUT_CHARS,
  MAX_SCROLLBACK_CHARS,
  TerminalStreamEvent
} from '@root/src/shared/workspaceTerminal'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000, label = 'condition'): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timeout waiting for: ' + label)
    }
    await delay(20)
  }
}
`

function runDriver(body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-terminal-'))
  try {
    const driver = path.join(tmpRoot, 'driver.ts')
    const rel = path.relative(tmpRoot, ROOT_DIR).split(path.sep).join('/')
    fs.writeFileSync(driver, (PRELUDE + body).replaceAll('@root', rel), 'utf-8')

    const tsx = path.join(ROOT_DIR, 'node_modules/.bin/tsx')
    let res
    if (fs.existsSync(tsx)) {
      res = spawnSync(tsx, [driver], { cwd: ROOT_DIR, encoding: 'utf-8' })
    } else {
      const outDir = path.join(tmpRoot, 'compiled')
      const compiled = spawnSync(
        path.join(ROOT_DIR, 'node_modules/.bin/tsc'),
        [
          driver,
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
          '--skipLibCheck',
          'true'
        ],
        { cwd: ROOT_DIR, encoding: 'utf-8' }
      )
      assert.equal(compiled.status, 0, `tsc:\n${compiled.stdout}\n${compiled.stderr}`)
      const found = fs
        .readdirSync(outDir, { recursive: true })
        .find((f) => path.basename(String(f)) === 'driver.js')
      res = spawnSync(process.execPath, [path.join(outDir, String(found))], {
        cwd: ROOT_DIR,
        env: { ...process.env, NODE_PATH: path.join(ROOT_DIR, 'node_modules') },
        encoding: 'utf-8'
      })
    }
    assert.equal(res.status, 0, `driver:\n${res.stdout}\n${res.stderr}`)
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

test('abre sessão, executa comando, persiste cwd/env e captura exit code não-zero', () =>
  runDriver(`
async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-term-proj-'))
  const realWorkDir = fs.realpathSync(workDir)
  const events: TerminalStreamEvent[] = []
  const svc = new WorkspaceTerminalService({
    emitEvent: (evt) => events.push(evt),
    flushIntervalMs: 5
  })

  try {
    const snap = svc.openSession('p1', workDir)
    assert.equal(snap.status, 'running')
    assert.equal(snap.cwd, realWorkDir)
    assert.ok(snap.shell.length > 0)

    // 1. echo simples
    assert.deepEqual(svc.write('p1', snap.sessionId, 'echo ola-winess'), { ok: true })
    await waitFor(
      () => svc.getSnapshot('p1')?.isCommandRunning === false && (svc.getSnapshot('p1')?.output.includes('ola-winess') ?? false),
      5000,
      'echo ola-winess'
    )
    assert.equal(svc.getSnapshot('p1')?.lastExitCode, 0)

    // 2. persistência de cwd e env
    assert.deepEqual(svc.write('p1', snap.sessionId, 'mkdir sub && cd sub && export FOO=bar'), { ok: true })
    await waitFor(() => svc.getSnapshot('p1')?.isCommandRunning === false, 5000, 'cd sub')
    assert.equal(svc.getSnapshot('p1')?.cwd, path.join(realWorkDir, 'sub'))

    assert.deepEqual(svc.write('p1', snap.sessionId, 'pwd && echo $FOO'), { ok: true })
    await waitFor(
      () => svc.getSnapshot('p1')?.isCommandRunning === false && (svc.getSnapshot('p1')?.output.includes('bar') ?? false),
      5000,
      'pwd and FOO'
    )

    // 3. código de saída não-zero sem derrubar o shell
    assert.deepEqual(svc.write('p1', snap.sessionId, '(exit 7)'), { ok: true })
    await waitFor(() => svc.getSnapshot('p1')?.isCommandRunning === false && svc.getSnapshot('p1')?.lastExitCode === 7, 5000, 'exit 7')
    assert.equal(svc.getSnapshot('p1')?.status, 'running')
  } finally {
    svc.shutdownAll()
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}
main().catch((err) => { console.error(err); process.exit(1) })
`))

test('suporta stdin interativo e interrupt (Ctrl+C) mantendo o shell vivo', () =>
  runDriver(`
async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-term-stdin-'))
  const svc = new WorkspaceTerminalService({ flushIntervalMs: 5 })

  try {
    const snap = svc.openSession('p2', workDir)

    // 1. stdin durante execução
    assert.deepEqual(svc.write('p2', snap.sessionId, 'read linha && echo LIDO:$linha'), { ok: true })
    await waitFor(() => svc.getSnapshot('p2')?.isCommandRunning === true, 3000, 'read running')
    assert.deepEqual(svc.write('p2', snap.sessionId, 'abc'), { ok: true })
    await waitFor(
      () => svc.getSnapshot('p2')?.isCommandRunning === false && (svc.getSnapshot('p2')?.output.includes('LIDO:abc') ?? false),
      5000,
      'LIDO:abc'
    )

    // 2. interrupt (Ctrl+C) em sleep 10
    assert.deepEqual(svc.write('p2', snap.sessionId, 'sleep 10'), { ok: true })
    await waitFor(() => svc.getSnapshot('p2')?.isCommandRunning === true, 3000, 'sleep running')
    await delay(80)
    assert.deepEqual(svc.interrupt('p2', snap.sessionId), { ok: true })
    await waitFor(() => svc.getSnapshot('p2')?.isCommandRunning === false, 3000, 'sleep interrupted')
    assert.equal(svc.getSnapshot('p2')?.status, 'running')

    // shell continua vivo após Ctrl+C
    assert.deepEqual(svc.write('p2', snap.sessionId, 'echo vivo'), { ok: true })
    await waitFor(
      () => svc.getSnapshot('p2')?.isCommandRunning === false && (svc.getSnapshot('p2')?.output.includes('vivo') ?? false),
      5000,
      'echo vivo'
    )
  } finally {
    svc.shutdownAll()
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}
main().catch((err) => { console.error(err); process.exit(1) })
`))

test('respeita limites de scrollback, entrada máxima e encerramento de sessão', () =>
  runDriver(`
async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-term-limits-'))
  const svc = new WorkspaceTerminalService({ flushIntervalMs: 5 })

  try {
    const snap = svc.openSession('p3', workDir)

    // Entrada acima de MAX_INPUT_CHARS (16_384)
    const tooBig = 'x'.repeat(MAX_INPUT_CHARS + 1)
    const bigRes = svc.write('p3', snap.sessionId, tooBig)
    assert.equal(bigRes.ok, false)

    // Saída acima de MAX_SCROLLBACK_CHARS (200_000)
    const cmd = "node -e \\"process.stdout.write('A'.repeat(210000))\\""
    assert.deepEqual(svc.write('p3', snap.sessionId, cmd), { ok: true })
    await waitFor(() => svc.getSnapshot('p3')?.isCommandRunning === false, 8000, 'large output')

    const after = svc.getSnapshot('p3')!
    assert.equal(after.truncated, true)
    assert.ok(after.output.length <= MAX_SCROLLBACK_CHARS)

    // Limpeza e fechamento
    svc.closeProjectSession('p3')
    assert.equal(svc.getSnapshot('p3'), null)
  } finally {
    svc.shutdownAll()
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}
main().catch((err) => { console.error(err); process.exit(1) })
`))
