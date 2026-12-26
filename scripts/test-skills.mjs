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
      HOME: tmpHome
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

test('Skills module E2E verification (parser, storage, git import, folder import, prompt injection)', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-skills-test-'))
  const tmpHome = path.join(tmpRoot, 'home')
  const gitRepoDir = path.join(tmpRoot, 'mock-skills-repo')
  const localFolderDir = path.join(tmpRoot, 'local-skill-folder')
  const externalAuxDir = path.join(tmpRoot, 'external-aux')

  fs.mkdirSync(tmpHome, { recursive: true })
  fs.mkdirSync(externalAuxDir, { recursive: true })

  // 1. Prepare a real local git repository with 2 skills (one with nested aux files)
  const prSkillDir = path.join(gitRepoDir, 'skills', 'pr-review')
  const releaseSkillDir = path.join(gitRepoDir, 'skills', 'release-notes')
  fs.mkdirSync(path.join(prSkillDir, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(prSkillDir, 'templates'), { recursive: true })
  fs.mkdirSync(releaseSkillDir, { recursive: true })

  fs.writeFileSync(
    path.join(prSkillDir, 'SKILL.md'),
    [
      '---',
      'name: PR Review Pro',
      'description: Revisão rigorosa de Pull Requests com checklist de segurança',
      'emoji: 🔍',
      'trigger: auto',
      '---',
      '',
      '# Checklist de PR',
      '1. Execute `scripts/lint.sh` antes de aprovar.',
      '2. Use `templates/pr.md` para estruturar o comentário final.'
    ].join('\n'),
    'utf-8'
  )
  fs.writeFileSync(
    path.join(prSkillDir, 'scripts', 'lint.sh'),
    '#!/usr/bin/env bash\necho "lint ok"\n',
    'utf-8'
  )
  fs.writeFileSync(
    path.join(prSkillDir, 'templates', 'pr.md'),
    '## Resumo\n- Mudanças verificadas\n',
    'utf-8'
  )
  fs.writeFileSync(
    path.join(releaseSkillDir, 'SKILL.md'),
    [
      '# Release Notes Generator',
      '',
      'Gera notas de versão claras agrupadas por categoria.',
      '',
      'Sempre liste breaking changes primeiro.'
    ].join('\n'),
    'utf-8'
  )

  execFileSync('git', ['init'], { cwd: gitRepoDir, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 'test@winess.local'], {
    cwd: gitRepoDir,
    stdio: 'pipe'
  })
  execFileSync('git', ['config', 'user.name', 'Winess Test'], {
    cwd: gitRepoDir,
    stdio: 'pipe'
  })
  execFileSync('git', ['add', '.'], { cwd: gitRepoDir, stdio: 'pipe' })
  execFileSync('git', ['commit', '-m', 'Initial skills commit'], {
    cwd: gitRepoDir,
    stdio: 'pipe'
  })

  // 2. Prepare a local folder skill to import and then delete
  fs.mkdirSync(path.join(localFolderDir, 'scripts'), { recursive: true })
  fs.writeFileSync(
    path.join(localFolderDir, 'SKILL.md'),
    [
      '---',
      'name: Local SQL Auditor',
      'description: Audita migrations e queries SQL lentas',
      'emoji: 🗄️',
      'trigger: always',
      '---',
      '',
      'Verifique índices compostos e locks em tabelas grandes.'
    ].join('\n'),
    'utf-8'
  )
  fs.writeFileSync(
    path.join(localFolderDir, 'scripts', 'explain.sql'),
    'EXPLAIN ANALYZE SELECT 1;\n',
    'utf-8'
  )

  // 3. Prepare external aux files for SkillStorage CRUD test
  const externalTextFile = path.join(externalAuxDir, 'checklist.txt')
  const externalBinFile = path.join(externalAuxDir, 'sample.bin')
  fs.writeFileSync(externalTextFile, 'Item 1: Conferir testes\nItem 2: Conferir build\n', 'utf-8')
  fs.writeFileSync(externalBinFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]))

  const relToSrcMain = (subPath) =>
    path.relative(tmpRoot, path.join(ROOT_DIR, 'src/main', subPath)).replace(/\\/g, '/')

  const driverSource = `
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseSkillMarkdown,
  serializeSkillMarkdown,
  DEFAULT_SKILL_EMOJI
} from '${relToSrcMain('skills/parser')}'
import { skillStorage, SKILLS_DIR, SKILLS_PATH } from '${relToSrcMain('skills/storage')}'
import {
  detectFromGit,
  importFromGit,
  detectFromFolder,
  importFromFolder,
  convertToRawUrl
} from '${relToSrcMain('skills/importer')}'
import {
  resolveApplicableSkills,
  buildSkillsSection,
  getApplicableSkillDirectories
} from '${relToSrcMain('skills/prompt')}'

async function run() {
  // Ensure HOME isolation
  const expectedWinessDir = path.join(${JSON.stringify(tmpHome)}, '.winess')
  assert.ok(
    SKILLS_DIR.startsWith(expectedWinessDir),
    \`SKILLS_DIR must be inside temp HOME (\${SKILLS_DIR})\`
  )
  assert.ok(
    SKILLS_PATH.startsWith(expectedWinessDir),
    \`SKILLS_PATH must be inside temp HOME (\${SKILLS_PATH})\`
  )

  // =========================================================================
  // 1. Parser: parseSkillMarkdown & serializeSkillMarkdown
  // =========================================================================
  const withFrontmatter = [
    '---',
    'name: "Code Reviewer: Strict"',
    'description: Revisar PRs com foco em segurança e performance',
    'emoji: 🛡️',
    'trigger: always',
    '---',
    '',
    '## Passos',
    '1. Analise diffs linha por linha.'
  ].join('\\n')

  const parsedFm = parseSkillMarkdown(withFrontmatter, 'fallback-ignored')
  assert.equal(parsedFm.name, 'Code Reviewer: Strict')
  assert.equal(parsedFm.whenToUse, 'Revisar PRs com foco em segurança e performance')
  assert.equal(parsedFm.emoji, '🛡️')
  assert.equal(parsedFm.trigger, 'always')
  assert.equal(parsedFm.instructions, '## Passos\\n1. Analise diffs linha por linha.')

  const roundtripped = serializeSkillMarkdown(parsedFm)
  const reparsed = parseSkillMarkdown(roundtripped, 'fallback')
  assert.deepEqual(reparsed, parsedFm, 'serialize -> parse roundtrip must preserve all fields')

  const withoutFrontmatter = [
    '# Deploy Checklist',
    '',
    'Use antes de publicar uma nova versão em produção.',
    '',
    '- Rodar migrations',
    '- Verificar healthcheck'
  ].join('\\n')

  const parsedNoFm = parseSkillMarkdown(withoutFrontmatter, 'fallback-deploy')
  assert.equal(parsedNoFm.name, 'Deploy Checklist')
  assert.equal(parsedNoFm.whenToUse, 'Use antes de publicar uma nova versão em produção.')
  assert.equal(parsedNoFm.emoji, DEFAULT_SKILL_EMOJI)
  assert.equal(parsedNoFm.trigger, 'auto')
  assert.ok(parsedNoFm.instructions.includes('- Rodar migrations'))

  const bareBody = 'Apenas instruções diretas sem título.'
  const parsedBare = parseSkillMarkdown(bareBody, 'my-fallback-skill')
  assert.equal(parsedBare.name, 'my-fallback-skill')
  assert.equal(parsedBare.whenToUse, 'Apenas instruções diretas sem título.')

  // Bonus: verify GitHub blob -> raw URL conversion
  assert.equal(
    convertToRawUrl('https://github.com/org/repo/blob/main/skills/a/SKILL.md'),
    'https://raw.githubusercontent.com/org/repo/main/skills/a/SKILL.md'
  )

  // =========================================================================
  // 2. SkillStorage CRUD, Aux Files, Path Traversal, SKILL.md Persistence
  // =========================================================================
  assert.deepEqual(skillStorage.listSkills(), [])

  const created = skillStorage.saveSkill({
    name: 'Test CRUD Skill',
    emoji: '🧪',
    whenToUse: 'Quando criar testes automatizados',
    scopeProjectId: null,
    trigger: 'auto',
    enabled: true,
    agentIds: ['agent-a', 'agent-b'],
    instructions: 'Escreva testes determinísticos e isolados.',
    stagedAuxFilePaths: [${JSON.stringify(externalTextFile)}]
  })

  assert.ok(created.id)
  assert.equal(created.enabled, true)
  assert.equal(created.files.length, 1)
  assert.equal(created.files[0].relativePath, 'checklist.txt')

  // Verify ~/.winess/skills/<id>/SKILL.md persistence
  const skillMdPath = path.join(skillStorage.getSkillDir(created.id), 'SKILL.md')
  assert.equal(fs.existsSync(skillMdPath), true, 'SKILL.md must be written on save')
  const savedMdRaw = fs.readFileSync(skillMdPath, 'utf-8')
  const parsedSavedMd = parseSkillMarkdown(savedMdRaw, 'fallback')
  assert.equal(parsedSavedMd.name, 'Test CRUD Skill')
  assert.equal(parsedSavedMd.emoji, '🧪')
  assert.equal(parsedSavedMd.instructions, 'Escreva testes determinísticos e isolados.')

  // Update skill
  const updated = skillStorage.saveSkill({
    id: created.id,
    name: 'Test CRUD Skill v2',
    emoji: '🚀',
    whenToUse: 'Quando atualizar testes',
    scopeProjectId: null,
    trigger: 'manual',
    agentIds: ['agent-a'],
    instructions: 'Instruções atualizadas.'
  })
  assert.equal(updated.id, created.id)
  assert.equal(updated.name, 'Test CRUD Skill v2')
  assert.equal(updated.trigger, 'manual')
  assert.equal(updated.files.length, 1, 'Existing aux files must be preserved on update')

  // Add binary aux file & read both text and binary
  const withBin = skillStorage.addAuxFiles(created.id, [${JSON.stringify(externalBinFile)}])
  assert.equal(withBin.files.length, 2)

  const readTxt = skillStorage.readAuxFile(created.id, 'checklist.txt')
  assert.equal(readTxt.isBinary, false)
  assert.ok(readTxt.content.includes('Conferir testes'))

  const readBin = skillStorage.readAuxFile(created.id, 'sample.bin')
  assert.equal(readBin.isBinary, true)
  assert.equal(readBin.content, '')

  // Path-traversal rejection
  assert.throws(() => skillStorage.readAuxFile(created.id, '../skills.json'), /traversal|inválido|bloqueado/i)
  assert.throws(() => skillStorage.readAuxFile(created.id, 'sub/../../etc/passwd'), /traversal|inválido|bloqueado/i)
  assert.throws(() => skillStorage.readAuxFile(created.id, '/etc/passwd'), /absoluto|inválido|bloqueado/i)
  assert.throws(() => skillStorage.removeAuxFile(created.id, '../outside.txt'), /traversal|inválido|bloqueado/i)
  assert.throws(() => skillStorage.removeAuxFile(created.id, 'SKILL.md'), /SKILL\\.md/i)
  assert.throws(() => skillStorage.getSkillDir('../escape'), /inválido/i)

  // Remove aux file
  const afterRemove = skillStorage.removeAuxFile(created.id, 'sample.bin')
  assert.equal(afterRemove.files.length, 1)
  assert.equal(
    fs.existsSync(path.join(skillStorage.getSkillDir(created.id), 'sample.bin')),
    false
  )

  // Toggle enabled
  const disabled = skillStorage.toggleSkill(created.id, false)
  assert.equal(disabled.enabled, false)
  assert.equal(skillStorage.getSkill(created.id)?.enabled, false)

  const reenabled = skillStorage.toggleSkill(created.id, true)
  assert.equal(reenabled.enabled, true)

  // cleanupAgentReference
  const cleanedCount = skillStorage.cleanupAgentReference('agent-a')
  assert.equal(cleanedCount, 1)
  assert.deepEqual(skillStorage.getSkill(created.id)?.agentIds, [])

  // Delete skill
  const deletedDir = skillStorage.getSkillDir(created.id)
  const didDelete = skillStorage.deleteSkill(created.id)
  assert.equal(didDelete, true)
  assert.equal(skillStorage.getSkill(created.id), null)
  assert.equal(fs.existsSync(deletedDir), false, 'Skill directory must be deleted')

  // =========================================================================
  // 3. Git Import (detectFromGit & importFromGit: subpath + multi-skill + cleanup)
  // =========================================================================
  const listTempClones = () =>
    fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('winess-skill-'))

  const clonesBefore = new Set(listTempClones())

  // 3a. Multi-skill discovery
  const detectedMulti = await detectFromGit({ repoUrl: ${JSON.stringify(gitRepoDir)} })
  assert.equal(detectedMulti.ok, true, \`detectFromGit multi failed: \${detectedMulti.error}\`)
  assert.equal(detectedMulti.skills?.length, 2)
  const prPreview = detectedMulti.skills!.find((s) => s.subpath === 'skills/pr-review')
  const relPreview = detectedMulti.skills!.find((s) => s.subpath === 'skills/release-notes')
  assert.ok(prPreview, 'pr-review skill should be discovered')
  assert.ok(relPreview, 'release-notes skill should be discovered')
  assert.deepEqual(
    prPreview.files.map((f) => f.relativePath),
    ['scripts/lint.sh', 'templates/pr.md']
  )

  // 3b. Subpath detection & import
  const detectedSub = await detectFromGit({
    repoUrl: ${JSON.stringify(gitRepoDir)},
    subpath: 'skills/pr-review'
  })
  assert.equal(detectedSub.ok, true, \`detectFromGit subpath failed: \${detectedSub.error}\`)
  assert.equal(detectedSub.skills?.length, 1)
  assert.equal(detectedSub.skills![0].name, 'PR Review Pro')

  const importedSub = await importFromGit({
    repoUrl: ${JSON.stringify(gitRepoDir)},
    subpath: 'skills/pr-review',
    scopeProjectId: 'proj-a'
  })
  assert.equal(importedSub.ok, true, \`importFromGit subpath failed: \${importedSub.error}\`)
  assert.equal(importedSub.skills?.length, 1)
  const importedPr = importedSub.skills![0]
  assert.equal(importedPr.scopeProjectId, 'proj-a')
  assert.equal(importedPr.source.kind, 'git')
  assert.deepEqual(
    importedPr.files.map((f) => f.relativePath),
    ['scripts/lint.sh', 'templates/pr.md']
  )

  // Verify copied files exist in ~/.winess/skills/<id>/
  const prDirManaged = skillStorage.getSkillDir(importedPr.id)
  assert.equal(fs.existsSync(path.join(prDirManaged, 'SKILL.md')), true)
  assert.equal(fs.existsSync(path.join(prDirManaged, 'scripts', 'lint.sh')), true)
  assert.equal(fs.existsSync(path.join(prDirManaged, 'templates', 'pr.md')), true)
  assert.ok(skillStorage.readAuxFile(importedPr.id, 'scripts/lint.sh').content.includes('lint ok'))

  // 3c. Multi-skill import with selectedSubpaths
  const importedSelected = await importFromGit({
    repoUrl: ${JSON.stringify(gitRepoDir)},
    selectedSubpaths: ['skills/release-notes'],
    scopeProjectId: null
  })
  assert.equal(importedSelected.ok, true)
  assert.equal(importedSelected.skills?.length, 1)
  assert.equal(importedSelected.skills![0].name, 'Release Notes Generator')

  // Verify temp clone dirs were cleaned up
  const clonesAfter = listTempClones().filter((name) => !clonesBefore.has(name))
  assert.deepEqual(clonesAfter, [], \`Temp git clone dirs leaked: \${clonesAfter.join(', ')}\`)

  // =========================================================================
  // 4. Local Folder Import (detectFromFolder & importFromFolder + source deletion)
  // =========================================================================
  const detectedFolder = await detectFromFolder({ folderPath: ${JSON.stringify(localFolderDir)} })
  assert.equal(detectedFolder.ok, true, \`detectFromFolder failed: \${detectedFolder.error}\`)
  assert.equal(detectedFolder.skills?.length, 1)
  assert.equal(detectedFolder.skills![0].name, 'Local SQL Auditor')
  assert.deepEqual(
    detectedFolder.skills![0].files.map((f) => f.relativePath),
    ['scripts/explain.sql']
  )

  const importedFolder = await importFromFolder({
    folderPath: ${JSON.stringify(localFolderDir)},
    scopeProjectId: 'proj-b'
  })
  assert.equal(importedFolder.ok, true, \`importFromFolder failed: \${importedFolder.error}\`)
  assert.equal(importedFolder.skills?.length, 1)
  const sqlSkill = importedFolder.skills![0]
  assert.equal(sqlSkill.source.kind, 'folder')
  assert.equal(sqlSkill.trigger, 'always')

  // Delete source folder and confirm managed copy remains intact
  fs.rmSync(${JSON.stringify(localFolderDir)}, { recursive: true, force: true })
  assert.equal(fs.existsSync(${JSON.stringify(localFolderDir)}), false)

  const managedSqlDir = skillStorage.getSkillDir(sqlSkill.id)
  assert.equal(fs.existsSync(path.join(managedSqlDir, 'SKILL.md')), true)
  assert.equal(fs.existsSync(path.join(managedSqlDir, 'scripts', 'explain.sql')), true)
  const readSql = skillStorage.readAuxFile(sqlSkill.id, 'scripts/explain.sql')
  assert.ok(readSql.content.includes('EXPLAIN ANALYZE'))

  // =========================================================================
  // 5. Prompt Injection (resolveApplicableSkills & buildSkillsSection)
  // =========================================================================
  // Clear existing skills to create a clean deterministic matrix
  for (const s of skillStorage.listSkills()) {
    skillStorage.deleteSkill(s.id)
  }

  const globalSkill = skillStorage.saveSkill({
    name: 'Global Style Guide',
    emoji: '🌐',
    whenToUse: 'Sempre ao escrever código',
    scopeProjectId: null,
    trigger: 'always',
    enabled: true,
    agentIds: [],
    instructions: 'Siga o guia de estilo global.',
    stagedAuxFilePaths: [${JSON.stringify(externalTextFile)}]
  })

  const projASkill = skillStorage.saveSkill({
    name: 'Proj A Rules',
    emoji: '🅰️',
    whenToUse: 'Somente no projeto A',
    scopeProjectId: 'proj-a',
    trigger: 'auto',
    enabled: true,
    agentIds: [],
    instructions: 'Regras exclusivas do Projeto A.'
  })

  const projBSkill = skillStorage.saveSkill({
    name: 'Proj B Rules',
    emoji: '🅱️',
    whenToUse: 'Somente no projeto B',
    scopeProjectId: 'proj-b',
    trigger: 'auto',
    enabled: true,
    agentIds: [],
    instructions: 'Regras exclusivas do Projeto B.'
  })

  const disabledSkill = skillStorage.saveSkill({
    name: 'Disabled Skill',
    emoji: '🚫',
    whenToUse: 'Nunca deve ser injetada',
    scopeProjectId: null,
    trigger: 'always',
    enabled: false,
    agentIds: [],
    instructions: 'SEGREDOS_DESABILITADOS'
  })

  const agentOnlySkill = skillStorage.saveSkill({
    name: 'Agent 1 Specialist',
    emoji: '🤖',
    whenToUse: 'Apenas para o agente 1',
    scopeProjectId: null,
    trigger: 'auto',
    enabled: true,
    agentIds: ['agent-1'],
    instructions: 'Instruções exclusivas do Agent 1.'
  })

  // General chat in proj-a: Global + Proj A only
  const projAChatIds = resolveApplicableSkills({ projectId: 'proj-a' }).map((s) => s.id)
  assert.deepEqual(new Set(projAChatIds), new Set([globalSkill.id, projASkill.id]))

  // General chat in proj-b: Global + Proj B only
  const projBChatIds = resolveApplicableSkills({ projectId: 'proj-b' }).map((s) => s.id)
  assert.deepEqual(new Set(projBChatIds), new Set([globalSkill.id, projBSkill.id]))

  // Agent 1 in proj-a: Global + Proj A + Agent 1 Specialist
  const agent1ProjAIds = resolveApplicableSkills({
    projectId: 'proj-a',
    agentProfileId: 'agent-1'
  }).map((s) => s.id)
  assert.deepEqual(
    new Set(agent1ProjAIds),
    new Set([globalSkill.id, projASkill.id, agentOnlySkill.id])
  )

  // Agent 2 in proj-a: Global + Proj A (excludes Agent 1 Specialist)
  const agent2ProjAIds = resolveApplicableSkills({
    projectId: 'proj-a',
    agentProfileId: 'agent-2'
  }).map((s) => s.id)
  assert.deepEqual(new Set(agent2ProjAIds), new Set([globalSkill.id, projASkill.id]))

  // Disabled skill is never included
  assert.equal(projAChatIds.includes(disabledSkill.id), false)
  assert.equal(agent1ProjAIds.includes(disabledSkill.id), false)

  // buildSkillsSection formatting & aux file path
  const sectionProjA = buildSkillsSection({ projectId: 'proj-a', agentProfileId: 'agent-1' })
  assert.ok(sectionProjA.startsWith('<WINESS_SKILLS>'))
  assert.ok(sectionProjA.endsWith('</WINESS_SKILLS>'))
  assert.ok(sectionProjA.includes('Global Style Guide [trigger: always]'))
  assert.ok(sectionProjA.includes('Proj A Rules [trigger: auto]'))
  assert.ok(sectionProjA.includes('Agent 1 Specialist [trigger: auto]'))
  assert.equal(sectionProjA.includes('Proj B Rules'), false)
  assert.equal(sectionProjA.includes('SEGREDOS_DESABILITADOS'), false)
  const expectedAuxAbsPath = path.join(skillStorage.getSkillDir(globalSkill.id), 'checklist.txt')
  assert.ok(
    sectionProjA.includes(\`- checklist.txt (\${expectedAuxAbsPath})\`),
    'buildSkillsSection must include absolute path for auxiliary files'
  )

  // getApplicableSkillDirectories returns only dirs for applicable skills that have aux files
  const dirsProjA = getApplicableSkillDirectories({ projectId: 'proj-a' })
  assert.deepEqual(dirsProjA, [skillStorage.getSkillDir(globalSkill.id)])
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
