import type { PrivacyCategoryId, PrivacyUsageRow } from '../../../../shared/privacy'

export { buildExportFileName } from '../../../../shared/privacy'

export const PRIVACY_CATEGORY_LABELS: Record<PrivacyCategoryId, string> = {
  sessions: 'Histórico de chats',
  agentRuns: 'Execuções de agentes',
  usage: 'Histórico de uso',
  modelsCache: 'Cache de modelos',
  library: 'Arquivos da biblioteca',
  config: 'Configurações',
  memory: 'Memória',
  projects: 'Projetos e Kanban',
  agents: 'Agentes',
  skills: 'Skills',
  plugins: 'Plugins',
  vault: 'Cofre (criptografado)',
  system: 'Sistema'
}

export const PRIVACY_CLEAR_CONSEQUENCES: Partial<Record<PrivacyCategoryId, string>> = {
  sessions: 'Todas as conversas salvas serão removidas. Projetos e agentes continuam.',
  agentRuns:
    'O histórico e as saídas das execuções de agentes serão removidos. Os agentes continuam configurados.',
  usage: 'Os registros de consumo e limites serão zerados. A aba Uso recomeça do zero.',
  modelsCache: 'A lista de modelos será redescoberta na próxima consulta.',
  library:
    'Os arquivos copiados para a biblioteca serão removidos. Arquivos originais no seu computador não são afetados.'
}

export function sortUsageRows(rows: readonly PrivacyUsageRow[]): PrivacyUsageRow[] {
  return [...rows].sort((a, b) => b.bytes - a.bytes)
}

export function formatItemCount(items: number): string {
  if (items <= 0) return ''
  return items === 1 ? '1 item' : `${items} itens`
}

export function cleanPrivacyError(err: unknown, fallback: string): string {
  if (!err) return fallback
  const raw = err instanceof Error ? err.message : String(err)
  const cleaned = raw
    .replace(/^(?:Error:\s*)?Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
    .trim()
  return cleaned || fallback
}

export function showPrivacyToast(message: string): void {
  window.dispatchEvent(
    new CustomEvent('winess:show-toast', { detail: { message, variant: 'info' } })
  )
}
