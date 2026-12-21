<script setup lang="ts">
import type { ChatStatus, UIMessage } from 'ai'
import { ScrollAreaRoot, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport } from 'reka-ui'
import { computed, onMounted, useTemplateRef } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { attachmentsForMessage } from '@/app/ai/attachment/presentation/store'
import { isAwaitingAgent, turnOffers, type MessagePresentation } from '@/app/ai/chat/transcript'
import BrandSpinner from '@/components/brand/BrandSpinner.vue'
import ChatMessage from '@/components/chat/ChatMessage.vue'
import { provideLayersLive } from '@/components/chat/tool/context'
import { useTailFollowing } from '@/components/chat/transcript/useTailFollowing'
import { preloadMarkdownContent } from '@/components/markdown/lazy'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatTranscriptTheme } from '@/theme/chat/transcript'

/** The conversation, kept at its latest words until the person scrolls away to read. */
const {
  interactive = false,
  messages,
  nodesLive = true,
  presentations,
  reconnect = false,
  status
} = defineProps<{
  messages: UIMessage[]
  status: ChatStatus
  /** Offers regenerating the last reply, retrying an unanswered request, and editing the last request. */
  interactive?: boolean
  /** The last reply ran out of steps or time, so it can go on. */
  showContinue?: boolean
  presentations?: Record<string, MessagePresentation>
  /** False for a conversation from another document: its layer IDs are not this document's. */
  nodesLive?: boolean
  /** The last message failed on an expired sign-in, so it offers Reconnect instead of Retry. */
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{
  continue: []
  regenerate: []
  reconnect: []
  review: []
  revert: [messageId: string]
  restore: [messageId: string]
  edit: [messageId: string, text: string]
}>()

const t = useAIMessages()
const classes = slotClasses(chatTranscriptTheme())
onMounted(preloadMarkdownContent)
provideLayersLive(() => nodesLive)

const awaiting = computed(() => isAwaitingAgent(messages, status))
const settled = computed(() => status === 'ready' || status === 'error')
const lastId = computed(() => messages.at(-1)?.id)
const offers = computed(() => turnOffers(messages, interactive && settled.value))
/** Messages with attachments carry context a plain text edit would drop. */
const editableId = computed(() => {
  const id = offers.value.edit
  if (id === undefined || presentations?.[id]?.attachments?.length) return undefined
  return attachmentsForMessage(id).value.length === 0 ? id : undefined
})

const scrollArea = useTemplateRef<{ viewportElement?: HTMLElement }>('scrollArea')
const turns = useTemplateRef<HTMLElement>('turns')
const { atEnd, followTail } = useTailFollowing({
  viewport: () => scrollArea.value?.viewportElement,
  content: turns,
  sent: () => status === 'submitted'
})
</script>

<template>
  <ScrollAreaRoot :class="classes.root">
    <ScrollAreaViewport ref="scrollArea" :class="classes.viewport">
      <div
        v-if="messages.length > 0"
        ref="turns"
        data-test-id="chat-messages"
        :class="classes.turns"
      >
        <ChatMessage
          v-for="message in messages"
          :key="message.id"
          :message="message"
          :presentation="presentations?.[message.id]"
          :streaming="!settled && message.role === 'assistant' && message.id === lastId"
          :can-regenerate="message.id === offers.regenerate"
          :can-retry="message.id === offers.retry"
          :can-edit="message.id === editableId"
          :reconnect="reconnect && message.id === lastId"
          :reconnecting="reconnecting"
          @regenerate="emit('regenerate')"
          @reconnect="emit('reconnect')"
          @review="emit('review')"
          @revert="emit('revert', message.id)"
          @restore="emit('restore', message.id)"
          @edit="emit('edit', message.id, $event)"
        />
        <div v-if="awaiting" data-test-id="chat-typing-indicator" :class="classes.thinking">
          <BrandSpinner />
          {{ t.thinking }}
        </div>
        <div v-if="showContinue" :class="classes.continue">
          <AppButton variant="soft" color="primary" shape="pill" @click="emit('continue')">
            <template #leading><icon-hugeicons-play :class="classes.continueIcon" /></template>
            {{ t.continueChat }}
          </AppButton>
        </div>
      </div>
      <AppPlaceholder
        v-else
        data-test-id="chat-empty-state"
        :ui="{ root: 'h-full' }"
        :label="t.describeCreateOrChange"
      >
        <template #icon><icon-hugeicons-message-circle :class="classes.emptyIcon" /></template>
      </AppPlaceholder>
    </ScrollAreaViewport>
    <ScrollAreaScrollbar orientation="vertical" :class="classes.scrollbar">
      <ScrollAreaThumb :class="classes.scrollbarThumb" />
    </ScrollAreaScrollbar>
    <IconButton
      v-if="messages.length > 0 && !atEnd"
      :class="classes.latest"
      :label="t.jumpToLatest"
      @click="followTail"
    >
      <icon-hugeicons-arrow-down-01 :class="classes.latestIcon" />
    </IconButton>
  </ScrollAreaRoot>
</template>
