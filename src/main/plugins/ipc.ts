import { realpathSync, statSync } from 'fs'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { registerCliBridge, unregisterCliBridge } from './bridge-registrar'
import { pluginBridgeServer } from './bridge-server'
import {
  detectCliMcps,
  getDetectedCliMcpInternal,
  parseJsonMcpImport,
  removeDetectedEntry
} from './detector'
import { machineManager } from './machine'
import { maskError } from './mask'
import { McpConnectionTarget, testPluginConnection } from './mcp-client'
import { BasicTextConfirmationRequiredError, secretVault } from './secrets'
import { pluginStorage } from './storage'
import {
  AUTH_TOKEN_SECRET_KEY,
  BridgeCliId,
  ImportDetectedMcpPayload,
  ImportDetectedMcpResult,
  PluginConfigureLocalPayload,
  PluginDraftInput,
  PluginImportConfigPayload,
  PluginMutationResult,
  PluginRecord,
  PluginReconnectPayload,
  PluginReconnectResult,
  PluginTestPayload,
  PluginTestResult,
  PluginUpdatePayload
} from './types'

function isBasicTextError(err: unknown): err is BasicTextConfirmationRequiredError {
  return (
    err instanceof BasicTextConfirmationRequiredError ||
    (Boolean(err) &&
      typeof err === 'object' &&
      (err as { code?: string }).code === 'BASIC_TEXT_CONFIRMATION_REQUIRED')
  )
}

function buildDraftTestTargetAndSecrets(
  draft: PluginDraftInput,
  existingPluginId?: string
): { target: McpConnectionTarget; secrets: Record<string, string> } {
  const existing = existingPluginId ? pluginStorage.getPlugin(existingPluginId) : null
  const baseSecrets = existing ? secretVault.resolvePluginSecrets(existing) : {}

  const secrets: Record<string, string> = { ...baseSecrets }
  const envValues: Record<string, string> = { ...(existing?.envValues || {}) }
  const headerValues: Record<string, string> = { ...(existing?.headerValues || {}) }
  const envNames = new Set<string>(existing?.envNames || [])
  const headerNames = new Set<string>(existing?.headerNames || [])

  if (draft.env) {
    for (const [k, v] of Object.entries(draft.env)) {
      const key = k.trim()
      if (!key) continue
      envNames.add(key)
      if (v.length > 0) {
        envValues[key] = v
        secrets[key] = v
      }
    }
  }

  if (draft.headers) {
    for (const [k, v] of Object.entries(draft.headers)) {
      const key = k.trim()
      if (!key) continue
      headerNames.add(key)
      if (v.length > 0) {
        headerValues[key] = v
        secrets[key] = v
      }
    }
  }

  const authType = draft.authType || existing?.authType || 'none'
  if (authType === 'token' && typeof draft.authToken === 'string' && draft.authToken.trim()) {
    secrets[AUTH_TOKEN_SECRET_KEY] = draft.authToken.trim()
  }

  const target: McpConnectionTarget = {
    type: draft.type,
    command: draft.command ?? existing?.command,
    args: draft.args ?? existing?.args,
    url: draft.url ?? existing?.url,
    envNames: Array.from(envNames),
    envValues,
    headerNames: Array.from(headerNames),
    headerValues,
    authType,
    tools: draft.tools ?? existing?.tools
  }

  return { target, secrets }
}

