import fs from 'fs'
import path from 'path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import {
  UsageDashboardFilter,
  UsageExportCsvResult,
  UsagePeriod
} from '../../renderer/src/types/usage'
import { generateUsageCsv, getUsageDashboard } from './aggregator'
import { getPricingTable } from './pricing'

const VALID_PERIODS = new Set<UsagePeriod>(['today', '7d', '30d', 'this_month', 'custom'])

function normalizeFilter(raw: Partial<UsageDashboardFilter> | undefined): UsageDashboardFilter {
  const period: UsagePeriod =
    raw?.period && VALID_PERIODS.has(raw.period) ? raw.period : '7d'
  return {
    period,
    customStart: typeof raw?.customStart === 'string' ? raw.customStart : undefined,
    customEnd: typeof raw?.customEnd === 'string' ? raw.customEnd : undefined,
    cli: typeof raw?.cli === 'string' && raw.cli.trim() ? raw.cli.trim() : 'all',
    project: typeof raw?.project === 'string' && raw.project.trim() ? raw.project.trim() : 'all'
  }
}

function buildDefaultCsvFilename(filter: UsageDashboardFilter): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const suffix =
    filter.period === 'custom' && filter.customStart && filter.customEnd
      ? `${filter.customStart}_${filter.customEnd}`
      : `${filter.period}_${y}-${m}-${d}`
  return `winess-uso-${suffix}.csv`
}

/**
 * Registers strictly read-only Usage Dashboard IPC handlers.
 * Never mutates or deletes ~/.winess/usage.jsonl or ~/.winess/usage-limits.jsonl.
 */
export function registerUsageIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    'winess:usage-get-dashboard',
    async (_event, rawFilter?: Partial<UsageDashboardFilter>) => {
      const filter = normalizeFilter(rawFilter)
      return getUsageDashboard(filter)
    }
  )

  ipcMain.handle('winess:usage-get-pricing', async () => {
    return getPricingTable()
  })

  ipcMain.handle(
    'winess:usage-export-csv',
    async (_event, rawFilter?: Partial<UsageDashboardFilter>): Promise<UsageExportCsvResult> => {
      const filter = normalizeFilter(rawFilter)
      const { csv, rowCount } = generateUsageCsv(filter)

      const win = getMainWindow()
      const defaultDir = app.getPath('downloads')
      const defaultPath = path.join(defaultDir, buildDefaultCsvFilename(filter))

      const dialogOptions: Electron.SaveDialogOptions = {
        title: 'Exportar histórico de uso (CSV)',
        defaultPath,
        filters: [
          { name: 'CSV (UTF-8)', extensions: ['csv'] },
          { name: 'Todos os arquivos', extensions: ['*'] }
        ]
      }

      const result = win
        ? await dialog.showSaveDialog(win, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions)

      if (result.canceled || !result.filePath) {
        return { saved: false, rowCount }
      }

      fs.writeFileSync(result.filePath, csv, 'utf-8')
      return {
        saved: true,
        filePath: result.filePath,
        rowCount
      }
    }
  )
}
