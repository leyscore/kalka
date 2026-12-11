<script setup lang="ts">
import { tryOnScopeDispose } from '@vueuse/core'
import { AlertDialogCancel, DialogDescription, DialogTitle } from 'reka-ui'
import { computed } from 'vue'
import IconActivity from '~icons/hugeicons/activity-01'
import IconCloud from '~icons/hugeicons/cloud'
import IconImage from '~icons/hugeicons/image-01'
import IconPlug from '~icons/hugeicons/plug'
import IconSettings from '~icons/hugeicons/settings-01'
import IconSparkles from '~icons/hugeicons/sparkles'
import IconUser from '~icons/hugeicons/user'

import { useI18n } from '@kalka/vue'

import { useAvatar } from '@/app/collab/avatar'
import { useCollabIdentity } from '@/app/collab/identity'
import { serverAccount } from '@/app/collab/server/account'
import { provideSettingsNavigation } from '@/app/settings/navigation/use'
import {
  settingsOpen,
  registerSettingsNavigation,
  settingsSection,
  type SettingsSection
} from '@/app/settings/open'
import AccountProfile from '@/components/settings/account/AccountProfile.vue'
import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
import DiagnosticsSettingsPanel from '@/components/settings/diagnostics/DiagnosticsSettingsPanel.vue'
import GeneralSettingsPanel from '@/components/settings/general/GeneralSettingsPanel.vue'
import RenderingSettingsSection from '@/components/settings/general/RenderingSettingsSection.vue'
import SettingsDisclosure from '@/components/settings/layout/SettingsDisclosure.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSectionBlock from '@/components/settings/layout/SettingsSection.vue'
import SettingsSidebar from '@/components/settings/layout/SettingsSidebar.vue'
import type { SettingsSidebarGroup } from '@/components/settings/layout/sidebar'
import MCPWorkspacePanel from '@/components/settings/mcp/MCPWorkspacePanel.vue'
import MediaSettingsPanel from '@/components/settings/media/MediaSettingsPanel.vue'
import ModelsPanel from '@/components/settings/models/ModelsPanel.vue'
import ServerSettingsPanel from '@/components/settings/server/ServerSettingsPanel.vue'
import StorageSettingsPanel from '@/components/settings/storage/StorageSettingsPanel.vue'
import ToolAccessSettingsPanel from '@/components/settings/tool-access/ToolAccessSettingsPanel.vue'
import UsageSettingsPanel from '@/components/settings/usage/UsageSettingsPanel.vue'
import ShellFrame from '@/components/shell/ShellFrame.vue'
import { initialsOf } from '@/components/shell/sidebar'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppAlertDialogRoot,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppTabsContent from '@/components/ui/tabs/AppTabsContent.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import { IS_TAURI } from '@/constants'
import { settingsColumn, settingsShell } from '@/theme/settings/shell'

/**
 * Settings, a page at `/settings/<section>` in the app's shell: the sidebar holds the way back,
 * the person and the sections; the section itself sits on a frosted panel beside it.
 */
const { settings, common, files, ai } = useI18n()
const identity = useCollabIdentity()
const avatar = useAvatar()
const navigation = provideSettingsNavigation()
tryOnScopeDispose(registerSettingsNavigation(navigation.request))
const { editing, confirming } = navigation
const ui = settingsShell()

const groups = computed<SettingsSidebarGroup[]>(() => [
  {
    id: 'account',
    label: settings.value.account,
    sections: [
      { value: 'server', label: settings.value.account, icon: IconUser },
      { value: 'general', label: settings.value.preferences, icon: IconSettings }
    ]
  },
  {
    id: 'workspace',
    label: settings.value.groupWorkspace,
    sections: [
      { value: 'storage', label: settings.value.navSharedStorage, icon: IconCloud },
      { value: 'media', label: settings.value.navImages, icon: IconImage }
    ]
  },
  {
    id: 'ai',
    label: settings.value.groupAI,
    sections: [
      { value: 'ai', label: settings.value.navKalkaAI, icon: IconSparkles },
      { value: 'mcp', label: settings.value.navAgents, icon: IconPlug }
    ]
  },
  {
    id: 'advanced',
    label: settings.value.groupAdvanced,
    sections: [{ value: 'diagnostics', label: settings.value.diagnostics, icon: IconActivity }]
  }
])
/** Tool access is a page inside Agents and MCP: reached from it, with a way back to it. */
const parentSection = computed<SettingsSection | undefined>(() =>
  settingsSection.value === 'tools' ? 'mcp' : undefined
)
/** A sentence under each section's name, saying what it is for. */
const descriptions = computed<Record<SettingsSection, string>>(() => ({
  server: settings.value.accountDescription,
  general: settings.value.preferencesDescription,
  storage: settings.value.storageDescription,
  media: settings.value.mediaDescription,
  ai: settings.value.aiDescription,
  mcp: settings.value.mcpDescription,
  tools: settings.value.chooseToolsDescription,
  usage: settings.value.usageDescription,
  diagnostics: settings.value.diagnosticsDescription
}))
const sections = computed(() => groups.value.flatMap((group) => group.sections))
const sectionLabel = computed(() =>
  settingsSection.value === 'tools'
    ? settings.value.chooseTools
    : (sections.value.find((section) => section.value === settingsSection.value)?.label ?? '')
)

