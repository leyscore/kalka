<script setup lang="ts">
import { tryOnScopeDispose } from '@vueuse/core'
import { AlertDialogCancel, DialogDescription, DialogTitle } from 'reka-ui'
import { computed, type Component } from 'vue'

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

import AccountSettingsPage from './account/AccountSettingsPage.vue'
import DiagnosticsSettingsPage from './diagnostics/DiagnosticsSettingsPage.vue'
import GeneralSettingsPanel from './general/GeneralSettingsPanel.vue'
import { useSettingsSections } from './layout/sections'
import SettingsSidebar from './layout/SettingsSidebar.vue'
import MCPWorkspacePanel from './mcp/MCPWorkspacePanel.vue'
import MediaSettingsPanel from './media/MediaSettingsPanel.vue'
import AISettingsPage from './models/AISettingsPage.vue'
import StorageSettingsPanel from './storage/StorageSettingsPanel.vue'
import ToolAccessSettingsPanel from './tool-access/ToolAccessSettingsPanel.vue'

/**
 * Settings, a page at `/settings/<section>` in the app's shell: the sidebar holds the way back,
 * the person and the sections; the section itself sits on a frosted panel beside it.
 */
const { settings, common, files } = useI18n()
const { groups, parent, title, purpose, isListed } = useSettingsSections()
const ui = settingsShell()

/** The page of every section; usage has none of its own, it ends the AI one. */
const PAGES: Record<Exclude<SettingsSection, 'usage'>, Component> = {
  general: GeneralSettingsPanel,
  ai: AISettingsPage,
  diagnostics: DiagnosticsSettingsPage,
  mcp: MCPWorkspacePanel,
  tools: ToolAccessSettingsPanel,
  media: MediaSettingsPanel,
  storage: StorageSettingsPanel,
  server: AccountSettingsPage
}

// An editor with unsaved changes gets a say before anything takes its place.
const navigation = provideSettingsNavigation()
tryOnScopeDispose(registerSettingsNavigation(navigation.request))
const { editing, confirming } = navigation

function show(section: string): void {
  if (!isListed(section) || section === settingsSection.value) return
  navigation.request(() => {
    settingsSection.value = section
  })
}
function leave(): void {
  navigation.request(() => {
    settingsOpen.value = false
  })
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
      <ShellFrame :label="settings.title" :menu-label="files.openMenu" :title-bar="IS_TAURI">
        <template #sidebar>
          <SettingsSidebar
            :groups="groups"
            :profile="person"
            :label="settings.title"
            :back-label="common.back"
            :can-leave="!editing"
            :parent="parent"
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

        <div :class="ui.panel()" data-test-id="settings-panel">
          <header :class="ui.header()">
            <div :class="settingsColumn">
              <button
                v-if="parent"
                type="button"
                :class="ui.parent()"
                data-test-id="settings-parent"
                @click="show(parent)"
              >
                <icon-hugeicons-arrow-left-01 class="size-3.5" aria-hidden="true" />
                {{ settings.navAgents }}
              </button>
              <h1 :class="ui.heading()">{{ title }}</h1>
              <p :class="ui.description()">{{ purpose }}</p>
            </div>
          </header>
          <AppTabsContent v-for="(page, section) in PAGES" :key="section" :value="section" as-child>
            <component :is="page" />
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
      <AlertDialogCancel as-child>
        <AppButton>{{ settings.keepEditing }}</AppButton>
      </AlertDialogCancel>
      <AppButton color="error" variant="solid" @click="navigation.discard">
        {{ settings.discard }}
      </AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
