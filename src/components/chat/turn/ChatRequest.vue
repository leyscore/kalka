<script setup lang="ts">
import type { UIMessage } from 'ai'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { attachmentsForMessage } from '@/app/ai/attachment/presentation/store'
import { projectInstructionsOf } from '@/app/ai/chat/context'
import { countInstructionSections } from '@/app/ai/chat/instructions'
import { visibleUserMessageText } from '@/app/ai/chat/presentation'
import { messageText, type MessagePresentation } from '@/app/ai/chat/transcript'
import AttachmentList from '@/components/chat/attachment/AttachmentList.vue'
import AskAgainButton from '@/components/chat/turn/AskAgainButton.vue'
import ChatMessageEditor from '@/components/chat/turn/ChatMessageEditor.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatRequestTheme } from '@/theme/chat/turn'

/** What you asked: its attachments, your words in a bubble, and what went to the agent with it. */
const { message, presentation } = defineProps<{
  message: UIMessage
  presentation?: MessagePresentation
  /** The last message of an idle chat, which nothing answered. */
  unanswered?: boolean
  editable?: boolean
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{ retry: []; reconnect: []; edit: [text: string] }>()

const t = useAIMessages()
const classes = slotClasses(chatRequestTheme())
const editing = ref(false)

const kept = attachmentsForMessage(message.id)
const attachments = computed(() => presentation?.attachments ?? kept.value)
/** What the agent received, notes for the model included; `words` is what you wrote. */
const sent = computed(() => messageText(message))
const words = computed(() => presentation?.text ?? visibleUserMessageText(message.id, sent.value))
/** How many of the folder's instructions went to the agent with this request. */
const instructions = computed(() => countInstructionSections(projectInstructionsOf(sent.value)))

function resend(text: string) {
  editing.value = false
  emit('edit', text)
}
</script>

<template>
  <AttachmentList v-if="attachments.length > 0" :attachments="attachments" />
  <ChatMessageEditor v-if="editing" :text="words" @save="resend" @cancel="editing = false" />
  <div v-else :class="classes.root">
    <div data-test-id="chat-text-bubble" :class="classes.bubble">{{ words }}</div>
    <IconButton
      v-if="editable"
      size="xs"
      data-slot="chat-edit-message"
      :class="classes.edit"
      :label="t.editMessage"
      @click="editing = true"
    >
      <icon-hugeicons-pencil :class="classes.editIcon" />
    </IconButton>
  </div>
  <p v-if="instructions > 0" data-test-id="chat-instructions-read" :class="classes.instructions">
    <icon-hugeicons-book-open-01 :class="classes.instructionsIcon" aria-hidden="true" />
    {{ t.instructionsRead({ count: instructions }) }}
  </p>
  <div v-if="unanswered && !editing" :class="classes.retry">
    <AskAgainButton
      of="request"
      :label="t.retryRequest"
      :reconnect="reconnect"
      :reconnecting="reconnecting"
      @ask="emit('retry')"
      @reconnect="emit('reconnect')"
    />
  </div>
</template>
