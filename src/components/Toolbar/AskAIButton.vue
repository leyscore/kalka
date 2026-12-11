<script setup lang="ts">
import { ToolbarButton } from 'reka-ui'
import IconSparkles from '~icons/hugeicons/sparkles'

import { useCommentsMessages, useI18n } from '@kalka/vue'

import { askAboutSelection } from '@/app/ai/chat/ask-selection'
import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * The agent, always in reach from the toolbar: it opens the conversation with the selection
 * attached, as / and the context menu's Ask the agent about this do.
 */
const comments = useCommentsMessages()
const { tools } = useI18n()
</script>

<template>
  <Tip :label="`${comments.askAgent} (/)`">
    <ToolbarButton
      data-test-id="toolbar-ask-ai"
      class="relative flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border-none bg-transparent px-2.5 text-xs font-medium text-label transition-[background-color,color,scale] duration-150 outline-none focus-visible:ring-1 focus-visible:ring-panel-focus active:scale-[0.96] motion-reduce:active:scale-100"
      @click="askAboutSelection()"
    >
      <IconSparkles class="size-4 text-accent" aria-hidden="true" />
      <span class="whitespace-nowrap">{{ tools.askAI }}</span>
    </ToolbarButton>
  </Tip>
</template>
