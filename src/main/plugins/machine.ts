import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { storageManager, WINESS_DIR, writeJsonAtomic } from '../storage'
import type { MachineIdentity } from './types'

export const MACHINE_PATH = path.join(WINESS_DIR, 'machine.json')

export class MachineManager {
  private cached: MachineIdentity | null = null

  private createDefaultIdentity(): MachineIdentity {
    const hostname = os.hostname() || 'localhost'
    const now = new Date().toISOString()
    return {
      id: crypto.randomUUID(),
      name: hostname,
      hostname,
      createdAt: now,
      updatedAt: now
    }
  }

  private persist(identity: MachineIdentity): MachineIdentity {
    storageManager.ensureDir()
    writeJsonAtomic(MACHINE_PATH, identity)
    this.cached = identity
    return identity
  }

  getMachine(): MachineIdentity {
    if (this.cached && fs.existsSync(MACHINE_PATH)) {
      return this.cached
    }

    storageManager.ensureDir()
    if (!fs.existsSync(MACHINE_PATH)) {
      return this.persist(this.createDefaultIdentity())
    }

    try {
      const raw = fs.readFileSync(MACHINE_PATH, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<MachineIdentity>
      if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string' && parsed.id.trim()) {
        const hostname = os.hostname() || parsed.hostname || 'localhost'
        const now = new Date().toISOString()
        const normalized: MachineIdentity = {
          id: parsed.id.trim(),
          name: (typeof parsed.name === 'string' && parsed.name.trim()) || hostname,
          hostname,
          createdAt: parsed.createdAt || now,
          updatedAt: parsed.updatedAt || now
        }
        this.cached = normalized
        return normalized
      }
      throw new Error('Malformed machine.json')
    } catch (err) {
      console.error('[Winess MachineManager] Failed to read machine.json, recreating:', err)
      return this.persist(this.createDefaultIdentity())
    }
  }

  updateMachineName(name: string): MachineIdentity {
    const current = this.getMachine()
    const trimmed = (name || '').trim()
    const next: MachineIdentity = {
      ...current,
      name: trimmed || current.hostname || os.hostname() || 'localhost',
      updatedAt: new Date().toISOString()
    }
    return this.persist(next)
  }

  isLocalMachineScope(machineScope: 'all' | string): boolean {
    if (!machineScope || machineScope === 'all') return true
    return machineScope === this.getMachine().id
  }
}

export const machineManager = new MachineManager()
