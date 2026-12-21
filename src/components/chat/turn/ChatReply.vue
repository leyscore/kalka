<script setup lang="ts">
import type { UIMessage } from 'ai'
import { computed } from 'vue'

import { undoOf, wasStopped } from '@/app/ai/chat/metadata'
import { isToolUIPart } from '@/app/ai/chat/parts'
import { reasoningDisplay } from '@/app/ai/chat/preferences'
import { runStatsOf } from '@/app/ai/chat/progress/stats'
import { groupMessageParts, type MessagePartGroup } from '@/app/ai/chat/tool-calls/display'
import { messageText } from '@/app/ai/chat/transcript'
import ReasoningBlock from '@/components/chat/ReasoningBlock.vue'
import ToolCallGroup from '@/components/chat/tool/ToolCallGroup.vue'
import ChatReplyText from '@/components/chat/turn/ChatReplyText.vue'
import ChatTurnActions from '@/components/chat/turn/ChatTurnActions.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatReplyTheme } from '@/theme/chat/turn'

/** What the agent thought, did and said, in the order it happened, over what became of it. */
const { message } = defineProps<{
  message: UIMessage
  streaming?: boolean
  /** The last reply of an idle chat, which can be written again or reviewed. */
  latest?: boolean
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{
  regenerate: []
  reconnect: []
  revert: []
  restore: []
  review: []
}>()

const classes = slotClasses(chatReplyTheme())

// The AI SDK updates parts in place and replaces only the message, so copy each part for
// the cards' computed state to see the new values.
const groups = computed(() => groupMessageParts(message.parts.map((part) => ({ ...part }))))
const keyOf = (group: MessagePartGroup) =>
  group.kind === 'tools' ? `tools-${group.parts[0]?.index}` : `part-${group.index}`

/** The whole answer is copied from the first text that has any. */
const copyFrom = computed(() =>
  message.parts.findIndex((part) => part.type === 'text' && part.text !== '')
)
const answer = computed(() => messageText(message))

const edits = computed(() => undoOf(message)?.edits.length ?? 0)
const undone = computed(() => new Set(undoOf(message)?.undone))
const reverted = computed(() => edits.value > 0 && undone.value.size === edits.value)
// A request that failed once its reply had started leaves the reply without content.
const empty = computed(() => !message.parts.some((part) => part.type !== 'step-start'))
/** An agent working over ACP makes its edits without undo entries here, so its calls count too. */
const worked = computed(() => edits.value > 0 || message.parts.some(isToolUIPart))
</script>

<template>
  <div :class="classes.content" data-slot="chat-reply-content" :data-reverted="reverted">
    <template v-for="group in groups" :key="keyOf(group)">
      <ToolCallGroup
        v-if="group.kind === 'tools'"
        :parts="group.parts.map((call) => call.part)"
        :undone="undone"
      />
      <ReasoningBlock
        v-else-if="group.part.type === 'reasoning'"
        :text="group.part.text"
        :display="reasoningDisplay"
        :streaming="streaming && group.part.state === 'streaming'"
      />
      <ChatReplyText
        v-else-if="group.part.type === 'text'"
        :text="group.part.text"
        :streaming="streaming"
        :copies="group.index === copyFrom ? answer : undefined"
      />
    </template>
  </div>
  <ChatTurnActions
    v-if="!streaming"
    :message-id="message.id"
    :stats="runStatsOf(message)"
    :edits="edits"
    :undone="undone.size"
    :reverted="reverted"
    :stopped="wasStopped(message)"
    :empty="empty"
    :can-regenerate="latest"
    :reviewable="latest && !empty && worked"
    :reconnect="reconnect"
    :reconnecting="reconnecting"
    @regenerate="emit('regenerate')"
    @reconnect="emit('reconnect')"
    @revert="emit('revert')"
    @restore="emit('restore')"
    @review="emit('review')"
  />
</template>
