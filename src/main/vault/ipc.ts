import { BrowserWindow, ipcMain } from 'electron'
import type { VaultMutationResult } from '../../renderer/src/types'
import { BasicTextConfirmationRequiredError, vaultService } from './service'

type AuthorizeFrameFn = (event: Electron.IpcMainInvokeEvent) => void

function isBasicTextError(err: unknown): err is BasicTextConfirmationRequiredError {
  return (
    err instanceof BasicTextConfirmationRequiredError ||
    (err instanceof Error &&
      (err as { code?: string }).code === 'BASIC_TEXT_CONFIRMATION_REQUIRED')
  )
}

function broadcastVaultChanged(getMainWindow: () => BrowserWindow | null): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('winess:vault-changed', vaultService.list())
  }
}

function toMutationError(err: unknown): VaultMutationResult {
  if (isBasicTextError(err)) {
    return {
      ok: false,
      code: 'BASIC_TEXT_CONFIRMATION_REQUIRED',
      error: err.message
    }
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : String(err ?? 'Erro desconhecido')
  }
}

export function registerVaultIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  assertAuthorizedMainFrame: AuthorizeFrameFn
): void {
  ipcMain.handle('winess:vault-list', (event) => {
    assertAuthorizedMainFrame(event)
    return vaultService.list()
  })

  ipcMain.handle('winess:vault-status', (event) => {
    assertAuthorizedMainFrame(event)
    return vaultService.getStatus()
  })

  ipcMain.handle('winess:vault-create', (event, payload: unknown): VaultMutationResult => {
    assertAuthorizedMainFrame(event)
    try {
      const secret = vaultService.create(payload)
      const secrets = vaultService.list()
      broadcastVaultChanged(getMainWindow)
      return { ok: true, secret, secrets }
    } catch (err) {
      return toMutationError(err)
    }
  })

  ipcMain.handle('winess:vault-update-meta', (event, payload: unknown): VaultMutationResult => {
    assertAuthorizedMainFrame(event)
    try {
      const secret = vaultService.updateMeta(payload)
      const secrets = vaultService.list()
      broadcastVaultChanged(getMainWindow)
      return { ok: true, secret, secrets }
    } catch (err) {
      return toMutationError(err)
    }
  })

  ipcMain.handle(
    'winess:vault-replace-value',
    (event, payload: unknown): VaultMutationResult => {
      assertAuthorizedMainFrame(event)
      try {
        const secret = vaultService.replaceValue(payload)
        const secrets = vaultService.list()
        broadcastVaultChanged(getMainWindow)
        return { ok: true, secret, secrets }
      } catch (err) {
        return toMutationError(err)
      }
    }
  )

  ipcMain.handle('winess:vault-delete', (event, payload: unknown): VaultMutationResult => {
    assertAuthorizedMainFrame(event)
    try {
      const deleted = vaultService.delete(payload)
      if (!deleted) {
        return { ok: false, error: 'Segredo não encontrado no Cofre.' }
      }
      const secrets = vaultService.list()
      broadcastVaultChanged(getMainWindow)
      return { ok: true, secrets }
    } catch (err) {
      return toMutationError(err)
    }
  })
}