export function registerPluginIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  const notifyPluginsChanged = (plugins?: PluginRecord[]): void => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('winess:plugins-changed', plugins || pluginStorage.listPlugins())
    }
  }

  pluginBridgeServer.setOnPluginsChanged((plugins) => {
    notifyPluginsChanged(plugins)
  })

  ipcMain.handle('winess:plugins-list', async () => {
    return pluginStorage.listPlugins()
  })

  ipcMain.handle('winess:plugins-get', async (_event, pluginId: string) => {
    return pluginStorage.getPlugin(pluginId)
  })

  ipcMain.handle(
    'winess:plugins-create',
    async (_event, payload: PluginDraftInput): Promise<PluginMutationResult> => {
      try {
        let created = pluginStorage.createPlugin(payload)
        if (Array.isArray(payload.tools) && payload.tools.length > 0) {
          const updated = pluginStorage.updatePluginRuntimeState(created.id, {
            status: 'connected',
            lastTestedAt: new Date().toISOString(),
            lastError: undefined
          })
          if (updated) created = updated
        }
        notifyPluginsChanged()
        return { ok: true, plugin: created }
      } catch (err) {
        if (isBasicTextError(err)) {
          return {
            ok: false,
            requiresBasicTextConfirm: true,
            error: err.message
          }
        }
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-update',
    async (_event, payload: PluginUpdatePayload): Promise<PluginMutationResult> => {
      try {
        const updated = pluginStorage.updatePlugin(payload)
        await pluginBridgeServer.invalidatePluginSession(updated.id)
        notifyPluginsChanged()
        return { ok: true, plugin: updated }
      } catch (err) {
        if (isBasicTextError(err)) {
          return {
            ok: false,
            requiresBasicTextConfirm: true,
            error: err.message
          }
        }
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-delete',
    async (_event, pluginId: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const deleted = pluginStorage.deletePlugin(pluginId)
        await pluginBridgeServer.invalidatePluginSession(pluginId)
        if (deleted) {
          notifyPluginsChanged()
        }
        return { ok: deleted }
      } catch (err) {
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-toggle-enabled',
    async (
      _event,
      payload: { pluginId: string; enabled: boolean }
    ): Promise<PluginMutationResult> => {
      try {
        const updated = pluginStorage.toggleEnabled(payload.pluginId, payload.enabled)
        if (!payload.enabled) {
          await pluginBridgeServer.invalidatePluginSession(payload.pluginId)
        }
        notifyPluginsChanged()
        return { ok: true, plugin: updated }
      } catch (err) {
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-toggle-tool',
    async (
      _event,
      payload: { pluginId: string; toolName: string; enabled: boolean }
    ): Promise<PluginMutationResult> => {
      try {
        const updated = pluginStorage.toggleTool(
          payload.pluginId,
          payload.toolName,
          payload.enabled
        )
        notifyPluginsChanged()
        return { ok: true, plugin: updated }
      } catch (err) {
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-test-connection',
    async (_event, payload: PluginTestPayload): Promise<PluginTestResult> => {
      if ('pluginId' in payload) {
        const plugin = pluginStorage.getPlugin(payload.pluginId)
        if (!plugin) {
          return {
            ok: false,
            status: 'error',
            error: `Plugin não encontrado: ${payload.pluginId}`,
            testedAt: new Date().toISOString()
          }
        }

        const secrets = secretVault.resolvePluginSecrets(plugin)
        const result = await testPluginConnection(plugin, secrets, payload.timeoutMs)

        pluginStorage.updatePluginRuntimeState(plugin.id, {
          status: result.status,
          tools: result.ok && result.tools ? result.tools : undefined,
          lastError: result.ok ? undefined : result.error,
          lastTestedAt: result.testedAt
        })

        if (!result.ok) {
          await pluginBridgeServer.invalidatePluginSession(plugin.id)
        }
        notifyPluginsChanged()
        return result
      }

      const { target, secrets } = buildDraftTestTargetAndSecrets(
        payload.draft,
        payload.existingPluginId
      )
      return testPluginConnection(target, secrets, payload.timeoutMs)
    }
  )

  ipcMain.handle(
    'winess:plugins-health-check-all',
    async (): Promise<Record<string, PluginTestResult>> => {
      const plugins = pluginStorage.listPlugins()
      const results: Record<string, PluginTestResult> = {}
      const localEnabled = plugins.filter(
        (p) => p.enabled && machineManager.isLocalMachineScope(p.machineScope)
      )

      await Promise.all(
        localEnabled.map(async (plugin) => {
          const secrets = secretVault.resolvePluginSecrets(plugin)
          const res = await testPluginConnection(plugin, secrets)
          results[plugin.id] = res
          pluginStorage.updatePluginRuntimeState(plugin.id, {
            status: res.status,
            tools: res.ok && res.tools ? res.tools : undefined,
            lastError: res.ok ? undefined : res.error,
            lastTestedAt: res.testedAt
          })
          if (!res.ok) {
            await pluginBridgeServer.invalidatePluginSession(plugin.id)
          }
        })
      )

      if (localEnabled.length > 0) {
        notifyPluginsChanged()
      }
      return results
    }
  )

  ipcMain.handle(
    'winess:plugins-reconnect',
    async (_event, payload: PluginReconnectPayload): Promise<PluginReconnectResult> => {
      try {
        const updated = pluginStorage.reconnectPlugin(payload)
        await pluginBridgeServer.invalidatePluginSession(updated.id)

        const secrets = secretVault.resolvePluginSecrets(updated)
        const testResult = await testPluginConnection(updated, secrets)
        const finalPlugin =
          pluginStorage.updatePluginRuntimeState(updated.id, {
            status: testResult.status,
            tools: testResult.ok && testResult.tools ? testResult.tools : undefined,
            lastError: testResult.ok ? undefined : testResult.error,
            lastTestedAt: testResult.testedAt
          }) || updated

        notifyPluginsChanged()
        return {
          ok: true,
          plugin: finalPlugin,
          testResult
        }
      } catch (err) {
        if (isBasicTextError(err)) {
          return {
            ok: false,
            requiresBasicTextConfirm: true,
            error: err.message
          }
        }
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle(
    'winess:plugins-configure-local-machine',
    async (_event, payload: PluginConfigureLocalPayload): Promise<PluginReconnectResult> => {
      try {
        const updated = pluginStorage.configureLocalMachine(payload)
        await pluginBridgeServer.invalidatePluginSession(updated.id)

        const secrets = secretVault.resolvePluginSecrets(updated)
        const testResult = await testPluginConnection(updated, secrets)
        const finalPlugin =
          pluginStorage.updatePluginRuntimeState(updated.id, {
            status: testResult.status,
            tools: testResult.ok && testResult.tools ? testResult.tools : undefined,
            lastError: testResult.ok ? undefined : testResult.error,
            lastTestedAt: testResult.testedAt
          }) || updated

        notifyPluginsChanged()
        return {
          ok: true,
          plugin: finalPlugin,
          testResult
        }
      } catch (err) {
        if (isBasicTextError(err)) {
          return {
            ok: false,
            requiresBasicTextConfirm: true,
            error: err.message
          }
        }
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle('winess:plugins-pick-folder', async (): Promise<string | null> => {
    const win = getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Selecionar pasta',
      properties: ['openDirectory']
    }
    const result =
      win && !win.isDestroyed()
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    try {
      const folder = realpathSync(result.filePaths[0])
      return statSync(folder).isDirectory() ? folder : null
    } catch {
      return null
    }
  })

  ipcMain.handle('winess:plugins-get-machine', async () => {
    return machineManager.getMachine()
  })

  ipcMain.handle('winess:plugins-update-machine-name', async (_event, name: string) => {
    return machineManager.updateMachineName(name)
  })

  ipcMain.handle('winess:plugins-get-vault-status', async () => {
    return secretVault.getVaultStatus()
  })

  ipcMain.handle('winess:plugins-export-config', async () => {
    return pluginStorage.exportConfig()
  })

  ipcMain.handle(
    'winess:plugins-import-config',
    async (_event, payload: PluginImportConfigPayload) => {
      const res = pluginStorage.importConfig(payload)
      if (res.ok && res.importedCount > 0) {
        notifyPluginsChanged()
      }
      return res
    }
  )

  ipcMain.handle('winess:plugins-detect-cli-mcps', async () => {
    return detectCliMcps(pluginStorage.listPlugins())
  })

  ipcMain.handle(
    'winess:plugins-import-detected-mcp',
    async (_event, payload: ImportDetectedMcpPayload): Promise<ImportDetectedMcpResult> => {
      try {
        const entry = getDetectedCliMcpInternal(
          payload.source,
          payload.name,
          payload.configPath,
          pluginStorage.listPlugins()
        )

        if (!entry) {
          return {
            ok: false,
            error: `Servidor MCP "${payload.name}" não encontrado em ${payload.configPath}.`
          }
        }

        const machine = machineManager.getMachine()
        const targetProjectId = payload.projectId || entry.projectId
        const availability =
          payload.availability ||
          (targetProjectId
            ? { scope: 'project' as const, projectId: targetProjectId }
            : { scope: 'all' as const })

        const machineScope =
          payload.machineScope !== undefined
            ? payload.machineScope
            : entry.type === 'stdio'
              ? machine.id
              : 'all'

        let authType: 'none' | 'token' = 'none'
        let authToken: string | undefined
        if (entry.bearerTokenEnvVar && process.env[entry.bearerTokenEnvVar]) {
          authType = 'token'
          authToken = process.env[entry.bearerTokenEnvVar]
        }

        const created = pluginStorage.createPlugin({
          name: entry.name,
          type: entry.type,
          command: entry.command,
          args: entry.args,
          url: entry.url,
          env: entry.rawEnv,
          headers: entry.rawHeaders,
          secretKeys: entry.secretKeys,
          authType,
          authToken,
          availability,
          machineScope,
          enabled: true,
          allowBasicText: payload.allowBasicText
        })

        // Test connection immediately so tools are discovered (write tools default off)
        const secrets = secretVault.resolvePluginSecrets(created)
        const testResult = await testPluginConnection(created, secrets)
        const finalPlugin =
          pluginStorage.updatePluginRuntimeState(created.id, {
            status: testResult.status,
            tools: testResult.ok && testResult.tools ? testResult.tools : undefined,
            lastError: testResult.ok ? undefined : testResult.error,
            lastTestedAt: testResult.testedAt
          }) || created

        let backupPath: string | undefined
        let removedFromCli = false
        if (payload.removeFromCli !== false) {
          try {
            const removal = removeDetectedEntry(payload.source, payload.name, payload.configPath)
            backupPath = removal.backupPath
            removedFromCli = removal.removed
          } catch (removeErr) {
            // Do not fail the import if CLI cleanup fails; report cleanly
            notifyPluginsChanged()
            return {
              ok: true,
              plugin: finalPlugin,
              removedFromCli: false,
              testResult,
              error: `Plugin importado, mas falhou ao remover do arquivo do CLI: ${maskError(removeErr)}`
            }
          }
        }

        notifyPluginsChanged()
        return {
          ok: true,
          plugin: finalPlugin,
          backupPath,
          removedFromCli,
          testResult
        }
      } catch (err) {
        if (isBasicTextError(err)) {
          return {
            ok: false,
            requiresBasicTextConfirm: true,
            error: err.message
          }
        }
        return { ok: false, error: maskError(err) }
      }
    }
  )

  ipcMain.handle('winess:plugins-parse-json-import', async (_event, json: string) => {
    return parseJsonMcpImport(json)
  })

  ipcMain.handle('winess:plugins-bridge-status', async () => {
    return pluginBridgeServer.getStatus()
  })

  ipcMain.handle('winess:plugins-bridge-register-cli', async (_event, cli: BridgeCliId) => {
    return registerCliBridge(cli)
  })

  ipcMain.handle('winess:plugins-bridge-unregister-cli', async (_event, cli: BridgeCliId) => {
    return unregisterCliBridge(cli)
  })
}
