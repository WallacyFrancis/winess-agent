import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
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
    assert.equal(
      res.status,
      0,
      `Driver (tsx) failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`
    )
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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `winess-kc-${prefix}-`))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  return { tmpRoot, tmpHome }
}

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Winess Test',
      GIT_AUTHOR_EMAIL: 'test@winess.local',
      GIT_COMMITTER_NAME: 'Winess Test',
      GIT_COMMITTER_EMAIL: 'test@winess.local'
    }
  })
}

test('1. Validação pura (shared/kanbanChanges) e mergeCardFileChanges', () => {
  const { tmpRoot, tmpHome } = setup('pure')
  try {
    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import {
  validateKanbanCardRef,
  validateKanbanFileAction,
  mergeCardFileChanges
} from '${relFrom(tmpRoot, 'src/shared/kanbanChanges')}'

assert.deepEqual(validateKanbanCardRef({ projectId: 'p1', cardId: 'c1' }), { projectId: 'p1', cardId: 'c1' })
assert.throws(() => validateKanbanCardRef({ projectId: 'p1', cardId: 'c1', extra: 1 }))
assert.throws(() => validateKanbanCardRef({ projectId: '', cardId: 'c1' }))

assert.deepEqual(
  validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: 'src/app.ts' }),
  { projectId: 'p1', cardId: 'c1', relativePath: 'src/app.ts' }
)
assert.throws(() => validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: '../etc/passwd' }))
assert.throws(() => validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: '/etc/passwd' }))
assert.throws(() => validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: '.git/config' }))
assert.throws(() => validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: 'node_modules/x/index.js' }))
assert.throws(() => validateKanbanFileAction({ projectId: 'p1', cardId: 'c1', relativePath: 'a\\0b.ts' }))

