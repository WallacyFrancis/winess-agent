import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Bell, Bot, Calendar, Clock, MessageSquare } from 'lucide-react'
import { isValidTimeHHMM } from '../../../../shared/settings'
import type {
  NotificationPauseMode,
  NotificationsSettings as NotificationsSettingsType,
  NotificationsSettingsUpdatePatch
} from '../../types'
import { InlineSelect } from '../shared/InlineSelect'
import { NotificationPreview } from './NotificationPreview'
import { Segmented } from './Segmented'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { Toggle } from './Toggle'
import {
  CHAT_MIN_DURATION_OPTIONS,
  computePausedUntilIso,
  formatPauseStatusLabel,
  isPauseModeActive,
  parseChatMinDurationSec,
  PAUSE_MODE_OPTIONS,
  ROUTINE_FILTER_OPTIONS,
  TOAST_DURATION_OPTIONS
} from './notificationSettingsUtils'

interface NotificationsSettingsProps {
  settings: NotificationsSettingsType
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: NotificationsSettingsUpdatePatch) => void | Promise<void>
  onTestNotification: () => void | Promise<void>
}

export const NotificationsSettings: React.FC<NotificationsSettingsProps> = ({
  settings,
  saveState,
  lastSavedAt,
  onUpdate,
  onTestNotification
}) => {
  const [quietStartDraft, setQuietStartDraft] = useState(settings.quietHoursStart)
  const [quietEndDraft, setQuietEndDraft] = useState(settings.quietHoursEnd)

  useEffect(() => {
    setQuietStartDraft(settings.quietHoursStart)
  }, [settings.quietHoursStart])

  useEffect(() => {
    setQuietEndDraft(settings.quietHoursEnd)
  }, [settings.quietHoursEnd])

  const pauseStatusLabel = useMemo(
    () => formatPauseStatusLabel(settings),
    [settings.pauseMode, settings.pausedUntil]
  )

  const masterDisabled = !settings.enabled

  const handleTogglePause = (mode: Exclude<NotificationPauseMode, 'none'>): void => {
    if (masterDisabled) return
    const alreadyActive = isPauseModeActive(settings, mode)
    if (alreadyActive) {
      void onUpdate({ pauseMode: 'none', pausedUntil: null })
      return
    }
    if (mode === 'indefinite') {
      void onUpdate({ pauseMode: 'indefinite', pausedUntil: null })
      return
    }
    void onUpdate({
      pauseMode: mode,
      pausedUntil: computePausedUntilIso(mode)
    })
  }

  const commitQuietTime = (field: 'quietHoursStart' | 'quietHoursEnd', draft: string): void => {
    const trimmed = draft.trim()
    if (isValidTimeHHMM(trimmed)) {
      if (trimmed !== settings[field]) {
        void onUpdate({ [field]: trimmed })
      }
    } else {
      if (field === 'quietHoursStart') {
        setQuietStartDraft(settings.quietHoursStart)
      } else {
        setQuietEndDraft(settings.quietHoursEnd)
      }
    }
  }

  return (
    <>
      <SettingsHeader
        title="Notificações"
        description="Avisos do sistema, eventos e horários de silêncio"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Grupo 1 — Geral */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Geral</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <NotificationPreview showPreview={settings.showPreview} enabled={settings.enabled} />

          <SettingRow
            title="Ativar notificações do sistema"
            description="Usa as notificações nativas do sistema operacional"
          >
            <Toggle
              checked={settings.enabled}
              ariaLabel="Ativar notificações do sistema"
              onChange={(enabled) => {
                void onUpdate({ enabled })
              }}
            />
          </SettingRow>

          <SettingRow
            title="Só quando o Winess estiver em segundo plano"
            description="Janela minimizada, sem foco ou na bandeja"
            disabled={masterDisabled}
          >
            <Toggle
              checked={settings.onlyInBackground}
              disabled={masterDisabled}
              ariaLabel="Só quando o Winess estiver em segundo plano"
              onChange={(onlyInBackground) => {
                void onUpdate({ onlyInBackground })
              }}
            />
          </SettingRow>

          <SettingRow title="Som" disabled={masterDisabled}>
            <Toggle
              checked={settings.sound}
              disabled={masterDisabled}
              ariaLabel="Som"
              onChange={(sound) => {
                void onUpdate({ sound })
              }}
            />
          </SettingRow>

          <SettingRow title="Notificação de teste" disabled={masterDisabled}>
            <button
              type="button"
              disabled={masterDisabled}
              onClick={() => {
                void onTestNotification()
              }}
              className={`h-[28px] px-[10px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] text-[12px] font-medium text-[var(--text)] inline-flex items-center gap-[6px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                masterDisabled
                  ? 'opacity-50 cursor-not-allowed'
                  : 'hover:bg-[var(--hover)] cursor-pointer'
              }`}
            >
              <Bell className="w-[13px] h-[13px]" />
              <span>Enviar teste</span>
            </button>
          </SettingRow>
        </div>
      </section>

      {/* Grupo 2 — Eventos */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Eventos</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          {/* Resposta do chat concluída */}
          <div
            className={`py-[12px] px-[14px] flex items-center justify-between gap-[12px] ${
              masterDisabled ? 'opacity-50' : ''
            }`}
          >
            <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
              <MessageSquare className="w-[14px] h-[14px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                Resposta do chat concluída
              </div>
              <div className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug flex flex-wrap items-center gap-x-[4px]">
                <span>Só quando a resposta demorar mais que</span>
                <InlineSelect
                  value={String(settings.chatMinDurationSec)}
                  options={CHAT_MIN_DURATION_OPTIONS}
                  ariaLabel="Tempo mínimo da resposta do chat"
                  disabled={masterDisabled || !settings.chatCompleted}
                  variant="field"
                  className="!h-[22px] !px-[6px] !text-[11.5px] !rounded-[6px] !gap-[3px]"
                  onChange={(value) => {
                    void onUpdate({ chatMinDurationSec: parseChatMinDurationSec(value) })
                  }}
                />
              </div>
            </div>
            <div className={`shrink-0 ${masterDisabled ? 'pointer-events-none' : ''}`}>
              <Toggle
                checked={settings.chatCompleted}
                disabled={masterDisabled}
                ariaLabel="Resposta do chat concluída"
                onChange={(chatCompleted) => {
                  void onUpdate({ chatCompleted })
                }}
              />
            </div>
          </div>

          {/* Agente terminou uma execução */}
          <div
            className={`py-[12px] px-[14px] flex items-center justify-between gap-[12px] ${
              masterDisabled ? 'opacity-50' : ''
            }`}
          >
            <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
              <Bot className="w-[14px] h-[14px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                Agente terminou uma execução
              </div>
            </div>
            <div className={`shrink-0 ${masterDisabled ? 'pointer-events-none' : ''}`}>
              <Toggle
                checked={settings.agentFinished}
                disabled={masterDisabled}
                ariaLabel="Agente terminou uma execução"
                onChange={(agentFinished) => {
                  void onUpdate({ agentFinished })
                }}
              />
            </div>
          </div>

          {/* Lembretes de prazo do Kanban */}
          <div
            className={`py-[12px] px-[14px] flex items-center justify-between gap-[12px] ${
              masterDisabled ? 'opacity-50' : ''
            }`}
          >
            <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
              <Bell className="w-[14px] h-[14px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                Lembretes de prazo do Kanban
              </div>
              <div className="text-[11.5px] text-[var(--muted)] leading-snug">
                Avisa 30 min antes do prazo dos cartões com lembrete ativo.
              </div>
            </div>
            <div className={`shrink-0 ${masterDisabled ? 'pointer-events-none' : ''}`}>
              <Toggle
                checked={settings.kanbanDueReminder}
                disabled={masterDisabled}
                ariaLabel="Lembretes de prazo do Kanban"
                onChange={(kanbanDueReminder) => {
                  void onUpdate({ kanbanDueReminder })
                }}
              />
            </div>
          </div>

          {/* Rotina agendada rodou + sub-linha Sempre | Só falhas */}
          <div className={masterDisabled ? 'opacity-50' : ''}>
            <div className="py-[12px] px-[14px] flex items-center justify-between gap-[12px]">
              <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
                <Calendar className="w-[14px] h-[14px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                  Rotina agendada rodou
                </div>
              </div>
              <div className={`shrink-0 ${masterDisabled ? 'pointer-events-none' : ''}`}>
                <Toggle
                  checked={settings.routineRan}
                  disabled={masterDisabled}
                  ariaLabel="Rotina agendada rodou"
                  onChange={(routineRan) => {
                    void onUpdate({ routineRan })
                  }}
                />
              </div>
            </div>

            <div className="pb-[12px] pr-[14px] pl-[54px]">
              <div
                role="radiogroup"
                aria-label="Filtro de rotina agendada"
                className="p-[3px] rounded-[9px] bg-[var(--field)] border border-[var(--fieldline)] inline-flex items-center gap-[2px]"
              >
                {ROUTINE_FILTER_OPTIONS.map((opt) => {
                  const isActive = settings.routineFilter === opt.value
                  const segDisabled = masterDisabled || !settings.routineRan
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      disabled={segDisabled}
                      onClick={() => {
                        if (!segDisabled && opt.value !== settings.routineFilter) {
                          void onUpdate({ routineFilter: opt.value })
                        }
                      }}
                      className={`h-[22px] px-[9px] rounded-[6px] text-[11.5px] whitespace-nowrap inline-flex items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                        segDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        isActive
                          ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Erro de CLI */}
          <div
            className={`py-[12px] px-[14px] flex items-center justify-between gap-[12px] ${
              masterDisabled ? 'opacity-50' : ''
            }`}
          >
            <span className="w-[28px] h-[28px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] grid place-items-center text-[var(--muted)] shrink-0">
              <AlertTriangle className="w-[14px] h-[14px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-[var(--text)] leading-snug">
                Erro de CLI
              </div>
              <div className="text-[12px] text-[var(--muted)] mt-[2px] leading-snug">
                CLI não encontrado, timeout ou limite de uso
              </div>
            </div>
            <div className={`shrink-0 ${masterDisabled ? 'pointer-events-none' : ''}`}>
              <Toggle
                checked={settings.cliError}
                disabled={masterDisabled}
                ariaLabel="Erro de CLI"
                onChange={(cliError) => {
                  void onUpdate({ cliError })
                }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Grupo 3 — Não perturbe */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Não perturbe</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <SettingRow title="Pausar notificações" disabled={masterDisabled}>
            <span className="text-[12px] text-[var(--faint)] whitespace-nowrap">
              {pauseStatusLabel}
            </span>
            <div
              role="group"
              aria-label="Pausar notificações"
              className="p-[3px] rounded-[9px] bg-[var(--field)] border border-[var(--fieldline)] inline-flex items-center gap-[2px] shrink-0"
            >
              {PAUSE_MODE_OPTIONS.map((opt) => {
                const isActive = isPauseModeActive(settings, opt.value)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    disabled={masterDisabled}
                    onClick={() => handleTogglePause(opt.value)}
                    className={`h-[26px] px-[10px] rounded-[6px] text-[12px] whitespace-nowrap inline-flex items-center transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                      masterDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      isActive
                        ? 'bg-[var(--sel)] text-[var(--text)] font-medium'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </SettingRow>

          <div className={masterDisabled ? 'opacity-50' : ''}>
            <SettingRow title="Horário silencioso" disabled={masterDisabled}>
              <Toggle
                checked={settings.quietHoursEnabled}
                disabled={masterDisabled}
                ariaLabel="Horário silencioso"
                onChange={(quietHoursEnabled) => {
                  void onUpdate({ quietHoursEnabled })
                }}
              />
            </SettingRow>

            <div className="px-[14px] pb-[12px] flex items-center gap-[8px]">
              <label
                className={`inline-flex items-center gap-[6px] h-[28px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] ${
                  masterDisabled || !settings.quietHoursEnabled ? 'opacity-50' : ''
                }`}
              >
                <Clock className="w-[12px] h-[12px] text-[var(--faint)] shrink-0" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  aria-label="Início do horário silencioso"
                  value={quietStartDraft}
                  disabled={masterDisabled || !settings.quietHoursEnabled}
                  onChange={(e) => setQuietStartDraft(e.target.value)}
                  onBlur={() => commitQuietTime('quietHoursStart', quietStartDraft)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitQuietTime('quietHoursStart', quietStartDraft)
                      e.currentTarget.blur()
                    }
                  }}
                  className="w-[42px] bg-transparent font-mono text-[12px] text-[var(--text)] focus:outline-none disabled:cursor-not-allowed"
                />
              </label>
              <span className="text-[12px] text-[var(--faint)]">até</span>
              <label
                className={`inline-flex items-center gap-[6px] h-[28px] px-[9px] rounded-[7px] bg-[var(--field)] border border-[var(--fieldline)] ${
                  masterDisabled || !settings.quietHoursEnabled ? 'opacity-50' : ''
                }`}
              >
                <Clock className="w-[12px] h-[12px] text-[var(--faint)] shrink-0" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  aria-label="Fim do horário silencioso"
                  value={quietEndDraft}
                  disabled={masterDisabled || !settings.quietHoursEnabled}
                  onChange={(e) => setQuietEndDraft(e.target.value)}
                  onBlur={() => commitQuietTime('quietHoursEnd', quietEndDraft)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitQuietTime('quietHoursEnd', quietEndDraft)
                      e.currentTarget.blur()
                    }
                  }}
                  className="w-[42px] bg-transparent font-mono text-[12px] text-[var(--text)] focus:outline-none disabled:cursor-not-allowed"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Grupo 4 — Conteúdo e privacidade */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Conteúdo e privacidade</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <SettingRow
            title="Mostrar prévia da mensagem"
            description='Desligado, mostra só "Agente X terminou"'
            disabled={masterDisabled}
          >
            <Toggle
              checked={settings.showPreview}
              disabled={masterDisabled}
              ariaLabel="Mostrar prévia da mensagem"
              onChange={(showPreview) => {
                void onUpdate({ showPreview })
              }}
            />
          </SettingRow>

          <SettingRow title="Clicar abre o chat ou agente" disabled={masterDisabled}>
            <Toggle
              checked={settings.clickOpensTarget}
              disabled={masterDisabled}
              ariaLabel="Clicar abre o chat ou agente"
              onChange={(clickOpensTarget) => {
                void onUpdate({ clickOpensTarget })
              }}
            />
          </SettingRow>
        </div>
      </section>

      {/* Grupo 5 — Avisos no app */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Avisos no app</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <SettingRow title="Contador de não lidos na bandeja e no ícone">
            <Toggle
              checked={settings.unreadBadge}
              ariaLabel="Contador de não lidos na bandeja e no ícone"
              onChange={(unreadBadge) => {
                void onUpdate({ unreadBadge })
              }}
            />
          </SettingRow>

          <SettingRow title="Duração dos avisos internos">
            <Segmented
              value={settings.toastDuration}
              options={TOAST_DURATION_OPTIONS}
              ariaLabel="Duração dos avisos internos"
              onChange={(toastDuration) => {
                void onUpdate({ toastDuration })
              }}
            />
          </SettingRow>
        </div>
      </section>
    </>
  )
}
