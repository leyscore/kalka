<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { onMounted } from 'vue'

import { useI18n } from '@kalka/vue'

import { useSubscriptions } from '@/app/runtime/listen'
import { APP_VERSION } from '@/app/runtime/version'
import { animationsEnabled } from '@/app/shell/motion'
import { useAppTheme } from '@/app/shell/theme'
import { createTauriUpdaterBackend, createUpdaterSession } from '@/app/shell/updater/session'
import UpdatePrompt from '@/components/updater/UpdatePrompt.vue'

const { updates, locale } = useI18n()

useHead({
  title: () => updates.value.windowTitle,
  htmlAttrs: {
    lang: locale,
    'data-motion': () => (animationsEnabled.value ? 'full' : 'off')
  }
})
useAppTheme()

const backend = createTauriUpdaterBackend()
const { state, check, install, cancel, restart, retry, dismiss } = createUpdaterSession(backend)

onMounted(check)
// Closing mid-install would leave the app half replaced.
const keep = useSubscriptions()
void keep(async () => {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow().onCloseRequested((event) => {
    if (state.value.status === 'installing') event.preventDefault()
  })
})
</script>

<template>
  <UpdatePrompt
    class="h-dvh"
    :current-version="APP_VERSION"
    :install-quits-app="backend.installQuitsApp"
    :state
    @install="install"
    @cancel="cancel"
    @restart="restart"
    @retry="retry"
    @dismiss="dismiss"
  />
</template>
