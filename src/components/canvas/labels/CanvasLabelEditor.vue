<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import { computed, toRef } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useCanvasVirtualReference, type CanvasLabelEdit } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { labelAnchor, labelFieldOffset } from '@/components/canvas/labels/anchor'
import { canvasLabelPresentation } from '@/components/canvas/labels/presentation'
import InlineLabelEditor from '@/components/ui/input/InlineLabelEditor.vue'

/** Renames a frame, component or section in a field laid over the name the canvas draws. */
const { edit, canvas } = defineProps<{
  edit: CanvasLabelEdit | null
  canvas: HTMLElement | null
}>()
const emit = defineEmits<{ update: [value: string]; commit: []; cancel: [] }>()

const store = useEditorStore()
const label = computed(() => {
  const node = edit ? store.graph.getNode(edit.nodeId) : undefined
  if (!edit || !node) return null
  const { kind } = edit
  return {
    kind,
    // Figma renames a frame or component in a field the size of the name itself.
    isTitle: kind === 'section-title',
    offset: labelFieldOffset(kind),
    ...canvasLabelPresentation(store, node, kind)
  }
})
const reference = useCanvasVirtualReference(
  toRef(() => canvas),
  store,
  computed(() => {
    const node = edit ? store.graph.getNode(edit.nodeId) : undefined
    return edit && node ? labelAnchor(store, node, edit.kind) : null
  })
)
</script>

<template>
  <PopoverRoot :open="!!edit">
    <PopoverPortal>
      <PopoverContent
        v-if="edit && label && reference"
        side="top"
        align="start"
        class="z-50 text-black ring-1 ring-accent data-[foreground=light]:text-white"
        :class="label.isTitle ? 'h-6 rounded-md shadow-sm' : 'h-[18px] rounded-[2px]'"
        :style="{ backgroundColor: colorToCSS(label.background) }"
        :data-label-kind="label.kind"
        :data-foreground="label.foreground"
        :reference="reference"
        :side-offset="label.offset"
        :align-offset="label.isTitle ? 0 : -2"
        :collision-padding="8"
        @open-auto-focus.prevent
        @escape-key-down.prevent="emit('cancel')"
        @pointer-down-outside="emit('commit')"
      >
        <InlineLabelEditor
          label="Layer name"
          :model-value="edit.value"
          :variant="label.isTitle ? 'section' : 'name'"
          @update:model-value="emit('update', $event)"
          @commit="emit('commit')"
          @cancel="emit('cancel')"
        />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
