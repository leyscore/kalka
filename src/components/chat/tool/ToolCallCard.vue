<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  toolDisplayName,
  toolSource,
  toolSummary,
  type ToolCallPart
} from '@/app/ai/chat/tool-calls/display'
import { toolCallState } from '@/app/ai/chat/tool-calls/state'
import ToolCallDetails from '@/components/chat/tool/ToolCallDetails.vue'
import { loadCodeViewer } from '@/components/code-editor/lazy'
import { slotClasses } from '@/components/ui/styles'
import { chatToolTheme } from '@/theme/chat/tool'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

/** One tool call on a line: how it went, what it is, what it was about. It opens on its details. */
const { part, undone = false } = defineProps<{
  part: ToolCallPart
  /** The user undid the call's edit, by Undo or the chat's Revert. */
  undone?: boolean
}>()

const t = useAIMessages()
const classes = slotClasses(chatToolTheme())
const state = computed(() => toolCallState(part))
const outcome = computed(
  () =>
    ({ pending: t.value.toolRunning, done: t.value.toolFinished, error: t.value.toolError })[
      state.value
    ]
)
const view = ref('')
// Streaming source is worth watching; other pending calls have nothing to show yet.
const opens = computed(() => state.value !== 'pending' || toolSource(part) !== null)
</script>

<template>
  <CollapsibleRoot
    data-slot="chat-tool-call"
    :class="classes.root"
    :data-tool-state="state"
    :data-undone="undone"
  >
    <!-- Start loading CodeMirror on hover, so it is ready by the time the call opens. -->
    <CollapsibleTrigger
      :class="classes.trigger"
      :disabled="!opens"
      @focus="loadCodeViewer"
      @pointerenter="loadCodeViewer"
    >
      <span role="img" :class="classes.status" :data-state="state" :aria-label="outcome">
        <icon-hugeicons-check v-if="state === 'done'" :class="classes.statusIcon" />
        <icon-hugeicons-triangle-alert v-else-if="state === 'error'" :class="classes.statusIcon" />
        <icon-hugeicons-loader-circle v-else :class="classes.statusSpinner" />
      </span>
      <span :class="classes.name">{{ toolDisplayName(part) }}</span>
      <span :class="classes.summary">{{ toolSummary(part) }}</span>
      <span v-if="undone" data-slot="chat-tool-undone" :class="classes.undone">
        <icon-hugeicons-undo-02 :class="classes.undoneIcon" aria-hidden="true" />
        {{ t.toolUndone }}
      </span>
      <icon-hugeicons-chevron-down v-if="opens" :class="classes.chevron" aria-hidden="true" />
    </CollapsibleTrigger>
    <CollapsibleContent :class="collapsibleContentMotion">
      <ToolCallDetails v-model:view="view" :part="part" />
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
