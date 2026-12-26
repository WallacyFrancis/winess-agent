import React, { useMemo } from 'react'
import { DEFAULT_CHAT_SETTINGS } from '../../../../shared/settings'
import type {
  AgentId,
  AgentInfo,
  ChatContextMessagesCount,
  ChatSendKey,
  ChatSettings as ChatSettingsType,
  ChatSettingsUpdatePatch,
  CliModelsCacheMap,
  ModelsSettings,
  RoutingMode
} from '../../types'
import { InlineSelect } from '../shared/InlineSelect'
import { ChatPreview } from './ChatPreview'
import { Kbd } from './Kbd'
import { Segmented, SegmentedOption } from './Segmented'
import { SettingRow } from './SettingRow'
import { SettingsHeader, SettingsSaveState } from './SettingsHeader'
import { Toggle } from './Toggle'
import {
  formatChatContextSummary,
  getManualModelOptions,
  getManualProviderOptions,
  isChatSettingsAtDefault
} from './chatSettingsUtils'

interface ChatSettingsProps {
  settings: ChatSettingsType
  agents: AgentInfo[]
  modelsSettings: ModelsSettings
  modelsCache: CliModelsCacheMap
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdate: (patch: ChatSettingsUpdatePatch) => void | Promise<void>
}

const SEND_KEY_OPTIONS: readonly SegmentedOption<ChatSendKey>[] = [
  { value: 'enter', label: 'Enter' },
  { value: 'ctrl-enter', label: 'Ctrl+Enter' }
]

const DEFAULT_MODE_OPTIONS: readonly SegmentedOption<RoutingMode>[] = [
  { value: 'AUTO', label: 'Auto' },
  { value: 'MANUAL', label: 'Manual' }
]

const CONTEXT_COUNT_OPTIONS: readonly SegmentedOption<string>[] = [
  { value: '5', label: '5' },
  { value: '10', label: '10', tag: 'padrão' },
  { value: '20', label: '20' },
  { value: '50', label: '50' }
]

