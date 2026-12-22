<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

import type { DictationProblem } from './useDictationField'

/** Why dictation stopped and what to do about it, in the field where the words were expected. */
const { problem } = defineProps<{ problem: DictationProblem }>()
const emit = defineEmits<{ retry: []; settings: []; dismiss: [] }>()

const t = useAIMessages()
const classes = slotClasses(chatComposerTheme())
const reason = computed(() => {
  const reasons: Record<DictationProblem, string> = {
    denied: t.value.dictationDenied,
    key: t.value.dictationKeyRefused,
    failed: t.value.dictationFailed,
    model: t.value.dictationModelFailed,
    'no-speech': t.value.dictationNoSpeech,
    unavailable: t.value.dictationUnavailable
  }
  return reasons[problem]
})
</script>

<template>
  <div data-test-id="chat-dictation-problem" role="alert" :class="classes.dictateProblem">
    <icon-hugeicons-mic-off-01 aria-hidden="true" :class="classes.dictateProblemIcon" />
    <span :class="classes.dictateProblemText">{{ reason }}</span>
    <AppButton
      v-if="problem === 'unavailable' || problem === 'key'"
      data-test-id="chat-dictation-settings"
      variant="soft"
      size="xs"
      :class="classes.dictateProblemAction"
      @click="emit('settings')"
    >
      {{ t.dictationOpenSettings }}
    </AppButton>
    <AppButton
      v-else
      data-test-id="chat-dictation-retry"
      variant="soft"
      size="xs"
      :class="classes.dictateProblemAction"
      @click="emit('retry')"
    >
      {{ t.dictationRetry }}
    </AppButton>
    <IconButton
      data-test-id="chat-dictation-dismiss"
      :class="classes.dictateProblemClose"
      :label="t.dictationDismiss"
      @click="emit('dismiss')"
    >
      <icon-hugeicons-cancel-01 aria-hidden="true" />
    </IconButton>
  </div>
</template>
