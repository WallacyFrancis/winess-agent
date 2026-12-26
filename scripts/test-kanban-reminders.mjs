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
import {
  computeReminderFireAt, evaluateCardReminder, reminderKey
} from '@root/src/shared/kanbanReminders'
import { DEFAULT_NOTIFICATIONS_SETTINGS } from '@root/src/shared/settings'
import { shouldNotify, formatNotificationContent } from '@root/src/main/notifications/rules'
import { KanbanReminderScheduler, createKanbanReminderStore } from '@root/src/main/kanban/reminders'
import { storageManager, KANBAN_REMINDERS_PATH, WINESS_DIR } from '@root/src/main/storage'
import type { KanbanBoard, KanbanCard, NotificationClickTarget } from '@root/src/renderer/src/types'
import type { NotificationDecision, NotificationEventInput } from '@root/src/main/notifications/rules'
import type { KanbanReminderStore } from '@root/src/main/kanban/reminders'

interface Harness {
  board: KanbanBoard
  calls: Array<{ event: NotificationEventInput; target: NotificationClickTarget }>
  clock: number
  markedBeforeNotify: boolean[]
  store: KanbanReminderStore
  scheduler: KanbanReminderScheduler
  at: (ms: number) => void
}

const MIN = 60_000
const HOUR = 60 * MIN
const DUE = new Date(2030, 4, 10, 15, 0, 0, 0).getTime()
const iso = (ms: number) => new Date(ms).toISOString()

function card(id: string, extra: Partial<KanbanCard> = {}): KanbanCard {
  return {
    id, number: 1, title: 'Cartão ' + id, description: '', priority: 'medium', labels: [],
    checklist: [], agentStatus: 'idle', createdAt: iso(0), updatedAt: iso(0),
    dueAt: iso(DUE), dueHasTime: true,
    dueReminder: { minutesBefore: 30, armedAt: iso(0) }, ...extra
  }
}
function board(cards: KanbanCard[], doneIds: string[] = []): KanbanBoard {
  return {
    version: 1, projectId: 'p1', nextNumber: 9, updatedAt: iso(0),
    cards: Object.fromEntries(cards.map((c) => [c.id, c])),
    columns: [
      { id: 'todo', title: 'A fazer', color: 'default', cardIds: cards.map((c) => c.id).filter((i) => !doneIds.includes(i)) },
      { id: 'done', title: 'Concluído', color: 'default', cardIds: doneIds }
    ]
  }
}
fs.mkdirSync(WINESS_DIR, { recursive: true })
function harness(
  initial: KanbanBoard,
  decide: () => NotificationDecision = () => ({ notify: true })
): Harness {
  const h = { board: initial, calls: [], clock: DUE - 2 * HOUR, markedBeforeNotify: [] } as unknown as Harness
  h.store = createKanbanReminderStore(KANBAN_REMINDERS_PATH)
  h.store.save({})
  h.scheduler = new KanbanReminderScheduler({
    now: () => h.clock,
    listBoards: () => [h.board],
    getProjectName: () => 'Projeto',
    store: h.store,
    notify: (event, target) => {
      h.markedBeforeNotify.push(Object.keys(h.store.load()).length > 0)
      h.calls.push({ event, target })
      return decide()
    }
  })
  h.at = (ms: number) =>{ h.clock = ms; h.scheduler.tick() }
  return h
}
`

function runDriver(body) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'winess-reminders-'))
  const tmpHome = path.join(tmpRoot, 'home')
  fs.mkdirSync(tmpHome, { recursive: true })
  const driver = path.join(tmpRoot, 'driver.ts')
  const rel = path.relative(tmpRoot, ROOT_DIR).split(path.sep).join('/')
  fs.writeFileSync(driver, (PRELUDE + body).replaceAll('@root', rel), 'utf-8')
  const tsx = path.join(ROOT_DIR, 'node_modules/.bin/tsx')
  let res
  if (fs.existsSync(tsx)) {
    res = spawnSync(tsx, [driver], {
      cwd: ROOT_DIR, env: { ...process.env, HOME: tmpHome }, encoding: 'utf-8'
    })
  } else {
    const outDir = path.join(tmpRoot, 'compiled')
    const compiled = spawnSync(path.join(ROOT_DIR, 'node_modules/.bin/tsc'), [
      driver, '--outDir', outDir, '--module', 'commonjs', '--target', 'es2022',
      '--moduleResolution', 'node', '--esModuleInterop', 'true',
      '--resolveJsonModule', 'true', '--skipLibCheck', 'true'
    ], { cwd: ROOT_DIR, encoding: 'utf-8' })
    assert.equal(compiled.status, 0, `tsc:\n${compiled.stdout}\n${compiled.stderr}`)
    const found = fs.readdirSync(outDir, { recursive: true })
      .find((f) => path.basename(String(f)) === 'driver.js')
    res = spawnSync(process.execPath, [path.join(outDir, String(found))], {
      cwd: ROOT_DIR,
      env: { ...process.env, HOME: tmpHome, NODE_PATH: path.join(ROOT_DIR, 'node_modules') },
      encoding: 'utf-8'
    })
  }
  assert.equal(res.status, 0, `driver:\n${res.stdout}\n${res.stderr}`)
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}

test('computeReminderFireAt: com horário, sem horário e inválido', () => runDriver(`
assert.equal(computeReminderFireAt(iso(DUE), true, 30), DUE - 30 * MIN)
assert.equal(computeReminderFireAt(iso(DUE), undefined, 30), DUE - 30 * MIN)
const endOfDay = new Date(2030, 4, 10, 23, 59, 59).toISOString()
assert.equal(computeReminderFireAt(endOfDay, false, 30), new Date(2030, 4, 10, 9, 0).getTime())
assert.equal(computeReminderFireAt('lixo', true, 30), null)
const bad = evaluateCardReminder({
  projectId: 'p1', card: card('a', { dueAt: 'lixo' }), isCompleted: false, sent: {}, now: DUE
})
assert.deepEqual(bad, { action: 'skip', reason: 'invalid_date' })
`))

test('disparo único, com marca gravada antes de notificar', () => runDriver(`
const h = harness(board([card('a')]))
h.at(DUE - 30 * MIN - 1)
assert.equal(h.calls.length, 0)
h.at(DUE - 30 * MIN)
assert.equal(h.calls.length, 1)
assert.deepEqual(h.markedBeforeNotify, [true])
assert.deepEqual(h.calls[0].target, { kind: 'kanbanCard', projectId: 'p1', cardId: 'a' })
assert.equal(h.calls[0].event.kind, 'kanban_due')
assert.equal(h.calls[0].event.dueState, 'upcoming')
assert.equal(h.calls[0].event.minutesDelta, 30)
h.at(DUE - 29 * MIN)
h.at(DUE - 60 * MIN) // relógio andou para trás
h.at(DUE - 30 * MIN)
assert.equal(h.calls.length, 1)
assert.ok(h.store.load()[reminderKey('p1', 'a', iso(DUE), iso(0))])
`))

test('mudar dueAt ou armedAt rearma; desligar e coluna final não disparam', () => runDriver(`
const h = harness(board([card('a')]))
h.at(DUE - 30 * MIN)
h.board = board([card('a', { dueAt: iso(DUE + HOUR) })])
h.at(DUE + 30 * MIN)
assert.equal(h.calls.length, 2)
h.board = board([card('a', { dueAt: iso(DUE + HOUR), dueReminder: { minutesBefore: 30, armedAt: iso(5) } })])
h.at(DUE + 31 * MIN)
assert.equal(h.calls.length, 3)

