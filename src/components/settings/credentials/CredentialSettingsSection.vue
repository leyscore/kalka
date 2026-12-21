<script setup lang="ts">
import { computed } from 'vue'

import { IS_TAURI } from '@kalka/core/constants'
import { useCredentialMessages } from '@kalka/vue'

import { useCredentialSettings } from '@/app/settings/credentials/preferences/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

/**
 * Where saved keys live. A browser asks whether to keep them; the desktop app uses the system's
 * keychain, so there the section only shows up when Kalka cannot reach it.
 */
const messages = useCredentialMessages()
const { busy, paused, failed, checkFailed, remembered, retry, retryCheck } = useCredentialSettings()

/** The keychain either did not answer, or refused and waits for the person to allow it again. */
const obstacle = computed(() => {
  if (checkFailed.value) {
    return {
      heading: messages.value.checkFailed,
      action: messages.value.retryCheck,
      act: retryCheck
    }
  }
  if (!paused.value) return null
  return { heading: messages.value.accessPaused, action: messages.value.retryAccess, act: retry }
})
</script>

<template>
  <SettingsSection v-if="!IS_TAURI || obstacle || failed">
    <template #title>{{ messages.settingsTitle }}</template>
    <SettingsGroup v-if="!IS_TAURI">
      <SettingsSwitch
        v-model="remembered"
        :label="messages.rememberDevice"
        :description="remembered ? undefined : messages.sessionOnly"
      />
    </SettingsGroup>
    <AppAlert v-if="obstacle" tone="warning" :heading="obstacle.heading">
      <template #actions>
        <AppButton size="xs" variant="outline" :disabled="busy" @click="obstacle.act">
          {{ obstacle.action }}
        </AppButton>
      </template>
    </AppAlert>
    <AppAlert v-if="failed" tone="error" :heading="messages.retryFailed" />
  </SettingsSection>
</template>
