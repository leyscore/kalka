<script setup lang="ts">
import { useClipboard } from '@vueuse/core'

import { useAIMessages } from '@kalka/vue'

import ChatMarkdown from '@/components/chat/ChatMarkdown.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatReplyTheme } from '@/theme/chat/turn'

/** A passage of the agent's answer. */
const {
  copies,
  streaming = false,
  text
} = defineProps<{
  text: string
  streaming?: boolean
  /** What its copy button copies; without it, the passage has none. */
  copies?: string
}>()

const t = useAIMessages()
const classes = slotClasses(chatReplyTheme())
const { copied, copy, isSupported } = useClipboard({ copiedDuring: 1500 })
</script>

<template>
  <div data-test-id="chat-text-bubble" :class="classes.text">
    <ChatMarkdown :content="text" :mode="streaming ? 'streaming' : 'static'" />
    <IconButton
      v-if="copies && isSupported"
      size="xs"
      data-slot="chat-copy-response"
      :class="classes.copy"
      :label="copied ? t.responseCopied : t.copyResponse"
      @click="copy(copies)"
    >
      <icon-hugeicons-check v-if="copied" :class="classes.copiedIcon" />
      <icon-hugeicons-copy v-else :class="classes.copyIcon" />
    </IconButton>
  </div>
</template>
