<script setup lang="ts">
import { ToolbarButton } from 'reka-ui'
import IconSparkles from '~icons/hugeicons/sparkles'

import { useCommentsMessages, useI18n } from '@kalka/vue'

import { promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * The agent, always in reach from the toolbar: with a selection it opens a field just under it,
 * as / and the context menu's Ask the agent about this do; without one, the conversation.
 */
const comments = useCommentsMessages()
const { tools } = useI18n()
const popoverSide = useToolbarPopoverSide()
</script>

<template>
  <Tip :side="popoverSide" :label="`${comments.askAgent} (/)`">
    <ToolbarButton
      data-test-id="toolbar-ask-ai"
      class="group/ask relative ml-0.5 flex h-8 cursor-pointer items-center gap-2 rounded-[9px] border-none bg-surface/[0.07] pr-1.5 pl-2.5 text-xs font-medium text-surface shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_10%,transparent)] transition-[background-color,scale] duration-150 outline-none hover:bg-surface/[0.12] focus-visible:ring-1 focus-visible:ring-panel-focus active:scale-[0.96] motion-reduce:active:scale-100 group-data-[orientation=vertical]/toolbar:mt-0.5 group-data-[orientation=vertical]/toolbar:ml-0 group-data-[orientation=vertical]/toolbar:w-8 group-data-[orientation=vertical]/toolbar:justify-center group-data-[orientation=vertical]/toolbar:px-0"
      @click="promptAtSelection()"
    >
      <IconSparkles class="size-3.5 text-surface" aria-hidden="true" />
      <span class="whitespace-nowrap group-data-[orientation=vertical]/toolbar:hidden">{{
        tools.askAI
      }}</span>
      <kbd
        class="flex h-5 min-w-5 items-center group-data-[orientation=vertical]/toolbar:hidden justify-center rounded-[5px] bg-surface/[0.08] px-1 font-mono text-[10px] font-normal text-muted transition-colors group-hover/ask:text-surface"
        aria-hidden="true"
        >/</kbd
      >
    </ToolbarButton>
  </Tip>
</template>
