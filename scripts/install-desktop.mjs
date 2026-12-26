import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { installDesktop } from './lib/desktop-install.mjs'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const { desktopFilePath } = installDesktop({
  rootDir: ROOT_DIR,
  log: (m) => console.log(`[install:desktop] ${m}`),
  warn: (m) => console.warn(`[install:desktop] ${m}`)
})

try {
  execFileSync('desktop-file-validate', [desktopFilePath], { stdio: 'inherit' })
  console.log('[install:desktop] Validated via desktop-file-validate')
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}
