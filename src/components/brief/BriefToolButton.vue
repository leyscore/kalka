<script setup lang="ts">
import IconMic from '~icons/hugeicons/mic-01'

import { useBriefMessages } from '@kalka/vue'

import { useBriefTool } from '@/components/brief/useBriefTool'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import type { ToolbarUI } from '@/components/Toolbar/types'
import Tip from '@/components/ui/overlay/Tip.vue'

/** Brief in the toolbar: records a walkthrough, and finishes it when pressed again. */
const { ui } = defineProps<{ ui?: ToolbarUI }>()
const popoverSide = useToolbarPopoverSide()
const messages = useBriefMessages()
const { active, toggle } = useBriefTool()
</script>

<template>
  <Tip :side="popoverSide" :label="messages.recordBriefHint">
    <ToolButton
      data-slot="brief-tool"
      data-test-id="toolbar-brief"
      :icon="IconMic"
      :label="messages.recordBrief"
      :active="active"
      :ui="ui"
      @click="toggle"
    />
  </Tip>
</template>