const profile = computed(() => {
  const account = serverAccount.value
  const name = identity.hasChosenName.value
    ? identity.name.value
    : (account?.user.name ?? identity.guestName)
  const detail = account?.user.email ?? files.value.thisComputer
  return { name, detail, initials: initialsOf(name), image: avatar.url.value }
})

function isSection(value: string): value is SettingsSection {
  return sections.value.some((section) => section.value === value)
}
function onSectionChange(section: string): void {
  if (!isSection(section) || section === settingsSection.value) return
  navigation.request(() => {
    settingsSection.value = section
  })
}
function close(): void {
  navigation.request(() => {
    settingsOpen.value = false
  })
}
function onOpenChange(open: boolean): void {
  if (open) settingsOpen.value = true
  else close()
}
</script>

<template>
  <AppDialogRoot
    :open="settingsOpen"
    size="shell"
    data-test-id="app-settings"
    @update:open="onOpenChange"
  >
    <DialogTitle class="sr-only">{{ settings.title }}</DialogTitle>
    <DialogDescription class="sr-only">{{ settings.description }}</DialogDescription>
    <AppTabsRoot
      :model-value="settingsSection"
      orientation="vertical"
      :ui="{ root: 'flex-col' }"
      @update:model-value="onSectionChange"
    >
      <ShellFrame :label="settings.title" :menu-label="files.openMenu" :title-bar="IS_TAURI">
        <template #sidebar>
          <SettingsSidebar
            :groups="groups"
            :profile="profile"
            :label="settings.title"
            :back-label="common.back"
            :can-leave="!editing"
            :parent="parentSection"
            @back="close"
          />
        </template>
        <template #phoneTitle>
          <span :class="ui.phoneTitle()">{{ sectionLabel }}</span>
          <button
            v-if="!editing"
            type="button"
            :class="ui.phoneClose()"
            :aria-label="common.close"
            data-test-id="app-settings-close"
            @click="close"
          >
            <icon-hugeicons-cancel-01 class="size-5" aria-hidden="true" />
          </button>
        </template>

        <div :class="ui.panel()" data-test-id="settings-panel">
          <header :class="ui.header()">
            <div :class="settingsColumn">
              <button
                v-if="parentSection"
                type="button"
                :class="ui.parent()"
                data-test-id="settings-parent"
                @click="onSectionChange(parentSection)"
              >
                <icon-hugeicons-arrow-left-01 class="size-3.5" aria-hidden="true" />
                {{ settings.navAgents }}
              </button>
              <h1 :class="ui.heading()">{{ sectionLabel }}</h1>
              <p :class="ui.description()">{{ descriptions[settingsSection] }}</p>
            </div>
          </header>
          <AppTabsContent value="general" as-child>
            <SettingsPage><GeneralSettingsPanel /></SettingsPage>
          </AppTabsContent>
          <AppTabsContent value="ai" as-child>
            <section class="flex min-h-0 min-w-0 flex-1 flex-col" data-test-id="settings-ai-panel">
              <ModelsPanel>
                <SettingsDisclosure data-test-id="settings-chat-options">
                  <template #label>{{ ai.chatOptions }}</template>
                  <ChatSettingsSection untitled />
                </SettingsDisclosure>
                <!-- What the AI used lives with the models it used, not on a page of its own. -->
                <SettingsSectionBlock id="settings-usage">
                  <template #title>{{ settings.usage }}</template>
                  <template #description>{{ settings.usageDescription }}</template>
                  <UsageSettingsPanel />
                </SettingsSectionBlock>
              </ModelsPanel>
            </section>
          </AppTabsContent>
          <AppTabsContent value="diagnostics" as-child>
            <SettingsPage>
              <div class="flex flex-col gap-8">
                <DiagnosticsSettingsPanel />
                <RenderingSettingsSection />
              </div>
            </SettingsPage>
          </AppTabsContent>
          <AppTabsContent value="mcp" as-child>
            <MCPWorkspacePanel />
          </AppTabsContent>
          <AppTabsContent value="tools" as-child>
            <ToolAccessSettingsPanel />
          </AppTabsContent>
          <AppTabsContent value="media" as-child>
            <MediaSettingsPanel />
          </AppTabsContent>
          <AppTabsContent value="storage" as-child>
            <StorageSettingsPanel />
          </AppTabsContent>
          <AppTabsContent value="server" as-child>
            <SettingsPage>
              <div class="flex flex-col gap-6" data-test-id="settings-account-panel">
                <AccountProfile />
                <ServerSettingsPanel />
              </div>
            </SettingsPage>
          </AppTabsContent>
        </div>
      </ShellFrame>
    </AppTabsRoot>
  </AppDialogRoot>
  <AppAlertDialogRoot :open="confirming" @update:open="!$event && navigation.keepEditing()">
    <AppDialogHeader
      :heading="settings.discardChanges"
      :description="settings.discardChangesDescription"
      :show-close="false"
    />
    <AppDialogFooter>
      <AlertDialogCancel as-child
        ><AppButton>{{ settings.keepEditing }}</AppButton></AlertDialogCancel
      >
      <AppButton color="error" variant="solid" @click="navigation.discard">{{
        settings.discard
      }}</AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
