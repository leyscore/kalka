<script setup lang="ts">
import { ToolbarButton } from 'reka-ui'

import { useCommentsMessages, useToolMessages } from '@kalka/vue'

import { promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import Tip from '@/components/ui/overlay/Tip.vue'
import { askButton } from '@/theme/toolbar-dock'

/**
 * The agent, always in reach from the toolbar: with a selection it opens a field just under it,
 * as / and the context menu's Ask the agent about this do; without one, the conversation.
 */
const KEY = '/'
const comments = useCommentsMessages()
const tools = useToolMessages()
const popoverSide = useToolbarPopoverSide()
const styles = askButton()
</script>

<template>
  <Tip :side="popoverSide" :label="`${comments.askAgent} (${KEY})`">
    <ToolbarButton
      data-test-id="toolbar-ask-ai"
      :aria-label="tools.askAI"
      :class="styles.root()"
      @click="promptAtSelection()"
    >
      <icon-hugeicons-sparkles aria-hidden="true" :class="styles.icon()" />
      <span :class="styles.label()">{{ tools.askAI }}</span>
      <kbd aria-hidden="true" :class="styles.key()">{{ KEY }}</kbd>
    </ToolbarButton>
  </Tip>
</template>
