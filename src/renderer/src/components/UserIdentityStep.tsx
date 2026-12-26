import React, { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { resolveUserDisplay, USER_DISPLAY_NAME_MAX_LENGTH } from '../../../shared/userProfile'
import { UserAvatar } from './UserAvatar'
import { WinessOriginalIcon } from './WinessLogo'

interface UserIdentityStepProps {
  initialName: string
  suggestedName: string
  stepLabel?: string
  onSubmit: (name: string) => Promise<void> | void
  /** Presente só na tela avulsa, para quem já tinha o app configurado. */
  onSkip?: () => Promise<void> | void
}

export const UserIdentityStep: React.FC<UserIdentityStepProps> = ({
  initialName,
  suggestedName,
  stepLabel,
  onSubmit,
  onSkip
}) => {
  const [name, setName] = useState<string>(initialName)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [error, setError] = useState<string>('')

  const isStandalone = Boolean(onSkip)
  const isSuggestion = Boolean(suggestedName) && initialName === suggestedName
  const { initial } = resolveUserDisplay(name)

  const run = async (action: () => Promise<void> | void): Promise<void> => {
    setIsSaving(true)
    setError('')
    try {
      await action()
    } catch (err) {
      console.error('[Winess] Failed to save user name:', err)
      setError('Não foi possível salvar o nome. Tente novamente.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (isSaving) return
    void run(() => onSubmit(name))
  }

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--text)] flex flex-col items-center justify-center p-6 select-none overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="max-w-md w-full bg-[var(--side)] border border-[var(--line)] rounded-[12px] overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-[var(--line)] flex flex-col items-center text-center">
          <WinessOriginalIcon size={64} className="w-16 h-16 mb-3 shrink-0" />
          {stepLabel && <span className="text-[11px] text-[var(--faint)] mb-1">{stepLabel}</span>}
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--text)]">
            Como podemos chamar você?
          </h1>
        </div>

        <div className="p-6 flex flex-col items-center gap-4">
          <UserAvatar initial={initial} size="lg" />

          <div className="w-full flex flex-col gap-[6px]">
            <label htmlFor="winess-user-name" className="text-[12px] font-medium text-[var(--text)]">
              Seu nome
            </label>
            <input
              id="winess-user-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.target.select()}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={USER_DISPLAY_NAME_MAX_LENGTH}
              className="h-[32px] px-[10px] rounded-[8px] bg-[var(--field)] border border-[var(--fieldline)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--faint)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_2px_var(--accent-soft)]"
            />
            <span className="text-[11.5px] text-[var(--faint)] leading-[1.4]">
              {isSuggestion
                ? 'Sugerimos o nome de usuário deste computador. Você pode alterá-lo.'
                : 'Digite como prefere ser chamado.'}
            </span>
            {!name.trim() && (
              <span className="text-[11.5px] text-[var(--muted)] leading-[1.4]">
                Se deixar em branco, usaremos “Usuário”.
              </span>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="w-full px-[10px] py-[8px] rounded-[8px] bg-[var(--red-soft)] border border-[var(--red-line)] text-[12px] text-[var(--red-text)]"
            >
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-[var(--panel)] border-t border-[var(--line)] flex flex-col gap-3">
          <span className="text-xs text-[var(--muted)]">
            Salvo neste computador em{' '}
            <code className="text-[var(--text)] font-mono">~/.winess/config.json</code>.
          </span>
          <div className="flex items-center justify-end gap-2.5">
            {onSkip && (
              <button
                type="button"
                onClick={() => void run(onSkip)}
                disabled={isSaving}
                className="px-3.5 py-2 rounded-[8px] bg-[var(--raise)] hover:bg-[var(--sel)] border border-[var(--line)] text-[var(--text)] text-xs font-medium transition-colors disabled:opacity-40"
              >
                Agora não
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-medium transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>{isSaving ? 'Salvando…' : isStandalone ? 'Salvar' : 'Continuar'}</span>
              {!isStandalone && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
