<script setup lang="ts">
import { computed } from 'vue'
import IconCompare from '~icons/hugeicons/git-compare'

import { useReviewMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  closeCompare,
  compareStateOf,
  openCompare,
  referenceFrames
} from '@/app/review/compare/state'
import { toast } from '@/app/shell/ui'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import type { ToolbarUI } from '@/components/Toolbar/types'
import Tip from '@/components/ui/overlay/Tip.vue'

/** Compare in the toolbar: the selected frame against the project's reference or its neighbour. */
const { ui } = defineProps<{ ui?: ToolbarUI }>()
const store = useEditorStore()
const popoverSide = useToolbarPopoverSide()
const texts = useReviewMessages()
const active = computed(() => compareStateOf(store).value !== null)
const label = computed(() => {
  void store.state.sceneVersion
  return referenceFrames(store.graph).length > 0
    ? texts.value.compareToReference
    : texts.value.compare
})

function toggle() {
  if (active.value) {
    closeCompare(store)
    return
  }
  const opened = openCompare(store)
  if (opened === 'select') toast.info(texts.value.selectToCompare)
  else if (opened === 'alone') toast.info(texts.value.nothingToCompare)
}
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
