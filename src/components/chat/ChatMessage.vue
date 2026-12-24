<script setup lang="ts">
import type { UIMessage } from 'ai'

import { vTestId } from '@kalka/vue'

import type { MessagePresentation } from '@/app/ai/chat/transcript'
import ChatReply from '@/components/chat/turn/ChatReply.vue'
import ChatRequest from '@/components/chat/turn/ChatRequest.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { chatTurnTheme } from '@/theme/chat/turn'

/** One turn of the conversation: your request, or the agent's reply with what can be done to it. */
const { message, presentation } = defineProps<{
  message: UIMessage
  /** The reply is still being written. */
  streaming?: boolean
  presentation?: MessagePresentation
  /** Set on the newest reply only, once it is finished. */
  canRegenerate?: boolean
  /** Set on a request at the end of the chat that nothing answered. */
  canRetry?: boolean
  /** Set on the newest request, unless it has attachments, which editing would lose. */
  canEdit?: boolean
  /** The message failed on an expired sign-in: Reconnect replaces Retry. */
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{
  regenerate: []
  reconnect: []
  revert: []
  restore: []
  review: []
  edit: [text: string]
}>()

const classes = useSlotClasses(
  () => chatTurnTheme({ from: message.role }),
  () => undefined
)
</script>

<template>
  <div v-test-id="`chat-message-${message.role}`" :class="classes.root">
    <div :class="classes.column">
      <ChatReply
        v-if="message.role === 'assistant'"
        :message="message"
        :streaming="streaming"
        :latest="canRegenerate"
        :reconnect="reconnect"
        :reconnecting="reconnecting"
        @regenerate="emit('regenerate')"
        @reconnect="emit('reconnect')"
        @revert="emit('revert')"
        @restore="emit('restore')"
        @review="emit('review')"
      />
      <ChatRequest
        v-else-if="message.role === 'user'"
        :message="message"
        :presentation="presentation"
        :unanswered="canRetry"
        :editable="canEdit"
        :reconnect="reconnect"
        :reconnecting="reconnecting"
        @retry="emit('regenerate')"
        @reconnect="emit('reconnect')"
        @edit="emit('edit', $event)"
      />
    </div>
  </div>
</template>
