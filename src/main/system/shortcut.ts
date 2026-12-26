import { app, globalShortcut } from 'electron'
import { GlobalShortcutStatus } from '../../renderer/src/types'

export const SHORTCUT_REGISTRATION_ERROR_MESSAGE = 'Não foi possível registrar o atalho'

export class ShortcutRegistrationError extends Error {
  constructor(message = SHORTCUT_REGISTRATION_ERROR_MESSAGE) {
    super(message)
    this.name = 'ShortcutRegistrationError'
  }
}

export class ShortcutManager {
  private registeredAccelerator: string | null = null

  private tryRegister(accelerator: string, onTrigger: () => void): boolean {
    try {
      return globalShortcut.register(accelerator, onTrigger)
    } catch (err) {
      console.warn(`[Winess Shortcut] Falha ao registrar atalho "${accelerator}":`, err)
      return false
    }
  }

  /**
   * Registro inicial no boot: resiliente a falhas (ex.: Wayland ou atalho ocupado),
   * apenas registra aviso em log sem impedir a abertura do aplicativo.
   */
  init(accelerator: string, onTrigger: () => void): boolean {
    const trimmed = typeof accelerator === 'string' ? accelerator.trim() : ''
    if (!trimmed) {
      console.warn('[Winess Shortcut] Atalho global vazio ignorado na inicialização.')
      return false
    }

    if (this.registeredAccelerator === trimmed && globalShortcut.isRegistered(trimmed)) {
      return true
    }

    if (this.registeredAccelerator) {
      try {
        if (globalShortcut.isRegistered(this.registeredAccelerator)) {
          globalShortcut.unregister(this.registeredAccelerator)
        }
      } catch (err) {
        console.warn(
          `[Winess Shortcut] Falha ao desregistrar atalho anterior "${this.registeredAccelerator}":`,
          err
        )
      }
      this.registeredAccelerator = null
    }

    const ok = this.tryRegister(trimmed, onTrigger)
    if (ok) {
      this.registeredAccelerator = trimmed
      return true
    }

    console.warn(
      `[Winess Shortcut] Não foi possível registrar o atalho global "${trimmed}" na inicialização.`
    )
    this.registeredAccelerator = null
    return false
  }

  /**
   * Troca dinâmica do atalho global com rollback automático para o atalho anterior
   * caso o novo registro falhe.
   */
  apply(nextAccelerator: string, onTrigger: () => void): void {
    const trimmed = typeof nextAccelerator === 'string' ? nextAccelerator.trim() : ''
    if (!trimmed) {
      throw new ShortcutRegistrationError(SHORTCUT_REGISTRATION_ERROR_MESSAGE)
    }

    if (trimmed === this.registeredAccelerator && globalShortcut.isRegistered(trimmed)) {
      return
    }

    const previous = this.registeredAccelerator

    if (previous) {
      try {
        if (globalShortcut.isRegistered(previous)) {
          globalShortcut.unregister(previous)
        }
      } catch (err) {
        console.warn(
          `[Winess Shortcut] Falha ao desregistrar atalho anterior "${previous}":`,
          err
        )
      }
      this.registeredAccelerator = null
    }

    const ok = this.tryRegister(trimmed, onTrigger)
    if (ok) {
      this.registeredAccelerator = trimmed
      return
    }

    // Rollback: tenta restaurar o atalho anterior antes de propagar o erro
    if (previous) {
      if (this.tryRegister(previous, onTrigger)) {
        this.registeredAccelerator = previous
      }
    }

    throw new ShortcutRegistrationError(SHORTCUT_REGISTRATION_ERROR_MESSAGE)
  }

  getRegisteredAccelerator(): string | null {
    return this.registeredAccelerator
  }

  getGlobalStatus(configuredAccelerator: string): GlobalShortcutStatus {
    const trimmed = typeof configuredAccelerator === 'string' ? configuredAccelerator.trim() : ''
    if (!trimmed || !app.isReady()) {
      return { accelerator: trimmed, registered: false }
    }
    try {
      const registered =
        this.registeredAccelerator === trimmed && globalShortcut.isRegistered(trimmed)
      return { accelerator: trimmed, registered }
    } catch {
      return { accelerator: trimmed, registered: false }
    }
  }

  unregisterAll(): void {
    if (app.isReady()) {
      try {
        globalShortcut.unregisterAll()
      } catch (err) {
        console.warn('[Winess Shortcut] Falha ao desregistrar atalhos globais:', err)
      }
    }
    this.registeredAccelerator = null
  }
}

export const shortcutManager = new ShortcutManager()
