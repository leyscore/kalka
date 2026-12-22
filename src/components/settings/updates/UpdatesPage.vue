<script setup lang="ts">
import { ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { APP_VERSION } from '@/app/runtime/version'
import { openExternalLink } from '@/app/shell/ui'
import { checkForAppUpdate } from '@/app/shell/updater/check'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { IS_TAURI, releaseNotesURL } from '@/constants'

/** Settings › Updates: the version running, what changed in it, and whether another is out. */
const { settings, updates } = useI18n()
const checking = ref(false)

async function check(): Promise<void> {
  checking.value = true
  await checkForAppUpdate({ messages: updates })
  checking.value = false
}
</script>

<template>
  <SettingsPage data-test-id="settings-updates-panel">
    <SettingsSection>
      <template #title>{{ settings.thisVersion }}</template>
      <template #description>
        {{ IS_TAURI ? settings.thisVersionDesktop : settings.thisVersionWeb }}
      </template>
      <SettingsGroup>
        <SettingsRow :label="`Kalka ${APP_VERSION}`">
          <AppButton v-if="IS_TAURI" variant="outline" :loading="checking" @click="check">
            {{ settings.checkUpdates }}
          </AppButton>
        </SettingsRow>
        <SettingsRow :label="updates.whatsNew">
          <AppButton variant="outline" @click="openExternalLink(releaseNotesURL(APP_VERSION))">
            {{ updates.fullReleaseNotes }}
          </AppButton>
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>
  </SettingsPage>
</template>
