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
import {
  BROWSER_PARTITION,
  isAllowedBrowserUrl,
  normalizeBrowserUrlInput
} from '@root/src/shared/workspaceBrowser'
`

function runDriver(body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-browser-'))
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

test('normalizeBrowserUrlInput normaliza URLs locais e externas corretamente', () =>
  runDriver(`
assert.equal(BROWSER_PARTITION, 'persist:winess-browser')

assert.deepEqual(normalizeBrowserUrlInput('localhost:3000'), {
  ok: true,
  url: 'http://localhost:3000/'
})
assert.deepEqual(normalizeBrowserUrlInput(':5173/app'), {
  ok: true,
  url: 'http://localhost:5173/app'
})
assert.deepEqual(normalizeBrowserUrlInput('127.0.0.1:8080'), {
  ok: true,
  url: 'http://127.0.0.1:8080/'
})
assert.deepEqual(normalizeBrowserUrlInput('meuhub:4000'), {
  ok: true,
  url: 'http://meuhub:4000/'
})
assert.deepEqual(normalizeBrowserUrlInput('electronjs.org/docs'), {
  ok: true,
  url: 'https://electronjs.org/docs'
})
assert.deepEqual(normalizeBrowserUrlInput('http://example.com'), {
  ok: true,
  url: 'http://example.com/'
})
`))

test('normalizeBrowserUrlInput e isAllowedBrowserUrl rejeitam esquemas e entradas inválidas', () =>
  runDriver(`
const invalidInputs = [
  '',
  '   ',
  'file:///etc/passwd',
  'javascript:alert(1)',
  'data:text/html,<h1>x</h1>',
  'winess-lib://file/a',
  'chrome://settings',
  'about:blank',
  'blob:https://example.com/123',
  'https://example.com/a b',
  'https://example.com/' + 'a'.repeat(2050)
]

for (const input of invalidInputs) {
  const res = normalizeBrowserUrlInput(input)
  assert.equal(res.ok, false, 'Deveria rejeitar: ' + input)
  assert.equal(isAllowedBrowserUrl(input), false, 'isAllowedBrowserUrl deveria rejeitar: ' + input)
}

assert.equal(isAllowedBrowserUrl('https://vite.dev/'), true)
assert.equal(isAllowedBrowserUrl('http://localhost:3000/'), true)
`))

test('verificação estática: sem SectionPlaceholder, sem "em breve" e sem hex literal na UI do workspace', () => {
  const sectionPlaceholderPath = path.join(
    ROOT_DIR,
    'src/renderer/src/components/SectionPlaceholder.tsx'
  )
  assert.equal(fs.existsSync(sectionPlaceholderPath), false, 'SectionPlaceholder.tsx deve ser removido')

  const filesToCheck = [
    'src/renderer/src/components/workspace/RightPanel.tsx',
    'src/renderer/src/components/ChatWindow.tsx',
    'src/renderer/src/components/workspace/BrowserTab.tsx',
    'src/renderer/src/components/workspace/TerminalTab.tsx'
  ]

  for (const relPath of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf-8')
    assert.equal(/em\s+breve/i.test(content), false, `${relPath} não deve conter "em breve"`)
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(content),
      false,
      `${relPath} não deve conter cor hex literal`
    )
  }
})
