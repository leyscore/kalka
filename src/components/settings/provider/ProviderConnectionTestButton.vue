<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { ProviderConnectionTestFailureReason } from '@/app/ai/chat/connection-test'
import TestConnectionButton from '@/components/settings/form/TestConnectionButton.vue'
import statusTheme from '@/theme/feedback/status'

/** Asks the model for a word, and says under the button whether it answered or why not. */
const {
  status,
  reason,
  disabled = false
} = defineProps<{
  status: 'idle' | 'testing' | 'success' | 'error'
  reason?: ProviderConnectionTestFailureReason | null
  disabled?: boolean
}>()
const emit = defineEmits<{ test: [] }>()
const ai = useAIMessages()

const failures = computed((): Record<ProviderConnectionTestFailureReason, string> => {
  const say = ai.value
  return {
    'missing-api-key': say.connectionTestMissingAPIKey,
    'missing-base-url': say.connectionTestMissingBaseURL,
    'missing-model': say.connectionTestMissingModel,
    'invalid-base-url': say.connectionTestInvalidBaseURL,
    'model-not-found': say.connectionTestModelNotFound,
    'api-type': say.connectionTestAPITypeMismatch,
    'insufficient-credit': say.connectionTestInsufficientCredit,
    'browser-network': say.connectionTestBrowserNetworkFailed,
    auth: say.connectionTestAuthFailed,
    network: say.connectionTestNetworkFailed,
    unknown: say.connectionTestUnknownFailed
  }
})
const outcome = computed(() => {
  if (status === 'success') return { tone: status, text: ai.value.connectionTestSuccess }
  if (status === 'error') return { tone: status, text: failures.value[reason ?? 'unknown'] }
  return null
})
const text = tv(statusTheme)
</script>

<template>
  <div class="flex flex-col gap-1">
    <TestConnectionButton
      data-test-id="provider-test-connection"
      :testing="status === 'testing'"
      :disabled="disabled"
      @click="emit('test')"
    >
      <template #icon><icon-hugeicons-plug-zap class="size-3" /></template>
    </TestConnectionButton>
    <p
      v-if="outcome"
      :class="text({ tone: outcome.tone }).text()"
      :data-tone="outcome.tone"
      data-test-id="provider-test-connection-result"
    >
      {{ outcome.text }}
    </p>
  </div>
</template>
