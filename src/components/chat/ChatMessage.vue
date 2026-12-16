<script setup lang="ts">
import { refAutoReset, useClipboard } from '@vueuse/core'
import { isReasoningUIPart, isTextUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { computed, ref } from 'vue'

import { useI18n, vTestId } from '@kalka/vue'

import { attachmentsForMessage } from '@/app/ai/attachment/presentation/store'
import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'
import { projectInstructionsOf } from '@/app/ai/chat/context'
import { countInstructionSections } from '@/app/ai/chat/instructions'
import { undoOf, wasStopped } from '@/app/ai/chat/metadata'
import { reasoningDisplay } from '@/app/ai/chat/preferences'
import { visibleUserMessageText } from '@/app/ai/chat/presentation'
import { runStatsOf } from '@/app/ai/chat/progress/stats'
import { groupMessageParts, type MessagePartGroup } from '@/app/ai/chat/tool-calls/display'
import AttachmentList from '@/components/chat/attachment/AttachmentList.vue'
import ChatMarkdown from '@/components/chat/ChatMarkdown.vue'
import ReasoningBlock from '@/components/chat/ReasoningBlock.vue'
import ToolCallGroup from '@/components/chat/tool/ToolCallGroup.vue'
import ChatMessageEditor from '@/components/chat/turn/ChatMessageEditor.vue'
import ChatTurnActions from '@/components/chat/turn/ChatTurnActions.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

const {
  message,
  streaming = false,
  presentation,
  canRegenerate = false,
  canRetry = false,
  canEdit = false,
  reconnect = false,
  reconnecting = false
} = defineProps<{
  message: UIMessage
  streaming?: boolean
  presentation?: { text?: string; attachments?: AttachmentPresentation[] }
  /** The last reply, when the chat is idle. */
  canRegenerate?: boolean
  /** The last message, a request that got no reply, when the chat is idle. */
  canRetry?: boolean
  /** The last user message without attachments, when the chat is idle. */
  canEdit?: boolean
  /** The message failed on an expired sign-in: Reconnect replaces Retry. */
  reconnect?: boolean
  reconnecting?: boolean
}>()
const emit = defineEmits<{
  regenerate: []
  revert: []
  restore: []
  review: []
  edit: [text: string]
  reconnect: []
}>()
const editing = ref(false)
const { ai } = useI18n()
const markdownMode = computed(() => (streaming ? 'streaming' : 'static'))
const storedAttachments = attachmentsForMessage(message.id)
const attachments = computed(() => presentation?.attachments ?? storedAttachments.value)
const assistantText = computed(() =>
  message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join('')
)
/** How many of the folder's instructions went to the agent with this request. */
const instructionsRead = computed(() =>
  countInstructionSections(
    projectInstructionsOf(
      message.parts
        .filter(isTextUIPart)
        .map((part) => part.text)
        .join('')
    )
  )
)
const userText = computed(
  () =>
    presentation?.text ??
    visibleUserMessageText(
      message.id,
      message.parts
        .filter(isTextUIPart)
        .map((p) => p.text)
        .join('')
    )
)

function saveEdit(text: string): void {
  editing.value = false
  emit('edit', text)
}

const firstAssistantTextPartIndex = computed(() =>
  message.parts.findIndex((part) => isTextUIPart(part) && part.text.length > 0)
)
const copied = refAutoReset(false, 1500)
const { copy, isSupported: clipboardSupported } = useClipboard()

async function copyResponse(): Promise<void> {
  if (!assistantText.value || !clipboardSupported.value) return
  await copy(assistantText.value)
  copied.value = true
}

// The AI SDK updates parts in place and replaces only the message, so copy each part for
// the cards' computed state to see the new values.
const undo = computed(() => undoOf(message))
const undoneCalls = computed(() => new Set(undo.value?.undone))
const reverted = computed(
  () =>
    !!undo.value &&
    undo.value.edits.length > 0 &&
    undoneCalls.value.size === undo.value.edits.length
)
const stopped = computed(() => wasStopped(message))
const runStats = computed(() => runStatsOf(message))
// A request that failed once its reply had started leaves the reply without content.
const empty = computed(() => message.parts.every((part) => part.type === 'step-start'))
/** Tool calls of the reply, which an agent working over ACP makes without undo entries here. */
const toolCallCount = computed(
  () =>
    message.parts.filter((part) => part.type.startsWith('tool-') || part.type === 'dynamic-tool')
      .length
)
const groups = computed(() => groupMessageParts(message.parts.map((part) => ({ ...part }))))

function groupKey(group: MessagePartGroup): string {
  return group.kind === 'tools' ? `tools-${group.parts[0]?.index}` : `part-${group.index}`
}
</script>

<template>
  <div
    v-test-id="`chat-message-${message.role}`"
    :class="message.role === 'user' ? 'flex justify-end' : ''"
  >
    <div
      class="min-w-0 space-y-2 select-text"
      :class="message.role === 'user' ? 'max-w-[85%]' : ''"
    >
      <template v-if="message.role === 'assistant'">
        <!-- A reverted reply's edits are gone; its content stays, dimmed, under its actions. Text
             dims to the muted color rather than through opacity, so it still reads at 4.5:1. -->
        <div
          class="space-y-2 data-[reverted=true]:**:text-muted data-[reverted=true]:[&_img]:opacity-50"
          data-slot="chat-reply-content"
          :data-reverted="reverted"
        >
          <template v-for="group in groups" :key="groupKey(group)">
            <ToolCallGroup
              v-if="group.kind === 'tools'"
              :parts="group.parts.map(({ part }) => part)"
              :undone="undoneCalls"
            />

            <!-- Reasoning -->
            <ReasoningBlock
              v-else-if="isReasoningUIPart(group.part) && group.part.text"
              :text="group.part.text"
              :display="reasoningDisplay"
              :streaming="streaming && group.part.state === 'streaming'"
              :thinking-label="ai.thinking"
              :reasoning-label="ai.reasoning"
              :duration-label="(seconds) => ai.thoughtFor({ seconds })"
            />

            <!-- Text: the agent's words sit on the panel itself; only your requests are bubbles. -->
            <div
              v-else-if="isTextUIPart(group.part) && group.part.text"
              data-test-id="chat-text-bubble"
              class="group/response relative px-1 py-0.5 text-[13px] leading-relaxed text-surface"
            >
              <ChatMarkdown :content="group.part.text" :mode="markdownMode" />
              <IconButton
                v-if="
                  group.index === firstAssistantTextPartIndex && assistantText && clipboardSupported
                "
                :label="copied ? ai.responseCopied : ai.copyResponse"
                size="xs"
                data-slot="chat-copy-response"
                class="absolute right-1 bottom-1 opacity-0 focus-visible:opacity-100 group-hover/response:opacity-100"
                @click="copyResponse"
              >
                <icon-hugeicons-check v-if="copied" class="size-3 text-green-400" />
                <icon-hugeicons-copy v-else class="size-3" />
              </IconButton>
            </div>
          </template>
        </div>
        <ChatTurnActions
          v-if="!streaming"
          :message-id="message.id"
          :can-regenerate="canRegenerate"
          :empty="empty"
          :reverted="reverted"
          :stopped="stopped"
          :undone="undoneCalls.size"
          :edits="undo?.edits.length ?? 0"
          :reconnect="reconnect"
          :reconnecting="reconnecting"
          :stats="runStats"
          :reviewable="canRegenerate && !empty && (undo?.edits.length ?? 0) + toolCallCount > 0"
          @review="emit('review')"
          @regenerate="emit('regenerate')"
          @reconnect="emit('reconnect')"
          @revert="emit('revert')"
          @restore="emit('restore')"
        />
      </template>

      <!-- User message -->
      <template v-else-if="message.role === 'user'">
        <AttachmentList v-if="attachments.length" :attachments="attachments" />
        <ChatMessageEditor
          v-if="editing"
          :text="userText"
          @save="saveEdit"
          @cancel="editing = false"
        />
        <div v-else class="group/request relative">
          <div
            data-test-id="chat-text-bubble"
            class="rounded-xl rounded-br-md bg-accent px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-white"
          >
            {{ userText }}
          </div>
          <IconButton
            v-if="canEdit"
            :label="ai.editMessage"
            size="xs"
            data-slot="chat-edit-message"
            class="absolute top-1/2 -left-7 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover/request:opacity-100"
            @click="editing = true"
          >
            <icon-hugeicons-pencil class="size-3" />
          </IconButton>
        </div>
        <p
          v-if="instructionsRead > 0"
          data-test-id="chat-instructions-read"
          class="flex items-center justify-end gap-1 pe-1 text-[10px] text-muted"
        >
          <icon-hugeicons-book-open-01 class="size-3" aria-hidden="true" />
          {{ ai.instructionsRead({ count: instructionsRead }) }}
        </p>
        <div v-if="canRetry && !editing" class="flex justify-end">
          <AppButton
            v-if="reconnect"
            size="xs"
            variant="ghost"
            data-test-id="chat-reconnect"
            :loading="reconnecting"
            @click="emit('reconnect')"
          >
            <template #leading><icon-hugeicons-key-round aria-hidden="true" /></template>
            {{ reconnecting ? ai.reconnecting : ai.reconnect }}
          </AppButton>
          <AppButton
            v-else
            size="xs"
            variant="ghost"
            data-test-id="chat-retry"
            @click="emit('regenerate')"
          >
            <template #leading><icon-hugeicons-refresh-cw aria-hidden="true" /></template>
            {{ ai.retryRequest }}
          </AppButton>
        </div>
      </template>
    </div>
  </div>
</template>