const round1 = [
  { path: 'new.ts', status: 'added' as const, additions: 5, deletions: 0 },
  { path: 'temp.ts', status: 'added' as const, additions: 3, deletions: 0 },
  { path: 'old.ts', status: 'modified' as const, additions: 2, deletions: 1 }
]
const round2 = [
  { path: 'new.ts', status: 'modified' as const, additions: 7, deletions: 0 },
  { path: 'temp.ts', status: 'deleted' as const }
]
const merged = mergeCardFileChanges(round1, round2)
assert.equal(merged.length, 2)
assert.equal(merged.find((f) => f.path === 'new.ts')?.status, 'added')
assert.equal(merged.find((f) => f.path === 'temp.ts'), undefined)
assert.equal(merged.find((f) => f.path === 'old.ts')?.status, 'modified')
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('2. Repositório Git com árvore pré-suja + mudanças do agente (A/M/D)', () => {
  const { tmpRoot, tmpHome } = setup('git-dirty')
  try {
    const repoDir = path.join(tmpRoot, 'repo')
    fs.mkdirSync(repoDir, { recursive: true })
    git(repoDir, 'init')
    fs.writeFileSync(path.join(repoDir, 'untouched-dirty.txt'), 'line1\n', 'utf-8')
    fs.writeFileSync(path.join(repoDir, 'edited-dirty.txt'), 'base\n', 'utf-8')
    fs.writeFileSync(path.join(repoDir, 'to-modify.txt'), 'a\nb\n', 'utf-8')
    fs.writeFileSync(path.join(repoDir, 'to-delete.txt'), 'gone\n', 'utf-8')
    git(repoDir, 'add', '.')
    git(repoDir, 'commit', '-m', 'init')

    // Suja a árvore antes da execução do agente
    fs.writeFileSync(path.join(repoDir, 'untouched-dirty.txt'), 'line1\ndirty-before\n', 'utf-8')
    fs.writeFileSync(path.join(repoDir, 'edited-dirty.txt'), 'base\ndirty-before\n', 'utf-8')
    fs.writeFileSync(path.join(repoDir, 'pre-untracked.txt'), 'stay\n', 'utf-8')

    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { KanbanChangesService } from '${relFrom(tmpRoot, 'src/main/kanban/changes')}'

async function main() {
  const repoDir = ${JSON.stringify(repoDir)}
  const storePath = path.join(${JSON.stringify(tmpHome)}, '.winess', 'kanban-changes.json')
  const service = new KanbanChangesService({
    storePath,
    getProjects: () => [{ id: 'proj-1', name: 'Repo', path: repoDir, createdAt: '', lastOpenedAt: '' }],
    getKnownSecrets: () => []
  })

  const capture = await service.beginCapture('proj-1', 'card-1', repoDir)
  assert.ok(capture)

  // Agente cria, modifica, remove e edita um arquivo que já estava sujo
  fs.writeFileSync(path.join(repoDir, 'created.ts'), 'const a = 1\\nconst b = 2\\n', 'utf-8')
  fs.writeFileSync(path.join(repoDir, 'to-modify.txt'), 'a\\nb\\nc\\n', 'utf-8')
  fs.unlinkSync(path.join(repoDir, 'to-delete.txt'))
  fs.writeFileSync(path.join(repoDir, 'edited-dirty.txt'), 'base\\ndirty-before\\nagent-line\\n', 'utf-8')

  const summary = await capture.finish()
  assert.ok(summary)
  assert.equal(summary.mode, 'git')

  const byPath = new Map(summary.files.map((f) => [f.path, f]))
  assert.equal(byPath.has('untouched-dirty.txt'), false, 'pré-sujo intocado não deve aparecer')
  assert.equal(byPath.has('pre-untracked.txt'), false, 'untracked intocado não deve aparecer')

  assert.equal(byPath.get('created.ts')?.status, 'added')
  assert.equal(byPath.get('created.ts')?.additions, 2)
  assert.equal(byPath.get('to-modify.txt')?.status, 'modified')
  assert.equal(byPath.get('to-modify.txt')?.additions, 1)
  assert.equal(byPath.get('to-delete.txt')?.status, 'deleted')
  assert.equal(byPath.get('edited-dirty.txt')?.status, 'modified')
  assert.equal(byPath.get('edited-dirty.txt')?.additions, 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('3. Agente que faz git commit durante execução e repo sem commit inicial', () => {
  const { tmpRoot, tmpHome } = setup('git-commit-and-nohead')
  try {
    const repoWithCommit = path.join(tmpRoot, 'repo-commit')
    fs.mkdirSync(repoWithCommit, { recursive: true })
    git(repoWithCommit, 'init')
    fs.writeFileSync(path.join(repoWithCommit, 'base.txt'), 'v1\n', 'utf-8')
    git(repoWithCommit, 'add', '.')
    git(repoWithCommit, 'commit', '-m', 'init')

    const repoNoHead = path.join(tmpRoot, 'repo-nohead')
    fs.mkdirSync(repoNoHead, { recursive: true })
    git(repoNoHead, 'init')

    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { KanbanChangesService } from '${relFrom(tmpRoot, 'src/main/kanban/changes')}'

function gitExec(cwd: string, ...args: string[]) {
  execFileSync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'T',
      GIT_AUTHOR_EMAIL: 't@t.local',
      GIT_COMMITTER_NAME: 'T',
      GIT_COMMITTER_EMAIL: 't@t.local'
    }
  })
}

async function main() {
  const storePath = path.join(${JSON.stringify(tmpHome)}, '.winess', 'kanban-changes.json')
  const repo1 = ${JSON.stringify(repoWithCommit)}
  const repo2 = ${JSON.stringify(repoNoHead)}

  const service = new KanbanChangesService({
    storePath,
    getProjects: () => [
      { id: 'p1', name: 'R1', path: repo1, createdAt: '', lastOpenedAt: '' },
      { id: 'p2', name: 'R2', path: repo2, createdAt: '', lastOpenedAt: '' }
    ]
  })

  // Caso A: agente comita durante a execução
  const cap1 = await service.beginCapture('p1', 'c1', repo1)
  assert.ok(cap1)
  fs.writeFileSync(path.join(repo1, 'base.txt'), 'v1\\nv2\\n', 'utf-8')
  fs.writeFileSync(path.join(repo1, 'committed.ts'), 'export const x = 1\\n', 'utf-8')
  gitExec(repo1, 'add', '.')
  gitExec(repo1, 'commit', '-m', 'agent work')
  const sum1 = await cap1.finish()
  assert.ok(sum1)
  assert.notEqual(sum1.baseCommit, sum1.lastCommit)
  assert.equal(sum1.files.find((f) => f.path === 'base.txt')?.status, 'modified')
  assert.equal(sum1.files.find((f) => f.path === 'committed.ts')?.status, 'added')

  // Caso B: repo sem commit inicial (HEAD inexistente)
  const cap2 = await service.beginCapture('p2', 'c2', repo2)
  assert.ok(cap2)
  fs.writeFileSync(path.join(repo2, 'hello.txt'), 'hello\\n', 'utf-8')
  const sum2 = await cap2.finish()
  assert.ok(sum2)
  assert.equal(sum2.mode, 'git')
  assert.equal(sum2.files.find((f) => f.path === 'hello.txt')?.status, 'added')
}
main().catch((e) => { console.error(e); process.exit(1) })
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('4. Fallback sem Git, symlinks externos e limite de varredura', () => {
  const { tmpRoot, tmpHome } = setup('nogit')
  try {
    const plainDir = path.join(tmpRoot, 'plain')
    const outsideDir = path.join(tmpRoot, 'outside')
    fs.mkdirSync(path.join(plainDir, 'node_modules', 'pkg'), { recursive: true })
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'outside', 'utf-8')
    fs.writeFileSync(path.join(plainDir, 'keep.txt'), '1\n', 'utf-8')
    fs.writeFileSync(path.join(plainDir, 'del.txt'), '2\n', 'utf-8')
    fs.writeFileSync(path.join(plainDir, 'node_modules', 'pkg', 'index.js'), 'x', 'utf-8')
    fs.symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(plainDir, 'escape-link.txt'))

    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { KanbanChangesService } from '${relFrom(tmpRoot, 'src/main/kanban/changes')}'

async function main() {
  const plainDir = ${JSON.stringify(plainDir)}
  const storePath = path.join(${JSON.stringify(tmpHome)}, '.winess', 'kanban-changes.json')

  const service = new KanbanChangesService({
    storePath,
    getProjects: () => [{ id: 'p-fs', name: 'Plain', path: plainDir, createdAt: '', lastOpenedAt: '' }]
  })

  const cap = await service.beginCapture('p-fs', 'c-fs', plainDir)
  assert.ok(cap)
  fs.writeFileSync(path.join(plainDir, 'added.txt'), 'a\\nb\\n', 'utf-8')
  fs.writeFileSync(path.join(plainDir, 'keep.txt'), '1\\n2\\n', 'utf-8')
  fs.unlinkSync(path.join(plainDir, 'del.txt'))
  fs.writeFileSync(path.join(plainDir, 'node_modules', 'pkg', 'index.js'), 'y', 'utf-8')

  const sum = await cap.finish()
  assert.ok(sum)
  assert.equal(sum.mode, 'fs')
  const map = new Map(sum.files.map((f) => [f.path, f]))
  assert.equal(map.get('added.txt')?.status, 'added')
  assert.equal(map.get('keep.txt')?.status, 'modified')
  assert.equal(map.get('del.txt')?.status, 'deleted')
  assert.equal(map.has('node_modules/pkg/index.js'), false)
  assert.equal(map.has('escape-link.txt'), false)

  // Teste de scanTruncated com limite baixo
  const limitedService = new KanbanChangesService({
    storePath,
    maxScanFiles: 1,
    getProjects: () => [{ id: 'p-fs', name: 'Plain', path: plainDir, createdAt: '', lastOpenedAt: '' }]
  })
  const capLim = await limitedService.beginCapture('p-fs', 'c-lim', plainDir)
  assert.ok(capLim)
  const sumLim = await capLim.finish()
  assert.ok(sumLim)
  assert.equal(sumLim.scanTruncated, true)
  assert.ok(sumLim.notice)
}
main().catch((e) => { console.error(e); process.exit(1) })
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('5. Segurança: diff mascarado, sem conteúdo em disco e bloqueio de traversal', () => {
  const { tmpRoot, tmpHome } = setup('security')
  try {
    const repoDir = path.join(tmpRoot, 'sec-repo')
    fs.mkdirSync(repoDir, { recursive: true })
    git(repoDir, 'init')
    fs.writeFileSync(path.join(repoDir, 'app.env'), 'PUBLIC=ok\n', 'utf-8')
    git(repoDir, 'add', '.')
    git(repoDir, 'commit', '-m', 'init')

    runTsDriver(
      tmpRoot,
      tmpHome,
      `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { KanbanChangesService } from '${relFrom(tmpRoot, 'src/main/kanban/changes')}'

async function main() {
  const repoDir = ${JSON.stringify(repoDir)}
  const storePath = path.join(${JSON.stringify(tmpHome)}, '.winess', 'kanban-changes.json')
  const service = new KanbanChangesService({
    storePath,
    getProjects: () => [{ id: 'p-sec', name: 'Sec', path: repoDir, createdAt: '', lastOpenedAt: '' }],
    getKnownSecrets: () => ['SUPERSECRET123']
  })

  const cap = await service.beginCapture('p-sec', 'c-sec', repoDir)
  assert.ok(cap)
  fs.writeFileSync(
    path.join(repoDir, 'app.env'),
    'PUBLIC=ok\\nAPI_KEY=SUPERSECRET123\\nTOKEN=sk-live-1234567890abcdef\\n',
    'utf-8'
  )
  await cap.finish()

  const persistedRaw = fs.readFileSync(storePath, 'utf-8')
  assert.equal(persistedRaw.includes('SUPERSECRET123'), false, 'kanban-changes.json não pode conter segredos')
  assert.equal(persistedRaw.includes('PUBLIC=ok'), false, 'kanban-changes.json não pode conter conteúdo de arquivos')

  const diffRes = await service.getFileDiff({
    projectId: 'p-sec',
    cardId: 'c-sec',
    relativePath: 'app.env'
  })
  assert.equal(diffRes.ok, true)
  assert.equal(diffRes.kind, 'diff')
  assert.ok(diffRes.diff?.includes('***REDACTED***'))
  assert.equal(diffRes.diff?.includes('SUPERSECRET123'), false)

  // Arquivo fora da lista do cartão
  const unrecorded = await service.getFileDiff({
    projectId: 'p-sec',
    cardId: 'c-sec',
    relativePath: 'other.txt'
  })
  assert.equal(unrecorded.ok, false)

  // Path traversal rejeitado
  await assert.rejects(() =>
    service.getFileDiff({
      projectId: 'p-sec',
      cardId: 'c-sec',
      relativePath: '../outside.txt'
    })
  )
}
main().catch((e) => { console.error(e); process.exit(1) })
`
    )
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})
