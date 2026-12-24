<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { updateFailureText } from '@/app/shell/updater/messages'
import type { UpdaterState } from '@/app/shell/updater/session'
import BrandMark from '@/components/brand/BrandMark.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { useSlotClasses } from '@/components/ui/styles'
import UpdateFooter from '@/components/updater/UpdateFooter.vue'
import UpdateNotes from '@/components/updater/UpdateNotes.vue'
import { motionStyles } from '@/theme/motion/styles'
import { updatePromptTheme, updateStatusUI } from '@/theme/updater'

/** The Software Update window: the release on offer, or how the check for one went. */
const {
  state,
  currentVersion,
  installQuitsApp = false,
  class: className
} = defineProps<{
  state: UpdaterState
  /** The version running now, which a check that found nothing does not report. */
  currentVersion: string
  /** Installing quits the app, as on Windows, so it restarts in the same step. */
  installQuitsApp?: boolean
  class?: string
}>()
const emit = defineEmits<{
  install: []
  cancel: []
  restart: []
  retry: []
  dismiss: []
}>()

const { updates: messages } = useI18n()
const classes = useSlotClasses(
  () => updatePromptTheme(),
  () => ({ spinner: motionStyles.spinner }),
  () => ({ slot: 'root', class: className })
)

const release = computed(() => ('release' in state ? state.release : undefined))
const failure = computed(() =>
  state.status === 'failed' ? updateFailureText(messages.value, state.step, state.error) : null
)

/** What the window says of the release: a title, and what to know before going on. */
const offer = computed(() => {
  if (!release.value) return null
  const { version, currentVersion: replaced, manual } = release.value
  const text = messages.value
  if (state.status === 'installed') {
    return { title: text.installed({ version }), details: [text.restartToFinish] }
  }
  const details = [text.currentVersion({ version: replaced })]
  if (manual === 'unsigned') details.push(text.manualInstall)
  if (manual === 'other-volume') details.push(text.manualInstallLocation)
  return { title: text.available({ version }), details }
})
</script>

<template>
  <div data-slot="update-prompt" :data-status="state.status" :class="classes.root">
    <div v-if="release && offer" :class="classes.main">
      <BrandMark variant="app-icon" decorative :class="classes.icon" />
      <div :class="classes.content">
        <AppAlert v-if="failure" tone="error" :heading="failure" :class="classes.alert" />
        <h1 :class="classes.title">{{ offer.title }}</h1>
        <p v-for="detail in offer.details" :key="detail" :class="classes.subtitle">{{ detail }}</p>
        <UpdateNotes :release />
      </div>
    </div>
    <AppPlaceholder
      v-else
      role="status"
      size="page"
      label-as="h1"
      :label="state.status === 'up-to-date' ? messages.upToDate : messages.windowTitle"
      :description="messages.currentVersion({ version: currentVersion })"
      :ui="updateStatusUI"
    >
      <template #icon><BrandMark variant="app-icon" decorative class="size-full" /></template>
      <AppAlert v-if="failure" tone="error" :heading="failure" class="w-full text-start" />
      <template v-else-if="state.status === 'checking'">
        <icon-hugeicons-loader-circle :class="classes.spinner" aria-hidden="true" />
        <p>{{ messages.checking }}</p>
      </template>
    </AppPlaceholder>

    <UpdateFooter
      :state
      :install-quits-app="installQuitsApp"
      @install="emit('install')"
      @cancel="emit('cancel')"
      @restart="emit('restart')"
      @retry="emit('retry')"
      @dismiss="emit('dismiss')"
    />
  </div>
</template>
