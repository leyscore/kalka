<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { ChatReconnectNotice } from '@/app/ai/chat/reconnect'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatPanelTheme } from '@/theme/chat/panel'

/** Where a reconnection stands: done, to finish in a terminal, or failed; and the next step. */
const { busy = false, notice } = defineProps<{
  notice: ChatReconnectNotice
  /** Reconnecting is under way, so neither action may start another. */
  busy?: boolean
}>()
const emit = defineEmits<{ resend: []; reconnect: []; dismiss: [] }>()

const { ai: t, common } = useI18n()
const classes = slotClasses(chatPanelTheme())
const signIn = computed(() => (notice.kind === 'terminal' ? notice.signIn : undefined))

/** How to sign in again from the terminal, as far as the agent's own command is known. */
function terminalSteps(agent: string): string {
  if (!signIn.value) return t.value.chatReconnectTerminalUnknown({ agent })
  const { prompt } = signIn.value
  return prompt
    ? t.value.chatReconnectTerminalPrompt({ prompt })
    : t.value.chatReconnectTerminalCommand
}
const alert = computed(() => {
  switch (notice.kind) {
    case 'resend':
      return {
        tone: 'success' as const,
        heading: t.value.chatReconnectedHeading,
        description: t.value.chatReconnectedDescription
      }
    case 'terminal':
      return {
        tone: 'warning' as const,
        heading: t.value.chatReconnectTerminalHeading({ agent: notice.agent }),
        description: terminalSteps(notice.agent)
      }
    default:
      return { tone: 'error' as const, heading: t.value.chatReconnectFailed }
  }
})
</script>

<template>
  <div data-test-id="chat-reconnect-notice" :class="classes.reconnect">
    <AppAlert v-bind="alert">
      <template v-if="signIn?.command" #details>
        <AppCopyField
          :value="signIn.command"
          :copied-label="common.copied"
          :copy-label="common.copy"
        />
      </template>
      <template #actions>
        <AppButton
          v-if="notice.kind === 'failed'"
          variant="outline"
          size="xs"
          :loading="busy"
          @click="emit('reconnect')"
        >
          {{ busy ? t.reconnecting : t.reconnect }}
        </AppButton>
        <AppButton
          v-else
          data-test-id="chat-resend"
          variant="solid"
          color="primary"
          size="xs"
          :disabled="busy"
          @click="emit('resend')"
        >
          <template #leading><icon-hugeicons-send aria-hidden="true" /></template>
          {{ t.chatResend }}
        </AppButton>
        <AppButton variant="ghost" size="xs" @click="emit('dismiss')">{{
          common.dismiss
        }}</AppButton>
      </template>
    </AppAlert>
  </div>
</template>
