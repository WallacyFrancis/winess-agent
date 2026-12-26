import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const PLUGINS_DIR = path.join(ROOT_DIR, 'src/renderer/src/components/plugins')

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
      '--outDir', outDir,
      '--module', 'commonjs',
      '--target', 'es2022',
      '--moduleResolution', 'node',
      '--esModuleInterop', 'true',
      '--skipLibCheck', 'true'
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
    env: { ...process.env, HOME: tmpHome },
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

function runCatalogDriver(prefix, body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-catalog-${prefix}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  try {
    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import {
  PLUGIN_CATALOG,
  buildCatalogDraft,
  explainCatalogTestError,
  findCatalogMatch,
  validateCatalogValues
} from '${relFrom(tmpRoot, 'src/shared/pluginCatalog')}'

const MARKER = 'SECRET_MARKER_123'
const ctx = { machineId: 'm1' }
const preset = (id: string) => {
  const found = PLUGIN_CATALOG.find((p) => p.id === id)
  assert.ok(found, 'preset ausente: ' + id)
  return found!
}
${body}
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
}

test('PLUGIN_CATALOG tem exatamente os 8 presets com dados coerentes', () => {
  runCatalogDriver(
    'data',
    `
assert.deepEqual(
  PLUGIN_CATALOG.map((p) => p.id),
  ['github', 'linear', 'notion', 'postgres', 'slack', 'figma', 'filesystem', 'playwright']
)
assert.equal(new Set(PLUGIN_CATALOG.map((p) => p.id)).size, PLUGIN_CATALOG.length)

const kindsByTarget: Record<string, string[]> = {
  env: ['secret', 'text'],
  authToken: ['secret'],
  arg: ['folder', 'text'],
  header: ['toggle'],
  argSwitch: ['toggle']
}

for (const p of PLUGIN_CATALOG) {
  assert.match(p.id, /^[a-z0-9]+(-[a-z0-9]+)*$/)
  for (const text of [p.name, p.icon, p.category, p.description]) assert.ok(text.trim().length > 0, p.id)
  if (p.type === 'stdio') {
    assert.ok(p.command, p.id)
    assert.equal(p.url, undefined, p.id)
    const tokens = [p.command, ...(p.args || [])].map((a) => String(a).replace(/(.)@[^@/]*$/, '$1'))
    assert.ok((p.match.packages || []).some((pkg) => tokens.includes(pkg)), p.id)
  } else {
    assert.equal(p.command, undefined, p.id)
    assert.ok(p.localOnly ? p.url!.startsWith('http://127.0.0.1') : p.url!.startsWith('https://'), p.id)
    assert.ok((p.match.urls || []).length > 0, p.id)
  }
  for (const f of p.fields) assert.ok(kindsByTarget[f.target.to].includes(f.kind), p.id + '.' + f.id)
  assert.ok(!JSON.stringify(p).includes('Em breve'), p.id)
}
`
  )
})

test('buildCatalogDraft monta o draft de cada preset sem vazar segredos', () => {
  runCatalogDriver(
    'draft',
    `
const drafts = []

const github = buildCatalogDraft(preset('github'), { token: '  ' + MARKER + '\\n', readonly: true }, ctx)
assert.equal(github.type, 'http')
assert.equal(github.authType, 'token')
assert.equal(github.authToken, MARKER)
assert.deepEqual(github.headers, { 'X-MCP-Readonly': 'true' })
assert.equal(github.machineScope, 'all')
assert.equal(github.secretKeys, undefined)
assert.equal(github.env, undefined)
assert.equal(github.command, undefined)
assert.equal(github.args, undefined)
assert.deepEqual(github.availability, { scope: 'all' })
assert.equal(github.enabled, true)
assert.equal(buildCatalogDraft(preset('github'), { token: MARKER, readonly: false }, ctx).headers, undefined)
// toggle não informado usa defaultOn
assert.deepEqual(buildCatalogDraft(preset('github'), { token: MARKER }, ctx).headers, { 'X-MCP-Readonly': 'true' })
drafts.push(github)

const linear = buildCatalogDraft(preset('linear'), { token: MARKER }, ctx)
assert.equal(linear.authToken, MARKER)
assert.equal(linear.headers, undefined)
drafts.push(linear)

for (const [id, key] of [['notion', 'NOTION_TOKEN'], ['slack', 'SLACK_MCP_XOXP_TOKEN']]) {
  const draft = buildCatalogDraft(preset(id), { [key]: MARKER }, ctx)
  assert.equal(draft.env![key], MARKER)
  assert.deepEqual(draft.secretKeys, [key])
  assert.deepEqual(draft.args, [...preset(id).args!])
  assert.equal(draft.machineScope, 'm1')
  assert.equal(draft.authType, undefined)
  drafts.push(draft)
}

const pgOn = buildCatalogDraft(preset('postgres'), { DATABASE_URI: MARKER, readonly: true }, ctx)
const pgOff = buildCatalogDraft(preset('postgres'), { DATABASE_URI: MARKER, readonly: false }, ctx)
assert.deepEqual(pgOn.args, ['postgres-mcp', '--access-mode=restricted'])
assert.deepEqual(pgOff.args, ['postgres-mcp', '--access-mode=unrestricted'])
assert.deepEqual(pgOn.secretKeys, ['DATABASE_URI'])
// o preset não é mutado entre chamadas
assert.deepEqual([...preset('postgres').args!], ['postgres-mcp'])
drafts.push(pgOn, pgOff)

const files = buildCatalogDraft(preset('filesystem'), { folder: '/tmp/a b' }, ctx)
assert.equal(files.args![files.args!.length - 1], '/tmp/a b')
assert.equal(files.env, undefined)
assert.equal(files.machineScope, 'm1')

const figma = buildCatalogDraft(preset('figma'), {}, ctx)
assert.equal(figma.machineScope, 'm1')
assert.equal(figma.authType, undefined)
assert.equal(figma.authToken, undefined)

for (const d of drafts) {
  const exposed = JSON.stringify({ args: d.args, url: d.url, command: d.command, headers: d.headers })
  assert.ok(!exposed.includes(MARKER), d.name)
}
`
  )
})

test('validateCatalogValues aponta obrigatórios, formato e caminho relativo', () => {
  runCatalogDriver(
    'validate',
    `
assert.deepEqual(validateCatalogValues(preset('github'), {}), { token: 'Campo obrigatório' })
assert.deepEqual(validateCatalogValues(preset('github'), { token: ' \\n ' }), { token: 'Campo obrigatório' })
assert.ok(validateCatalogValues(preset('postgres'), { DATABASE_URI: 'mysql://u:p@h/db' }).DATABASE_URI)
assert.ok(validateCatalogValues(preset('slack'), { SLACK_MCP_XOXP_TOKEN: 'xoxa-1' }).SLACK_MCP_XOXP_TOKEN)
assert.equal(validateCatalogValues(preset('filesystem'), { folder: 'docs/a' }).folder, 'Informe um caminho absoluto')

for (const [id, values] of [
  ['github', { token: 'github_pat_x' }],
  ['postgres', { DATABASE_URI: 'postgresql://u:p@localhost/db ' }],
  ['slack', { SLACK_MCP_XOXP_TOKEN: 'xoxb-1' }],
  ['filesystem', { folder: '/tmp/a b' }],
  ['filesystem', { folder: 'C:\\\\proj' }],
  ['figma', {}],
  ['playwright', {}]
] as const) {
  assert.deepEqual(validateCatalogValues(preset(id), values), {}, id)
}
`
  )
})

test('findCatalogMatch reconhece plugins equivalentes e ignora os parecidos', () => {
  runCatalogDriver(
    'match',
    `
const rec = (over: any): any => ({ id: 'p', name: 'x', type: 'stdio', ...over })
const match = (id: string, over: any) => findCatalogMatch(preset(id), [rec(over)])

assert.ok(match('notion', { command: 'npx', args: ['-y', '@notionhq/notion-mcp-server@1.9.0'] }))
assert.ok(match('slack', { command: 'npx', args: ['-y', 'slack-mcp-server@latest'] }))
assert.ok(match('postgres', { command: '/usr/local/bin/uvx', args: ['postgres-mcp'] }))
assert.ok(match('postgres', { command: 'C:\\\\tools\\\\postgres-mcp.exe', args: [] }))
assert.ok(match('linear', { type: 'http', url: 'https://MCP.Linear.app/mcp/' }))
assert.ok(match('github', { type: 'http', url: 'https://api.githubcopilot.com/mcp?x=1#y' }))

assert.equal(match('postgres', { command: 'npx', args: ['@modelcontextprotocol/server-postgres'] }), null)
assert.equal(match('github', { type: 'http', url: 'https://api.github.com/' }), null)
assert.equal(match('github', { type: 'http', url: 'não é url' }), null)
assert.equal(match('filesystem', { command: 'npx', args: ['server-filesystem-extra'] }), null)
assert.equal(match('filesystem', { command: 'npx', args: ['@modelcontextprotocol/server-filesystem-extra'] }), null)

// ida e volta: o draft do próprio preset casa
for (const p of PLUGIN_CATALOG) {
  const draft = buildCatalogDraft(p, {}, ctx)
  assert.ok(findCatalogMatch(p, [rec(draft)]), p.id)
  for (const other of PLUGIN_CATALOG) {
    if (other.id !== p.id) assert.equal(findCatalogMatch(other, [rec(draft)]), null, p.id + ' x ' + other.id)
  }
}

// com dois candidatos, vale o primeiro
const two = [rec({ id: 'a', command: 'uvx', args: ['postgres-mcp'] }), rec({ id: 'b', command: 'uvx', args: ['postgres-mcp'] })]
assert.equal(findCatalogMatch(preset('postgres'), two)!.id, 'a')
`
  )
})

test('explainCatalogTestError traduz os erros do cliente MCP', () => {
  runCatalogDriver(
    'errors',
    `
const notFound = 'Comando \`uvx\` não encontrado. Instale-o e tente de novo.'
const refused = 'Token recusado pelo servidor. Confira o token e as permissões.'
const local = 'Servidor local não respondeu. Abra o Figma Desktop e ative o servidor MCP.'
const explain = (id: string, msg: string) => explainCatalogTestError(preset(id), msg)

assert.equal(explain('postgres', 'spawn uvx ENOENT'), notFound)
assert.equal(explain('postgres', 'uvx: command not found'), notFound)
// mensagens reais produzidas por mcp-client.ts
assert.equal(explain('postgres', 'Comando não encontrado: "uvx". Verifique se o executável está instalado e no PATH.'), notFound)
assert.equal(explain('github', 'HTTP 401'), refused)
assert.equal(explain('github', 'Autenticação expirada ou sem permissão (HTTP 403). Atualize o token e reconecte.'), refused)
assert.equal(explain('figma', 'connect ECONNREFUSED 127.0.0.1:3845'), local)
assert.equal(explain('figma', 'Conexão recusada pelo servidor remoto. Verifique se o serviço está ativo.'), local)

for (const [id, msg] of [
  ['github', 'connect ECONNREFUSED 1.2.3.4:443'],
  ['github', 'HTTP 404 Not Found'],
  ['postgres', 'algo inesperado'],
  ['postgres', 'relation "users" not found']
]) {
  assert.equal(explain(id, msg), msg)
}
`
  )
})

test('sanidade: sem "Em breve" nos componentes de plugins e sem cores hex nos novos', () => {
  for (const file of fs.readdirSync(PLUGINS_DIR)) {
    const source = fs.readFileSync(path.join(PLUGINS_DIR, file), 'utf-8')
    assert.ok(!source.includes('Em breve'), file)
    assert.ok(!source.includes('CATALOG_COMING_SOON_ITEMS'), file)
  }
  for (const file of ['PluginCatalogCard.tsx', 'PluginCatalogModal.tsx']) {
    const source = fs.readFileSync(path.join(PLUGINS_DIR, file), 'utf-8')
    assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b/i, file)
  }
})
