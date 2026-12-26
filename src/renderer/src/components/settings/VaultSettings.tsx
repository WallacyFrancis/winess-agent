import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Lock, Plus, Search, X } from 'lucide-react'
import type { VaultSecretMeta, VaultStatus } from '../../types'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { VaultDeleteModal } from './VaultDeleteModal'
import { VaultRow } from './VaultRow'
import { VaultSecretModal, VaultSecretModalMode } from './VaultSecretModal'
import { filterVaultSecrets, formatVaultBackendLabel } from './vaultUtils'

export interface VaultSettingsProps {
  saveState: SettingsSaveState
  lastSavedAt: string | null
}

export const VaultSettings: React.FC<VaultSettingsProps> = ({ saveState, lastSavedAt }) => {
  const [secrets, setSecrets] = useState<VaultSecretMeta[]>([])
  const [vaultStatus, setVaultStatus] = useState<VaultStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<VaultSecretModalMode>('create')
  const [activeSecret, setActiveSecret] = useState<VaultSecretMeta | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VaultSecretMeta | null>(null)
  const [basicTextHelpOpen, setBasicTextHelpOpen] = useState(false)

  const loadVaultData = useCallback(async (): Promise<void> => {
    try {
      const [list, status] = await Promise.all([
        window.winessAPI.vault.list(),
        window.winessAPI.vault.getStatus()
      ])
      setSecrets(list)
      setVaultStatus(status)
    } catch (err) {
      console.error('[VaultSettings] Failed to load vault data:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadVaultData()
    const unsubscribe = window.winessAPI.vault.onChanged((nextSecrets) => {
      setSecrets(nextSecrets)
    })
    return () => unsubscribe()
  }, [loadVaultData])

  const filteredSecrets = useMemo(
    () => filterVaultSecrets(secrets, searchQuery),
    [secrets, searchQuery]
  )

  const handleCopyRef = useCallback((secret: VaultSecretMeta): void => {
    const refText = `{{cofre:${secret.slug}}}`
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(refText)
    }
  }, [])

  const openCreateModal = useCallback((): void => {
    setActiveSecret(null)
    setModalMode('create')
    setModalOpen(true)
  }, [])

  const openEditModal = useCallback((secret: VaultSecretMeta): void => {
    setActiveSecret(secret)
    setModalMode('edit')
    setModalOpen(true)
  }, [])

  const openReplaceModal = useCallback((secret: VaultSecretMeta): void => {
    setActiveSecret(secret)
    setModalMode('replace')
    setModalOpen(true)
  }, [])

  const handleSaved = useCallback(
    (nextSecrets?: VaultSecretMeta[]): void => {
      if (nextSecrets) {
        setSecrets(nextSecrets)
      } else {
        void loadVaultData()
      }
    },
    [loadVaultData]
  )

  const backendLabel = vaultStatus ? formatVaultBackendLabel(vaultStatus.backend) : '…'

  return (
    <>
      <SettingsHeader
        title="Cofre"
        description="Chaves, tokens e senhas que o Winess usa sem mostrar no chat"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      <div className="flex items-center gap-[9px] px-[14px] py-[9px] rounded-[10px] bg-[var(--raise)] border border-[var(--line)] text-[12px] text-[var(--muted)]">
        <Lock strokeWidth={1.6} className="w-[14px] h-[14px] text-[var(--faint)] shrink-0" />
        <span className="min-w-0">
          Os valores ficam cifrados pelo chaveiro do sistema e nunca aparecem na interface, no chat
          ou nos logs.
        </span>
        <span className="ml-auto font-mono text-[11px] text-[var(--faint)] whitespace-nowrap shrink-0">
          safeStorage · {backendLabel}
        </span>
      </div>

      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="flex items-center gap-[8px] px-[14px] py-[11px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Segredos</h2>
          <span className="inline-flex items-center justify-center min-w-[20px] h-[18px] px-[6px] rounded-full bg-[var(--sel)] text-[11px] font-medium text-[var(--muted)]">
            {secrets.length}
          </span>

          {secrets.length > 0 && (
            <div className="ml-auto flex items-center gap-[8px]">
              <label className="relative flex items-center h-[28px] w-[190px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] px-[8px] gap-[6px] focus-within:border-[var(--accent)]">
                <Search
                  strokeWidth={1.6}
                  className="w-[12.5px] h-[12.5px] text-[var(--faint)] shrink-0"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar segredo"
                  className="flex-1 min-w-0 bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="text-[var(--faint)] hover:text-[var(--text)]"
                  >
                    <X strokeWidth={1.7} className="w-[12px] h-[12px]" />
                  </button>
                )}
              </label>

              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-[5px] h-[28px] px-[10px] rounded-[7px] bg-[var(--accent)] hover:opacity-95 text-white text-[12px] font-medium whitespace-nowrap transition-opacity"
              >
                <Plus strokeWidth={1.9} className="w-[13px] h-[13px]" />
                <span>Novo segredo</span>
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="px-[14px] py-[28px] text-center text-[12.5px] text-[var(--muted)]">
            Carregando segredos…
          </div>
        ) : secrets.length === 0 ? (
          <div className="flex flex-col items-center text-center px-[28px] pt-[40px] pb-[44px] gap-[8px]">
            <span className="w-[40px] h-[40px] rounded-[10px] bg-[var(--sel)] grid place-items-center text-[var(--muted)] mb-[4px]">
              <Lock strokeWidth={1.6} className="w-[20px] h-[20px]" />
            </span>
            <div className="text-[13.5px] font-medium text-[var(--text)]">
              Nenhum segredo guardado
            </div>
            <div className="text-[12.5px] text-[var(--muted)] max-w-[360px] leading-relaxed">
              Guarde chaves de API, tokens e senhas para os agentes usarem sem expor o valor.
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-[6px] inline-flex items-center gap-[5px] h-[30px] px-[12px] rounded-[7px] bg-[var(--accent)] hover:opacity-95 text-white text-[12.5px] font-medium transition-opacity"
            >
              <Plus strokeWidth={1.9} className="w-[13px] h-[13px]" />
              <span>Novo segredo</span>
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[28px_minmax(0,1fr)_96px_150px_76px_24px] gap-x-[14px] items-center h-[28px] px-[14px] border-b border-[var(--line)] text-[10.5px] font-medium text-[var(--faint)]">
              <span />
              <span>Nome</span>
              <span>Tipo</span>
              <span>Usado por</span>
              <span>Último uso</span>
              <span />
            </div>

            {filteredSecrets.length === 0 ? (
              <div className="px-[14px] py-[28px] text-center text-[12.5px] text-[var(--muted)]">
                Nenhum segredo encontrado para &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div>
                {filteredSecrets.map((secret) => (
                  <VaultRow
                    key={secret.id}
                    secret={secret}
                    onCopyRef={handleCopyRef}
                    onEditMeta={openEditModal}
                    onReplaceValue={openReplaceModal}
                    onRequestDelete={setDeleteTarget}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {vaultStatus?.isBasicText && (
        <div className="flex items-center gap-[9px] pl-[14px] pr-[10px] py-[9px] rounded-[10px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[12px] text-[var(--amber-text)] leading-[1.45]">
          <AlertTriangle strokeWidth={1.7} className="w-[14px] h-[14px] shrink-0" />
          <span className="min-w-0">
            O chaveiro do sistema não está disponível (basic_text). Os segredos ficam só ofuscados
            neste computador.
          </span>
          <button
            type="button"
            onClick={() => setBasicTextHelpOpen(true)}
            className="ml-auto h-[24px] px-[8px] rounded-[6px] border border-[var(--amber-line)] text-[12px] font-medium text-[var(--amber-text)] hover:bg-[var(--amber-soft-hover)] whitespace-nowrap shrink-0 transition-colors"
          >
            Saiba mais
          </button>
        </div>
      )}

      <VaultSecretModal
        open={modalOpen}
        mode={modalMode}
        secret={activeSecret}
        vaultStatus={vaultStatus}
        onClose={() => setModalOpen(false)}
        onSaved={handleSaved}
      />

      <VaultDeleteModal
        secret={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleSaved}
      />

      {basicTextHelpOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/55 grid place-items-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setBasicTextHelpOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="basic-text-help-title"
            className="w-full max-w-[440px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] shadow-winess-modal overflow-hidden"
          >
            <div className="px-[20px] pt-[18px] pb-[6px]">
              <h2
                id="basic-text-help-title"
                className="text-[14.5px] font-semibold text-[var(--text)]"
              >
                Como ativar o chaveiro do sistema
              </h2>
              <p className="text-[12px] text-[var(--muted)] mt-[4px] leading-relaxed">
                O Electron <span className="font-mono">safeStorage</span> recorreu ao modo{' '}
                <span className="font-mono">basic_text</span> porque nenhum serviço de chaveiro do
                SO foi detectado nesta sessão.
              </p>
            </div>
            <div className="px-[20px] py-[12px] flex flex-col gap-[10px] text-[12px] text-[var(--muted)] leading-relaxed">
              <div>
                <div className="font-medium text-[var(--text)] mb-[2px]">
                  GNOME / Ubuntu / Pop!_OS (libsecret)
                </div>
                <p>
                  Instale e inicie o{' '}
                  <span className="font-mono text-[var(--text)]">gnome-keyring</span> (e{' '}
                  <span className="font-mono text-[var(--text)]">libsecret-1-0</span>) e faça login
                  com a sessão gráfica desbloqueada.
                </p>
              </div>
              <div>
                <div className="font-medium text-[var(--text)] mb-[2px]">KDE Plasma (KWallet)</div>
                <p>
                  Habilite o <span className="font-mono text-[var(--text)]">kwalletd</span> /{' '}
                  <span className="font-mono text-[var(--text)]">kwalletmanager</span> nas
                  preferências da sessão e reinicie o Winess Agent.
                </p>
              </div>
            </div>
            <div className="flex justify-end px-[20px] py-[12px] border-t border-[var(--line)] bg-[var(--hover)]">
              <button
                type="button"
                onClick={() => setBasicTextHelpOpen(false)}
                className="h-[30px] px-[12px] rounded-[7px] bg-[var(--accent)] hover:opacity-95 text-white text-[12.5px] font-medium transition-opacity"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
