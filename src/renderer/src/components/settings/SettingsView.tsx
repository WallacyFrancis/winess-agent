import React from 'react'
import {
  AgentId,
  AgentInfo,
  AppearanceSettings as AppearanceSettingsType,
  AppearanceSettingsUpdatePatch,
  ChatSettings as ChatSettingsType,
  ChatSettingsUpdatePatch,
  CliModelsCacheMap,
  GeneralSettings as GeneralSettingsType,
  GeneralSettingsUpdatePatch,
  ModelsSettings as ModelsSettingsType,
  ModelsSettingsUpdatePatch,
  NotificationsSettings as NotificationsSettingsType,
  NotificationsSettingsUpdatePatch,
  PermissionsSettings as PermissionsSettingsType,
  PermissionsSettingsUpdatePatch,
  SettingsSectionId,
  ShortcutsSettings as ShortcutsSettingsType,
  ShortcutsSettingsUpdatePatch
} from '../../types'
import { AppearanceSettings } from './AppearanceSettings'
import { AboutSettings } from './AboutSettings'
import { ChatSettings } from './ChatSettings'
import { GeneralSettings } from './GeneralSettings'
import { ModelsSettings } from './ModelsSettings'
import { NotificationsSettings } from './NotificationsSettings'
import { PermissionsSettings } from './PermissionsSettings'
import { PrivacySettings } from './PrivacySettings'
import type { PrivacyCategoryId } from '../../../../shared/privacy'
import { SettingsSaveState } from './SettingsHeader'
import { ShortcutsSettings } from './ShortcutsSettings'
import { VaultSettings } from './VaultSettings'
import { SettingsNav } from './SettingsNav'
import type { PendingUpdate } from '../updates/updateNoticeUtils'

interface SettingsViewProps {
  activeSection: SettingsSectionId
  onSelectSection: (section: SettingsSectionId) => void
  generalSettings: GeneralSettingsType
  appearanceSettings: AppearanceSettingsType
  modelsSettings: ModelsSettingsType
  permissionsSettings: PermissionsSettingsType
  chatSettings: ChatSettingsType
  notificationsSettings: NotificationsSettingsType
  shortcutsSettings: ShortcutsSettingsType
  agents: AgentInfo[]
  modelsCache: CliModelsCacheMap
  prefersDark: boolean
  homeDir: string
  appVersion: string
  pendingUpdate: PendingUpdate | null
  saveState: SettingsSaveState
  lastSavedAt: string | null
  onUpdateGeneralSettings: (patch: GeneralSettingsUpdatePatch) => void | Promise<void>
  onUpdateAppearanceSettings: (patch: AppearanceSettingsUpdatePatch) => void | Promise<void>
  onUpdateModelsSettings: (patch: ModelsSettingsUpdatePatch) => void | Promise<void>
  onUpdatePermissionsSettings: (patch: PermissionsSettingsUpdatePatch) => void | Promise<void>
  onUpdateChatSettings: (patch: ChatSettingsUpdatePatch) => void | Promise<void>
  onUpdateNotificationsSettings: (
    patch: NotificationsSettingsUpdatePatch
  ) => void | Promise<void>
  onUpdateShortcutsSettings: (patch: ShortcutsSettingsUpdatePatch) => void | Promise<void>
  onShortcutsRecordingChange?: (recording: boolean) => void
  onTestNotification: () => void | Promise<void>
  onRescanAgents: () => Promise<void>
  onRefreshModels: (agentId?: AgentId) => Promise<void> | void
  onPickProjectsDir: () => void | Promise<void>
  onReconfigureClis: () => void
  onPrivacyDataCleared: (categories: PrivacyCategoryId[]) => void | Promise<void>
}

