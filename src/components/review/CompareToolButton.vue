<script setup lang="ts">
import IconCompare from '~icons/hugeicons/git-compare'

import { useReviewMessages } from '@kalka/vue'

import { useCompareTool } from '@/components/review/useCompareTool'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import type { ToolbarUI } from '@/components/Toolbar/types'
import Tip from '@/components/ui/overlay/Tip.vue'

/** Compare in the toolbar: the selected frame against the project's reference or its neighbour. */
const { ui } = defineProps<{ ui?: ToolbarUI }>()
const popoverSide = useToolbarPopoverSide()
const texts = useReviewMessages()
const { active, label, toggle } = useCompareTool()
</script>

<template>
  <Tip :side="popoverSide" :label="texts.compareHint">
    <ToolButton
      data-slot="compare-tool"
      data-test-id="toolbar-compare"
      :icon="IconCompare"
      :label="label"
      :active="active"
      :ui="ui"
      @click="toggle"
    />
  </Tip>
</template>
