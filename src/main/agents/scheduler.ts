import { AgentProfile, AgentRoutine } from '../../renderer/src/types'
import { agentExecutionService } from './executor'
import { agentStorage } from './storage'

function parseTimeOfDay(timeOfDay?: string): { hours: number; minutes: number } {
  const raw = (timeOfDay || '09:00').trim()
  const match = raw.match(/^(\d{1,2}):(\d{2})$/)
  if (!match) {
    return { hours: 9, minutes: 0 }
  }
  const hours = Math.min(23, Math.max(0, Number(match[1]) || 0))
  const minutes = Math.min(59, Math.max(0, Number(match[2]) || 0))
  return { hours, minutes }
}

export function computeNextRunAt(routine: AgentRoutine, fromDate: Date = new Date()): string {
  const baseMs = fromDate.getTime()

  if (routine.frequency === 'interval') {
    const val = Math.max(1, Number(routine.intervalValue) || 1)
    const unitMs = routine.intervalUnit === 'hours' ? 3600000 : 60000
    const stepMs = val * unitMs
    return new Date(baseMs + stepMs).toISOString()
  }

  const { hours, minutes } = parseTimeOfDay(routine.timeOfDay)

  if (routine.frequency === 'daily') {
    const candidate = new Date(baseMs)
    candidate.setHours(hours, minutes, 0, 0)
    if (candidate.getTime() <= baseMs) {
      candidate.setDate(candidate.getDate() + 1)
    }
    return candidate.toISOString()
  }

  // frequency === 'weekly'
  const targetWeekday =
    typeof routine.weekday === 'number' && routine.weekday >= 0 && routine.weekday <= 6
      ? routine.weekday
      : 1 // Default Monday
  const candidate = new Date(baseMs)
  candidate.setHours(hours, minutes, 0, 0)
  const currentWeekday = candidate.getDay()
  let diff = (targetWeekday - currentWeekday + 7) % 7
  if (diff === 0 && candidate.getTime() <= baseMs) {
    diff = 7
  }
  candidate.setDate(candidate.getDate() + diff)
  return candidate.toISOString()
}

export class AgentScheduler {
  private timer: NodeJS.Timeout | null = null
  private initialized = false
  private onAgentsChangedCallback?: (agents: AgentProfile[]) => void

  setOnAgentsChanged(cb: (agents: AgentProfile[]) => void): void {
    this.onAgentsChangedCallback = cb
  }

  notifyAgentsChanged(): void {
    this.onAgentsChangedCallback?.(agentStorage.listAgents())
  }

  init(now: Date = new Date()): void {
    if (this.initialized) return
    this.initialized = true

    const nowIso = now.toISOString()

    // 1. Convert any orphan 'running' runs left over from previous app session into 'interrupted'
    agentStorage.reconcileOrphanRunningRuns(nowIso)

    // 2. Evaluate missed runs for active routines
    const agents = agentStorage.listAgents()
    const toRecover: AgentProfile[] = []
    let changed = false

    for (const agent of agents) {
      if (!agent.routine || !agent.routine.enabled) continue

      const nextRunAt = agent.routine.nextRunAt
      const nextMs = nextRunAt ? Date.parse(nextRunAt) : Number.NaN

      if (!nextRunAt || Number.isNaN(nextMs)) {
        agent.routine.nextRunAt = computeNextRunAt(agent.routine, now)
        agent.updatedAt = nowIso
        changed = true
        continue
      }

      if (nextMs <= now.getTime()) {
        // Advance nextRunAt to strictly future slot BEFORE spawning any recovery process
        const nextFuture = computeNextRunAt(agent.routine, now)
        agent.routine.nextRunAt = nextFuture
        agent.updatedAt = nowIso
        changed = true

        if (agent.routine.missedPolicy !== 'skip') {
          agent.routine.lastRunAt = nowIso
          toRecover.push({ ...agent, routine: { ...agent.routine } })
        }
      }
    }

    if (changed) {
      agentStorage.saveAllAgents(agents)
    }

    // Trigger at most ONE recovered execution per overdue agent with missedPolicy === 'run-on-open'
    for (const agentToRecover of toRecover) {
      void agentExecutionService.startAgentRun({
        agent: agentToRecover,
        trigger: 'recovered',
        promptOverride: agentToRecover.routine?.prompt
      })
    }

    // 3. Start 2-second scheduler loop
    this.timer = setInterval(() => {
      this.tick(new Date())
    }, 2000)
  }

  tick(now: Date = new Date()): void {
    const nowIso = now.toISOString()
    const agents = agentStorage.listAgents()
    const dueAgents: AgentProfile[] = []
    let changed = false

    for (const agent of agents) {
      if (!agent.routine || !agent.routine.enabled || !agent.routine.nextRunAt) {
        continue
      }
      const nextMs = Date.parse(agent.routine.nextRunAt)
      if (Number.isNaN(nextMs)) {
        agent.routine.nextRunAt = computeNextRunAt(agent.routine, now)
        agent.updatedAt = nowIso
        changed = true
        continue
      }

      if (nextMs <= now.getTime()) {
        agent.routine.lastRunAt = nowIso
        agent.routine.nextRunAt = computeNextRunAt(agent.routine, now)
        agent.updatedAt = nowIso
        changed = true
        dueAgents.push({ ...agent, routine: { ...agent.routine } })
      }
    }

    if (changed) {
      agentStorage.saveAllAgents(agents)
      this.notifyAgentsChanged()
    }

    for (const dueAgent of dueAgents) {
      void agentExecutionService.startAgentRun({
        agent: dueAgent,
        trigger: 'schedule',
        promptOverride: dueAgent.routine?.prompt
      })
    }
  }

  toggleRoutine(agentId: string, enabled: boolean): AgentProfile | null {
    const agent = agentStorage.getAgent(agentId)
    if (!agent || !agent.routine) return null

    const now = new Date()
    const nextRoutine: AgentRoutine = {
      ...agent.routine,
      enabled,
      nextRunAt: enabled ? computeNextRunAt(agent.routine, now) : agent.routine.nextRunAt
    }

    const updated = agentStorage.saveAgent(
      {
        ...agent,
        routine: nextRoutine
      },
      computeNextRunAt
    )
    this.notifyAgentsChanged()
    return updated
  }

  shutdown(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.initialized = false
    agentExecutionService.shutdownAll()
  }
}

export const agentScheduler = new AgentScheduler()
