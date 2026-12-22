<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { openExternalLink } from '@/app/shell/ui'
import { downloadProgressLabel } from '@/app/shell/updater/progress'
import type { UpdaterState } from '@/app/shell/updater/session'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import { slotClasses } from '@/components/ui/styles'
import { DESKTOP_DOWNLOAD_URL } from '@/constants'
import { updatePromptTheme } from '@/theme/updater'

/** The step under way, or the next one to take beside a way out of it. */
const { state, installQuitsApp } = defineProps<{ state: UpdaterState; installQuitsApp: boolean }>()
const emit = defineEmits<{
  install: []
  cancel: []
  restart: []
  retry: []
  dismiss: []
}>()

const { updates: messages, common } = useI18n()
const classes = slotClasses(updatePromptTheme())

const work = computed(() => {
  if (state.status === 'installing') return { label: messages.value.installing, amount: {} }
  if (state.status !== 'downloading') return null
  const { progress } = state
  return {
    label: downloadProgressLabel(messages.value, progress),
    amount: { value: progress.downloaded, max: progress.total }
  }
})

/** The way out: an update under way is stopped, an offered one waits, anything else just closes. */
const leave = computed(() => {
  if (state.status === 'installing') return null
  if (state.status === 'downloading') {
    return { label: common.value.cancel, run: () => emit('cancel') }
  }
  const offered = 'release' in state && state.release !== undefined
  return {
    label: offered ? messages.value.later : common.value.close,
    run: () => emit('dismiss')
  }
})

const next = computed(() => {
  const text = messages.value
  if (state.status === 'failed') return { label: text.retry, run: () => emit('retry') }
  if (state.status === 'installed') return { label: text.restartNow, run: () => emit('restart') }
  if (state.status !== 'available') return null
  if (state.release.manual) {
    return { label: text.download, run: () => openExternalLink(DESKTOP_DOWNLOAD_URL) }
  }
  return {
    label: installQuitsApp ? text.installAndRestart : text.install,
    run: () => emit('install')
  }
})
</script>

<template>
  <footer :class="classes.footer">
    <AppProgress
      v-if="work"
      :amount="work.amount"
      :label="work.label"
      aria-live="polite"
      :class="classes.progress"
    />
    <div :class="classes.actions">
      <AppButton v-if="leave" @click="leave.run">{{ leave.label }}</AppButton>
      <AppButton v-if="next" color="primary" variant="solid" @click="next.run">
        {{ next.label }}
      </AppButton>
    </div>
  </footer>
</template>