const SECTION_DESCRIPTIONS: Record<Exclude<SettingsSectionId, 'general'>, string> = {
  appearance: 'Tema, cores e tamanho do texto',
  models: 'Quais CLIs os agentes usam, em que ordem e com qual modelo',
  permissions: 'O que os agentes podem fazer sozinhos ou com sua confirmação',
  vault: 'Gerenciamento seguro de credenciais e segredos locais',
  chat: 'Preferências do compositor, histórico e exibição de respostas',
  notifications: 'Avisos do sistema, eventos e horários de silêncio',
  shortcuts: 'Teclas do app e o atalho global do sistema',
  privacy: 'Armazenamento local, histórico e controles de privacidade',
  about: 'Versão do aplicativo, diagnósticos e informações do ambiente'
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  activeSection,
  onSelectSection,
  generalSettings,
  appearanceSettings,
  modelsSettings,
  permissionsSettings,
  chatSettings,
  notificationsSettings,
  shortcutsSettings,
  agents,
  modelsCache,
  prefersDark,
  homeDir,
  appVersion,
  pendingUpdate,
  saveState,
  lastSavedAt,
  onUpdateGeneralSettings,
  onUpdateAppearanceSettings,
  onUpdateModelsSettings,
  onUpdatePermissionsSettings,
  onUpdateChatSettings,
  onUpdateNotificationsSettings,
  onUpdateShortcutsSettings,
  onShortcutsRecordingChange,
  onTestNotification,
  onRescanAgents,
  onRefreshModels,
  onPickProjectsDir,
  onReconfigureClis,
  onPrivacyDataCleared
}) => {
  return (
    <div className="flex-1 flex min-h-0 min-w-0 bg-[var(--bg)] overflow-hidden">
      <SettingsNav
        activeSection={activeSection}
        onSelectSection={onSelectSection}
        appVersion={appVersion}
        pendingUpdate={pendingUpdate}
      />

      <main className="flex-1 overflow-y-auto min-w-0 min-h-0">
        <div className="pt-[22px] px-[36px] pb-[28px]">
          <div className="max-w-[720px] w-full flex flex-col gap-[14px]">
            {activeSection === 'general' ? (
              <GeneralSettings
                settings={generalSettings}
                homeDir={homeDir}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateGeneralSettings}
                onPickProjectsDir={onPickProjectsDir}
              />
            ) : activeSection === 'appearance' ? (
              <AppearanceSettings
                settings={appearanceSettings}
                prefersDark={prefersDark}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateAppearanceSettings}
              />
            ) : activeSection === 'models' ? (
              <ModelsSettings
                agents={agents}
                settings={modelsSettings}
                modelsCache={modelsCache}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateModelsSettings}
                onRescanAgents={onRescanAgents}
                onRefreshModels={onRefreshModels}
                onReconfigureClis={onReconfigureClis}
              />
            ) : activeSection === 'permissions' ? (
              <PermissionsSettings
                settings={permissionsSettings}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdatePermissionsSettings}
              />
            ) : activeSection === 'vault' ? (
              <VaultSettings saveState={saveState} lastSavedAt={lastSavedAt} />
            ) : activeSection === 'chat' ? (
              <ChatSettings
                settings={chatSettings}
                agents={agents}
                modelsSettings={modelsSettings}
                modelsCache={modelsCache}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateChatSettings}
              />
            ) : activeSection === 'notifications' ? (
              <NotificationsSettings
                settings={notificationsSettings}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateNotificationsSettings}
                onTestNotification={onTestNotification}
              />
            ) : activeSection === 'privacy' ? (
              <PrivacySettings
                description={SECTION_DESCRIPTIONS.privacy}
                homeDir={homeDir}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onDataCleared={onPrivacyDataCleared}
              />
            ) : activeSection === 'shortcuts' ? (
              <ShortcutsSettings
                settings={shortcutsSettings}
                generalSettings={generalSettings}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onUpdate={onUpdateShortcutsSettings}
                onUpdateGeneral={onUpdateGeneralSettings}
                onSelectSection={onSelectSection}
                onRecordingChange={onShortcutsRecordingChange}
              />
            ) : (
              <AboutSettings
                description={SECTION_DESCRIPTIONS.about}
                agents={agents}
                homeDir={homeDir}
                appVersion={appVersion}
                saveState={saveState}
                lastSavedAt={lastSavedAt}
                onRescanAgents={onRescanAgents}
                onSelectSection={onSelectSection}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
