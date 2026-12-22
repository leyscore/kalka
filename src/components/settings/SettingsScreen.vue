<script setup lang="ts">
import { tryOnScopeDispose } from '@vueuse/core'
import { AlertDialogCancel, DialogDescription, DialogTitle } from 'reka-ui'
import { computed, useTemplateRef, type Component } from 'vue'

import { useI18n } from '@kalka/vue'

import { useAvatar } from '@/app/collab/avatar'
import { useCollabIdentity } from '@/app/collab/identity'
import { serverAccount } from '@/app/collab/server/account'
import { provideSettingsNavigation } from '@/app/settings/navigation/use'
import {
  registerSettingsNavigation,
  settingsOpen,
  settingsSection,
  type SettingsSection
} from '@/app/settings/open'
import { useSettingsTrail } from '@/app/settings/trail'
import { homeSidebarCollapsed, toggleHomeSidebar } from '@/app/shell/sidebar/collapsed'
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
import { settingsShell } from '@/theme/settings/shell'

import AccountSettingsPage from './account/AccountSettingsPage.vue'
import AgentSettingsPage from './agent/AgentSettingsPage.vue'
import DiagnosticsSettingsPage from './diagnostics/DiagnosticsSettingsPage.vue'
import DictationSettingsPage from './dictation/DictationSettingsPage.vue'
import AppearancePage from './general/AppearancePage.vue'
import EditingPage from './general/EditingPage.vue'
import { useSettingsSections } from './layout/sections'
import SettingsBar from './layout/SettingsBar.vue'
import SettingsSidebar from './layout/SettingsSidebar.vue'
import MCPWorkspacePanel from './mcp/MCPWorkspacePanel.vue'
import MediaSettingsPanel from './media/MediaSettingsPanel.vue'
import AISettingsPage from './models/AISettingsPage.vue'
import ShortcutsPage from './shortcuts/ShortcutsPage.vue'
import SkillsPage from './skills/SkillsPage.vue'
import StorageSettingsPanel from './storage/StorageSettingsPanel.vue'
import ToolAccessSettingsPanel from './tool-access/ToolAccessSettingsPanel.vue'
import UpdatesPage from './updates/UpdatesPage.vue'
import UsageSettingsPage from './usage/UsageSettingsPage.vue'

/**
 * Settings, a page at `/settings/<section>` in the app's shell: a bar says where one is, the
 * sidebar holds the way back, the person and the sections, and the page stands beside it.
 */
const { settings, common, files } = useI18n()
const { groups, parent, title, isListed } = useSettingsSections()
const ui = settingsShell()

const PAGES: Record<SettingsSection, Component> = {
  server: AccountSettingsPage,
  appearance: AppearancePage,
  editing: EditingPage,
  shortcuts: ShortcutsPage,
  ai: AISettingsPage,
  agent: AgentSettingsPage,
  mcp: MCPWorkspacePanel,
  tools: ToolAccessSettingsPanel,
  skills: SkillsPage,
  dictation: DictationSettingsPage,
  usage: UsageSettingsPage,
  storage: StorageSettingsPanel,
  media: MediaSettingsPanel,
  updates: UpdatesPage,
  diagnostics: DiagnosticsSettingsPage
}

// An editor with unsaved changes gets a say before anything takes its place.
const navigation = provideSettingsNavigation()
tryOnScopeDispose(registerSettingsNavigation(navigation.request))
const { editing, confirming } = navigation

function show(section: string): void {
  if (isListed(section)) open(section)
}
function open(section: SettingsSection): void {
  if (section === settingsSection.value) return
  navigation.request(() => {
    settingsSection.value = section
  })
}
const trail = useSettingsTrail(settingsSection, open)
function leave(): void {
  navigation.request(() => {
    settingsOpen.value = false
  })
}

/** The keyboard starts on the open section; on a phone the sections wait in the drawer. */
const sidebar = useTemplateRef('sidebar')
function focusSection(event: Event): void {
  if (sidebar.value?.focusActive()) event.preventDefault()
}

const identity = useCollabIdentity()
const avatar = useAvatar()
const person = computed(() => {
  const user = serverAccount.value?.user
  const chosen = identity.hasChosenName.value ? identity.name.value : undefined
  const name = chosen ?? user?.name ?? identity.guestName
  return {
    name,
    initials: initialsOf(name),
    detail: user?.email ?? files.value.thisComputer,
    image: avatar.url.value
  }
})
</script>

<template>
  <AppDialogRoot
    :open="settingsOpen"
    size="shell"
    data-test-id="app-settings"
    @open-auto-focus="focusSection"
    @update:open="$event ? (settingsOpen = true) : leave()"
  >
    <DialogTitle class="sr-only">{{ settings.title }}</DialogTitle>
    <DialogDescription class="sr-only">{{ settings.description }}</DialogDescription>
    <AppTabsRoot
      :model-value="settingsSection"
      orientation="vertical"
      :ui="{ root: 'flex-col' }"
      @update:model-value="show"
    >
      <ShellFrame
        :label="settings.title"
        :menu-label="files.openMenu"
        joined
        :collapsed="homeSidebarCollapsed"
        :title-bar="IS_TAURI"
      >
        <template #bar>
          <SettingsBar
            :heading="title"
            :parent="parent"
            :collapsed="homeSidebarCollapsed"
            :can-go-back="trail.canGoBack.value"
            :can-go-forward="trail.canGoForward.value"
            @fold="toggleHomeSidebar"
            @back="trail.goBack"
            @forward="trail.goForward"
            @open="show"
          />
        </template>
        <template #sidebar>
          <SettingsSidebar
            ref="sidebar"
            :groups="groups"
            :profile="person"
            :label="settings.title"
            :back-label="common.back"
            :can-leave="!editing"
            :parent="parent?.value"
            :collapsed="homeSidebarCollapsed"
            @back="leave"
          />
        </template>
        <template #phoneTitle>
          <span :class="ui.phoneTitle()">{{ title }}</span>
          <button
            v-if="!editing"
            type="button"
            :class="ui.phoneClose()"
            :aria-label="common.close"
            data-test-id="app-settings-close"
            @click="leave"
          >
            <icon-hugeicons-cancel-01 class="size-5" aria-hidden="true" />
          </button>
        </template>

        <div v-if="parent" :class="ui.phoneParent()">
          <button type="button" :class="ui.pathLink()" @click="show(parent.value)">
            {{ parent.label }}
          </button>
        </div>
        <AppTabsContent v-for="(page, section) in PAGES" :key="section" :value="section" as-child>
          <component :is="page" />
        </AppTabsContent>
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
      <AlertDialogCancel as-child>
        <AppButton>{{ settings.keepEditing }}</AppButton>
      </AlertDialogCancel>
      <AppButton color="error" variant="solid" @click="navigation.discard">
        {{ settings.discard }}
      </AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