export const ChatSettings: React.FC<ChatSettingsProps> = ({
  settings,
  agents,
  modelsSettings,
  modelsCache,
  saveState,
  lastSavedAt,
  onUpdate
}) => {
  const providerOptions = useMemo(
    () => getManualProviderOptions(agents, modelsSettings),
    [agents, modelsSettings]
  )

  const modelOptions = useMemo(
    () =>
      getManualModelOptions(
        settings.manualAgentId,
        modelsCache,
        modelsSettings.hiddenModels,
        settings.manualModelId
      ),
    [settings.manualAgentId, modelsCache, modelsSettings.hiddenModels, settings.manualModelId]
  )

  const previewProviderName = useMemo(() => {
    const matched = providerOptions.find((opt) => opt.value === settings.manualAgentId)
    return matched?.label || 'OpenAI Codex CLI'
  }, [providerOptions, settings.manualAgentId])

  const contextSummary = useMemo(() => formatChatContextSummary(settings), [settings])
  const isAtDefault = useMemo(() => isChatSettingsAtDefault(settings), [settings])
  const isManualMode = settings.defaultMode === 'MANUAL'

  const sendKeyDescription =
    settings.sendKey === 'enter' ? (
      <>
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Enter</Kbd> envia,{' '}
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Shift</Kbd>+
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Enter</Kbd> quebra
        linha
      </>
    ) : (
      <>
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Ctrl</Kbd>+
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Enter</Kbd> envia,{' '}
        <Kbd className="h-[17px] min-w-[17px] px-[5px] text-[10.5px] mx-[1px]">Enter</Kbd> quebra
        linha
      </>
    )

  const handleRestoreDefaults = (): void => {
    if (isAtDefault) return
    void onUpdate({ ...DEFAULT_CHAT_SETTINGS })
  }

  return (
    <>
      <SettingsHeader
        title="Chat"
        description="Preferências do compositor, histórico e exibição de respostas"
        saveState={saveState}
        lastSavedAt={lastSavedAt}
      />

      {/* Grupo 1 — Compositor */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Compositor</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <SettingRow title="Tecla de envio" description={sendKeyDescription}>
            <Segmented
              value={settings.sendKey}
              options={SEND_KEY_OPTIONS}
              ariaLabel="Tecla de envio"
              onChange={(sendKey) => {
                void onUpdate({ sendKey })
              }}
            />
          </SettingRow>

          <SettingRow
            title="Modo padrão em novos chats"
            description="Auto escolhe o CLI pela fila AUTO"
          >
            <Segmented
              value={settings.defaultMode}
              options={DEFAULT_MODE_OPTIONS}
              ariaLabel="Modo padrão em novos chats"
              onChange={(defaultMode) => {
                void onUpdate({ defaultMode })
              }}
            />
          </SettingRow>

          <SettingRow
            title="Provider e modelo no modo Manual"
            description="Usado quando o modo for Manual"
            disabled={!isManualMode}
          >
            <InlineSelect
              value={settings.manualAgentId}
              options={providerOptions}
              ariaLabel="Provider padrão no modo Manual"
              variant="field"
              align="right"
              disabled={!isManualMode}
              onChange={(value) => {
                const nextAgentId = value as AgentId
                if (nextAgentId === settings.manualAgentId) return
                void onUpdate({
                  manualAgentId: nextAgentId,
                  manualModelId: ''
                })
              }}
            />
            <InlineSelect
              value={settings.manualModelId}
              options={modelOptions}
              ariaLabel="Modelo padrão no modo Manual"
              variant="field"
              align="right"
              disabled={!isManualMode}
              className="font-mono"
              onChange={(manualModelId) => {
                if (manualModelId === settings.manualModelId) return
                void onUpdate({ manualModelId })
              }}
            />
          </SettingRow>
        </div>
      </section>

      {/* Grupo 2 — Contexto e histórico */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Contexto e histórico</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <SettingRow
            title="Mensagens enviadas como contexto"
            description="Quantas mensagens anteriores vão pro CLI a cada envio"
          >
            <Segmented
              value={String(settings.contextMessages)}
              options={CONTEXT_COUNT_OPTIONS}
              ariaLabel="Mensagens enviadas como contexto"
              onChange={(val) => {
                const parsed = Number(val) as ChatContextMessagesCount
                void onUpdate({ contextMessages: parsed })
              }}
            />
          </SettingRow>

          <SettingRow
            title="Incluir MEMORY.md"
            description="Memória do projeto anexada ao contexto"
          >
            <Toggle
              checked={settings.includeMemory}
              ariaLabel="Incluir MEMORY.md"
              onChange={(includeMemory) => {
                void onUpdate({ includeMemory })
              }}
            />
          </SettingRow>

          <SettingRow
            title="Incluir skills do projeto"
            description="Skills da pasta do projeto entram no contexto"
          >
            <Toggle
              checked={settings.includeProjectSkills}
              ariaLabel="Incluir skills do projeto"
              onChange={(includeProjectSkills) => {
                void onUpdate({ includeProjectSkills })
              }}
            />
          </SettingRow>
        </div>

        <div className="px-[14px] pt-[7px] pb-[9px] border-t border-[var(--line)] text-[11.5px] text-[var(--faint)]">
          {contextSummary}
        </div>
      </section>

      {/* Grupo 3 — Exibição */}
      <section className="bg-[var(--raise)] border border-[var(--line)] rounded-[10px] overflow-hidden">
        <div className="px-[14px] py-[10px] border-b border-[var(--line)]">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Exibição</h2>
        </div>

        <div className="divide-y divide-[var(--line)]">
          <ChatPreview
            providerName={previewProviderName}
            showMessageTimestamps={settings.showMessageTimestamps}
            wrapCodeBlocks={settings.wrapCodeBlocks}
            showProviderInResponses={settings.showProviderInResponses}
          />

          <SettingRow title="Mostrar horário nas mensagens">
            <Toggle
              checked={settings.showMessageTimestamps}
              ariaLabel="Mostrar horário nas mensagens"
              onChange={(showMessageTimestamps) => {
                void onUpdate({ showMessageTimestamps })
              }}
            />
          </SettingRow>

          <SettingRow title="Quebrar linhas longas em blocos de código">
            <Toggle
              checked={settings.wrapCodeBlocks}
              ariaLabel="Quebrar linhas longas em blocos de código"
              onChange={(wrapCodeBlocks) => {
                void onUpdate({ wrapCodeBlocks })
              }}
            />
          </SettingRow>

          <SettingRow title="Mostrar o provider em cada resposta">
            <Toggle
              checked={settings.showProviderInResponses}
              ariaLabel="Mostrar o provider em cada resposta"
              onChange={(showProviderInResponses) => {
                void onUpdate({ showProviderInResponses })
              }}
            />
          </SettingRow>
        </div>
      </section>

      <div className="flex justify-end px-[2px]">
        <button
          type="button"
          disabled={isAtDefault}
          onClick={handleRestoreDefaults}
          className={`text-[12px] font-medium transition-colors rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
            isAtDefault
              ? 'text-[var(--faint)] opacity-60 cursor-default'
              : 'text-[var(--faint)] hover:text-[var(--text)] cursor-pointer'
          }`}
        >
          Restaurar padrões
        </button>
      </div>
    </>
  )
}
