<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { localSpeech } from '@/app/ai/dictation/local/state'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

/** The first dictation fetches a speech model for this device: how far it got, and a way out. */
const { measured } = defineProps<{
  /** Whether the download reports its progress. */
  measured: boolean
}>()
const emit = defineEmits<{ cancel: [] }>()

const t = useAIMessages()
const classes = slotClasses(chatComposerTheme())
const percent = computed(() => Math.round(localSpeech.progress * 100))
const step = computed(() => {
  const { progress, status, totalMB: total } = localSpeech
  if (!measured) return t.value.dictationSystemModelDownloading
  if (status === 'loading') return t.value.dictationModelLoading
  if (total === 0) return t.value.dictationModelDownloadingStart
  return t.value.dictationModelDownloading({ done: Math.round(progress * total), total })
})
</script>

<template>
  <div data-test-id="chat-dictation-preparing" role="status" :class="classes.dictateProblem">
    <icon-hugeicons-download-04 aria-hidden="true" :class="classes.dictatePrepareIcon" />
    <span :class="classes.dictateProblemText">
      {{ step }}
      <span :class="classes.dictatePrepareHint">{{ t.dictationModelHint }}</span>
    </span>
    <span
      v-if="measured"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="percent"
      :class="classes.dictatePrepareBar"
    >
      <span :class="classes.dictatePrepareFill" :style="{ width: `${percent}%` }" />
    </span>
    <IconButton
      data-test-id="chat-dictation-cancel-download"
      :class="classes.dictateProblemClose"
      :label="t.dictationCancelDownload"
      @click="emit('cancel')"
    >
      <icon-hugeicons-cancel-01 aria-hidden="true" />
    </IconButton>
  </div>
</template>
