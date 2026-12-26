import React, { useEffect, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Lock } from 'lucide-react'
import { slugifyVaultName, VAULT_SECRET_TYPES } from '../../../../shared/vault'
import type {
  VaultMutationResult,
  VaultSecretMeta,
  VaultSecretType,
  VaultStatus
} from '../../types'
import { VAULT_TYPE_LABELS } from './vaultUtils'

export type VaultSecretModalMode = 'create' | 'edit' | 'replace'

interface VaultSecretModalProps {
  open: boolean
  mode: VaultSecretModalMode
  secret: VaultSecretMeta | null
  vaultStatus: VaultStatus | null
  onClose: () => void
  onSaved: (secrets?: VaultSecretMeta[]) => void
}

export const VaultSecretModal: React.FC<VaultSecretModalProps> = ({
  open,
  mode,
  secret,
  vaultStatus,
  onClose,
  onSaved
}) => {
  const [type, setType] = useState<VaultSecretType>('api-key')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [username, setUsername] = useState('')
  const [value, setValue] = useState('')
  const [showValue, setShowValue] = useState(false)
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [allowBasicText, setAllowBasicText] = useState(false)
  const [needsBasicTextConfirm, setNeedsBasicTextConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setSaving(false)
    setShowValue(false)
    setAllowBasicText(false)
    setNeedsBasicTextConfirm(false)

    if (mode === 'create') {
      setType('api-key')
      setName('')
      setSlug('')
      setSlugTouched(false)
      setUsername('')
      setValue('')
      setUrl('')
      setDescription('')
    } else if (secret) {
      setType(secret.type)
      setName(secret.name)
      setSlug(secret.slug)
      setSlugTouched(true)
      setUsername(secret.username || '')
      setValue('')
      setUrl(secret.url || '')
      setDescription(secret.description || '')
    }
  }, [open, mode, secret])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, saving, onClose])

  if (!open) return null

  const handleNameChange = (nextName: string): void => {
    setName(nextName)
    if (mode === 'create' && !slugTouched) {
      setSlug(nextName.trim() ? slugifyVaultName(nextName) : '')
    }
  }

  const handleSlugChange = (nextSlug: string): void => {
    setSlugTouched(true)
    setSlug(nextSlug.toLowerCase().replace(/[^a-z0-9-]/g, ''))
  }

  const showBasicTextCheckbox =
    (mode === 'create' || mode === 'replace') &&
    (Boolean(vaultStatus?.isBasicText) || needsBasicTextConfirm)

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (saving) return
    setError(null)

    if (showBasicTextCheckbox && !allowBasicText) {
      setNeedsBasicTextConfirm(true)
      setError('Confirme que deseja salvar usando o backend basic_text.')
      return
    }

    setSaving(true)
    try {
      let result: VaultMutationResult
      if (mode === 'create') {
        result = await window.winessAPI.vault.create({
          type,
          name,
          slug: slug || undefined,
          value,
          ...(type === 'login' ? { username } : {}),
          url,
          description,
          allowBasicText
        })
      } else if (mode === 'edit' && secret) {
        result = await window.winessAPI.vault.updateMeta({
          id: secret.id,
          type,
          name,
          ...(type === 'login' ? { username } : {}),
          url,
          description
        })
      } else if (mode === 'replace' && secret) {
        result = await window.winessAPI.vault.replaceValue({
          id: secret.id,
          value,
          allowBasicText
        })
      } else {
        return
      }

      if (!result.ok) {
        if (result.code === 'BASIC_TEXT_CONFIRMATION_REQUIRED') {
          setNeedsBasicTextConfirm(true)
        }
        setError(result.error || 'Não foi possível salvar no Cofre.')
        return
      }

      onSaved(result.secrets)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado ao salvar no Cofre.')
    } finally {
      setSaving(false)
    }
  }

  const title =
    mode === 'create'
      ? 'Novo segredo'
      : mode === 'edit'
        ? 'Editar segredo'
        : 'Substituir valor'

  const subtitle =
    mode === 'create'
      ? 'O valor é cifrado ao salvar e não poderá ser visto depois.'
      : mode === 'edit'
        ? 'Atualize os dados deste segredo. A referência permanece igual.'
        : `Defina um novo valor cifrado para ${secret?.name || 'este segredo'}.`

  const submitLabel =
    mode === 'create'
      ? 'Salvar no Cofre'
      : mode === 'edit'
        ? 'Salvar alterações'
        : 'Substituir valor'

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 grid place-items-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vault-modal-title"
        className="w-full max-w-[520px] rounded-[12px] bg-[var(--raise)] border border-[var(--line)] shadow-winess-modal overflow-hidden"
      >
        <div className="px-[20px] pt-[18px] pb-[4px]">
          <h2
            id="vault-modal-title"
            className="text-[15px] font-semibold text-[var(--text)] tracking-[-0.01em]"
          >
            {title}
          </h2>
          <p className="text-[12px] text-[var(--muted)] mt-[2px]">{subtitle}</p>
        </div>

        <div className="px-[20px] pt-[12px] pb-[18px] flex flex-col gap-[13px]">
          {mode !== 'replace' && (
            <>
              <div className="flex flex-col gap-[6px]">
                <span className="text-[12px] font-medium text-[var(--text)]">Tipo</span>
                <div className="inline-flex self-start p-[2px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)]">
                  {VAULT_SECRET_TYPES.map((t) => {
                    const active = type === t
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setType(t)}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] transition-colors ${
                          active
                            ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {VAULT_TYPE_LABELS[t]}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-[6px]">
                <span className="text-[12px] font-medium text-[var(--text)]">Nome</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Ex.: OpenRouter"
                  className="h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_2px_var(--accent-soft)]"
                />
              </label>

              <label className="flex flex-col gap-[6px]">
                <span className="text-[12px] font-medium text-[var(--text)]">Referência</span>
                <div
                  className={`flex items-center h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[12px] ${
                    mode === 'edit'
                      ? 'opacity-70 cursor-not-allowed'
                      : 'focus-within:border-[var(--accent)] focus-within:shadow-[0_0_0_2px_var(--accent-soft)]'
                  }`}
                >
                  <span className="text-[var(--faint)] select-none">{'{{cofre:'}</span>
                  <input
                    type="text"
                    value={slug}
                    disabled={mode === 'edit'}
                    onChange={(e) => handleSlugChange(e.target.value)}
                    placeholder="openrouter"
                    className="flex-1 min-w-0 bg-transparent text-[var(--text)] placeholder:text-[var(--faint)] outline-none disabled:cursor-not-allowed"
                  />
                  <span className="text-[var(--faint)] select-none">{'}}'}</span>
                </div>
                <span className="text-[11.5px] text-[var(--faint)] leading-[1.4]">
                  {mode === 'edit'
                    ? 'A referência não pode ser alterada após a criação.'
                    : 'Gerada a partir do nome. Use nos agentes e provedores.'}
                </span>
              </label>

              {type === 'login' && (
                <label className="flex flex-col gap-[6px]">
                  <span className="text-[12px] font-medium text-[var(--text)]">
                    Usuário ou e-mail
                  </span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="suporte@empresa.com"
                    className="h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_2px_var(--accent-soft)]"
                  />
                </label>
              )}
            </>
          )}

          {(mode === 'create' || mode === 'replace') && (
            <label className="flex flex-col gap-[6px]">
              <span className="text-[12px] font-medium text-[var(--text)]">
                {mode === 'replace' ? 'Novo valor' : 'Valor'}
              </span>
              <div className="flex items-center h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] focus-within:border-[var(--accent)] focus-within:shadow-[0_0_0_2px_var(--accent-soft)]">
                <input
                  type={showValue ? 'text' : 'password'}
                  required
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  autoComplete="new-password"
                  placeholder="••••••••••••••••••••"
                  className="flex-1 min-w-0 bg-transparent text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowValue((prev) => !prev)}
                  title={showValue ? 'Ocultar valor' : 'Mostrar valor'}
                  className="ml-2 text-[var(--faint)] hover:text-[var(--text)] transition-colors"
                >
                  {showValue ? (
                    <EyeOff strokeWidth={1.6} className="w-[14px] h-[14px]" />
                  ) : (
                    <Eye strokeWidth={1.6} className="w-[14px] h-[14px]" />
                  )}
                </button>
              </div>
              <span className="flex items-center gap-[5px] text-[11.5px] text-[var(--faint)] leading-[1.4]">
                <Lock strokeWidth={1.6} className="w-[11px] h-[11px] shrink-0" />
                <span>Depois de salvo, só dá pra substituir.</span>
              </span>
            </label>
          )}

          {mode !== 'replace' && (
            <>
              <label className="flex flex-col gap-[6px]">
                <span className="text-[12px] font-medium text-[var(--text)]">
                  Site ou URL (opcional)
                </span>
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://openrouter.ai"
                  className="h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] font-mono text-[12px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_2px_var(--accent-soft)]"
                />
              </label>

              <label className="flex flex-col gap-[6px]">
                <span className="text-[12px] font-medium text-[var(--text)]">
                  Descrição (opcional)
                </span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Para que serve este segredo"
                  rows={2}
                  className="min-h-[58px] px-[10px] py-[8px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none resize-none focus:border-[var(--accent)] focus:shadow-[0_0_0_2px_var(--accent-soft)]"
                />
              </label>
            </>
          )}

          {showBasicTextCheckbox && (
            <label className="flex items-start gap-[8px] p-[10px] rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber-line)] text-[12px] text-[var(--amber-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={allowBasicText}
                onChange={(e) => setAllowBasicText(e.target.checked)}
                className="mt-[2px] accent-[var(--amber)]"
              />
              <span>
                <span className="inline-flex items-center gap-1 font-medium">
                  <AlertTriangle strokeWidth={1.7} className="w-[13px] h-[13px] shrink-0" />
                  Chaveiro do sistema indisponível (basic_text).
                </span>{' '}
                Entendo que o segredo ficará apenas ofuscado neste computador.
              </span>
            </label>
          )}

          {error && (
            <div className="px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-[8px] px-[20px] py-[12px] border-t border-[var(--line)] bg-[var(--hover)]">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-[30px] px-[12px] rounded-[7px] text-[12.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover-strong)] transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-[30px] px-[12px] rounded-[7px] bg-[var(--accent)] hover:opacity-95 text-white text-[12.5px] font-medium transition-opacity disabled:opacity-50"
          >
            {saving ? 'Salvando…' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