const off = harness(board([card('b', { dueReminder: undefined })]))
off.at(DUE - 30 * MIN)
assert.equal(off.calls.length, 0)

const done = harness(board([card('c')], ['c']))
done.at(DUE - 30 * MIN)
assert.equal(done.calls.length, 0)
done.board = board([card('c')])
done.at(DUE - 20 * MIN)
assert.equal(done.calls.length, 1)
`))

test('recuperação no init: upcoming, overdue e expirado', () => runDriver(`
function boot(now: number) {
  const h = harness(board([card('a')]))
  h.clock = now
  h.scheduler.init()
  h.scheduler.shutdown()
  return h
}
const soon = boot(DUE - 10 * MIN)
assert.equal(soon.calls[0].event.dueState, 'upcoming')
assert.equal(soon.calls[0].event.minutesDelta, 10)
const late = boot(DUE + 2 * HOUR)
assert.equal(late.calls[0].event.dueState, 'overdue')
assert.equal(late.calls[0].event.minutesDelta, 120)
const gone = boot(DUE + 24 * HOUR)
assert.equal(gone.calls.length, 0)
assert.equal(Object.keys(gone.store.load()).length, 1)
`))

test('supressão transitória não marca; definitiva marca', () => runDriver(`
for (const reason of ['paused', 'quiet_hours', 'unavailable'] as const) {
  let suppressed = true
  const h = harness(board([card('a')]), () => suppressed ? { notify: false, reason } : { notify: true })
  h.at(DUE - 30 * MIN)
  assert.equal(Object.keys(h.store.load()).length, 0, reason)
  suppressed = false
  h.at(DUE - 29 * MIN)
  h.at(DUE - 28 * MIN)
  assert.equal(h.calls.length, 2, reason)
}
for (const reason of ['disabled', 'event_disabled', 'foreground', 'unsupported'] as const) {
  const h = harness(board([card('a')]), () => ({ notify: false, reason }))
  h.at(DUE - 30 * MIN)
  h.at(DUE - 29 * MIN)
  assert.equal(h.calls.length, 1, reason)
}
`))

test('limite de 5 por tick, em ordem de fireAt', () => runDriver(`
const cards = Array.from({ length: 7 }, (_, i) => card('c' + i, { dueAt: iso(DUE - i * MIN) }))
const h = harness(board(cards))
h.at(DUE - 10 * MIN)
assert.deepEqual(h.calls.map((c) => c.target.kind === 'kanbanCard' ? c.target.cardId : null), ['c6', 'c5', 'c4', 'c3', 'c2'])
h.at(DUE - 10 * MIN)
assert.equal(h.calls.length, 7)
`))

test('regras e textos: preferência, mascaramento e showPreview', () => runDriver(`
const settings = { ...DEFAULT_NOTIFICATIONS_SETTINGS, kanbanDueReminder: false }
assert.deepEqual(
  shouldNotify(settings, { kind: 'kanban_due', agentName: 'Kanban' }, { isInBackground: true }),
  { notify: false, reason: 'event_disabled' }
)
const secret = 'sk-ant-api03-' + 'a'.repeat(40)
const base: NotificationEventInput = {
  kind: 'kanban_due', agentName: 'Kanban', contextLabel: 'Projeto', previewText: 'Usar ' + secret,
  cardNumber: 7, dueAt: iso(DUE), dueHasTime: true, dueState: 'upcoming', minutesDelta: 30
}
const shown = formatNotificationContent(base, true, [secret])
assert.equal(shown.title, 'Prazo em 30 min · Projeto')
assert.ok(shown.body.startsWith('#7 Usar ') && shown.body.endsWith(' vence às 15:00'), shown.body)
assert.ok(!shown.body.includes(secret))
const plain: NotificationEventInput = { ...base, previewText: 'X' }
assert.equal(formatNotificationContent({ ...plain, minutesDelta: 10 }, true).body, '#7 X vence em 10 min')
assert.deepEqual(formatNotificationContent({ ...plain, dueHasTime: false }, true), {
  title: 'Prazo hoje · Projeto', body: '#7 X vence hoje'
})
assert.deepEqual(formatNotificationContent({ ...plain, dueState: 'overdue', minutesDelta: 150 }, true), {
  title: 'Prazo vencido · Projeto', body: '#7 X venceu há 2 h'
})
assert.deepEqual(formatNotificationContent(base, false), {
  title: 'Lembrete de prazo', body: 'Um cartão do Kanban vence em breve'
})
assert.equal(formatNotificationContent({ ...base, dueState: 'overdue' }, false).body, 'Um cartão do Kanban está atrasado')
`))

test('store atômico, JSON corrompido, poda no init e removeProject', () => runDriver(`
const h = harness(board([card('a')]))
h.store.save({ 'p1:a:x:y': iso(0), 'p1:fantasma:x:y': iso(0), 'p2:z:x:y': iso(0) })
h.scheduler.init()
h.scheduler.shutdown()
assert.deepEqual(Object.keys(h.store.load()), ['p1:a:x:y'])
assert.ok(!fs.existsSync(KANBAN_REMINDERS_PATH + '.tmp'))

h.store.save({ 'p1:a:x:y': iso(0), 'p2:z:x:y': iso(0) })
storageManager.removeProject('p1')
assert.deepEqual(Object.keys(h.store.load()), ['p2:z:x:y'])

fs.writeFileSync(KANBAN_REMINDERS_PATH, '{corrompido')
assert.deepEqual(h.store.load(), {})
assert.ok(fs.readdirSync(WINESS_DIR).some((f) => f.startsWith('kanban-reminders.json.corrupt-')))
`))

test('saveKanbanBoard chama o hook e notifyBoardsChanged faz debounce', () => runDriver(`
let saved = 0
storageManager.setOnKanbanSaved(() => { saved++ })
storageManager.saveKanbanBoard(board([card('a')]))
assert.equal(saved, 1)

const h = harness(board([card('a')]))
h.clock = DUE - 10 * MIN
h.scheduler.notifyBoardsChanged()
h.scheduler.notifyBoardsChanged()
assert.equal(h.calls.length, 0)
setTimeout(() => {
  assert.equal(h.calls.length, 1)
  h.scheduler.shutdown()
}, 700)
`))
