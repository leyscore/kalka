<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'

/** Asks the agent again, or reconnects first when its sign-in expired and asking cannot help. */
const {
  label,
  of,
  reconnect = false,
  reconnecting = false
} = defineProps<{
  label: string
  /** What is asked again: a request nothing answered, or a reply to write anew. */
  of: 'request' | 'reply'
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{ ask: []; reconnect: [] }>()
const t = useAIMessages()
</script>

<template>
  <AppButton
    v-if="reconnect"
    size="xs"
    variant="ghost"
    data-test-id="chat-reconnect"
    :loading="reconnecting"
    @click="emit('reconnect')"
  >
    <template #leading><icon-hugeicons-key-round aria-hidden="true" /></template>
    {{ reconnecting ? t.reconnecting : t.reconnect }}
  </AppButton>
  <AppButton
    v-else
    size="xs"
    variant="ghost"
    :data-test-id="of === 'request' ? 'chat-retry' : 'chat-regenerate'"
    @click="emit('ask')"
  >
    <template #leading><icon-hugeicons-refresh-cw aria-hidden="true" /></template>
    {{ label }}
  </AppButton>
</template>
