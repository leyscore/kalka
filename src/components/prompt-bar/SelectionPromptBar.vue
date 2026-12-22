<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  closeSelectionPrompt,
  continueInChat,
  selectionPrompt,
  sendSelectionPrompt
} from '@/app/ai/chat/prompt-bar'
import { framesBounds } from '@/app/ai/versions/frames'
import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { promptBarTheme } from '@/theme/chat/prompt-bar'

import type { PromptBarHandle } from './handle'
import PromptBar from './PromptBar.vue'

/**
 * The agent asked right under the selection (/, the toolbar's Ask AI, the context menu): the
 * field follows the layers as the view moves, flips above them near the bottom of the canvas, and
 * closes when the selection changes, the page changes, or Escape is pressed.
 */
const { view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
}>()

const store = useEditorStore()
const { ai } = useI18n()
const ui = promptBarTheme()
const prompt = selectionPrompt()
const layer = useTemplateRef<HTMLElement>('layer')
const bar = useTemplateRef<PromptBarHandle>('bar')
const { width, height } = useElementSize(layer)

const active = computed(() => prompt.value?.store === store)

/** Room the field takes, and the gap between it and the layers. */
const BAR = { height: 96, gap: 40, margin: 12 }

const place = computed(() => {
  void store.state.sceneVersion
  const ids = prompt.value?.nodeIds ?? []
  const box = framesBounds(store.graph, ids)
  if (!box || !active.value) return null
  const { panX, panY, zoom } = view
  const left = ((box.x + box.right) / 2) * zoom + panX
  const top = box.bottom * zoom + panY + BAR.gap
  const above = box.y * zoom + panY - BAR.gap - BAR.height
  // Under the layers when there is room, above them otherwise, and always on the canvas.
  const y =
    top + BAR.height <= height.value - BAR.margin || above < BAR.margin
      ? Math.min(top, height.value - BAR.height - BAR.margin)
      : above
  const half = Math.min(208, width.value / 2)
  return {
    left: Math.min(Math.max(left, half + BAR.margin), width.value - half - BAR.margin),
    top: Math.max(BAR.margin, y)
  }
})

const names = computed(() => {
  void store.state.sceneVersion
  return (prompt.value?.nodeIds ?? []).flatMap((id) => {
    const node = store.graph.getNode(id)
    return node ? [node.name || node.type] : []
  })
})
const chipLabel = computed(() => {
  const [first] = names.value
  if (names.value.length <= 1) return first ?? ''
  return ai.value.promptBarLayers({ count: names.value.length })
})

// Another selection, another page or another document is another request: the field goes.
watch(
  () => [[...store.state.selectedIds].join(','), view.currentPageId] as const,
  () => {
    if (!active.value || !prompt.value) return
    const same =
      store.state.selectedIds.size === prompt.value.nodeIds.length &&
      prompt.value.nodeIds.every((id) => store.state.selectedIds.has(id))
    if (!same) closeSelectionPrompt()
  }
)
watch(
  active,
  async (open) => {
    if (!open) return
    await nextTick()
    bar.value?.focus()
    if (prompt.value?.dictate) bar.value?.dictate()
  },
  { immediate: true }
)

function openInChat(): void {
  continueInChat(bar.value?.draft() ?? '')
}
</script>

<template>
  <div ref="layer" :class="ui.layer()">
    <div
      v-if="place"
      :class="ui.anchored()"
      :style="{ left: `${place.left}px`, top: `${place.top}px` }"
      data-slot="selection-prompt"
    >
      <PromptBar
        ref="bar"
        :placeholder="ai.promptBarPlaceholder"
        :label="ai.promptBarLabel"
        @submit="sendSelectionPrompt"
        @cancel="closeSelectionPrompt"
      >
        <template #context>
          <span :class="ui.chip()" data-slot="selection-prompt-chip">
            <icon-hugeicons-cursor-02 :class="ui.chipIcon()" aria-hidden="true" />
            <span :class="ui.chipLabel()">{{ chipLabel }}</span>
          </span>
        </template>
        <template #actions>
          <IconButton
            :label="ai.promptBarOpenChat"
            size="sm"
            data-prompt-bar="open-chat"
            @click="openInChat"
          >
            <icon-hugeicons-message-multiple-01 class="size-3.5" />
          </IconButton>
        </template>
      </PromptBar>
    </div>
  </div>
</template>
