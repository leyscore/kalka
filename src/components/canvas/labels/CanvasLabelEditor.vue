<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { CanvasLabelEdit } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import CanvasField from '@/components/canvas/CanvasField.vue'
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
    anchor: labelAnchor(store, node, kind),
    // Figma renames a frame or component in a field the size of the name itself.
    isTitle: kind === 'section-title',
    offset: labelFieldOffset(kind),
    ...canvasLabelPresentation(store, node, kind)
  }
})
</script>

<template>
  <CanvasField
    align="start"
    class="z-50 text-black ring-1 ring-accent data-[foreground=light]:text-white"
    :class="label?.isTitle ? 'h-6 rounded-md shadow-sm' : 'h-[18px] rounded-[2px]'"
    :style="{ backgroundColor: label ? colorToCSS(label.background) : undefined }"
    :data-label-kind="label?.kind"
    :data-foreground="label?.foreground"
    :canvas
    :anchor="label?.anchor ?? null"
    :above="label?.offset ?? 0"
    :align-offset="label?.isTitle ? 0 : -2"
    @escape-key-down.prevent="emit('cancel')"
    @pointer-down-outside="emit('commit')"
  >
    <InlineLabelEditor
      v-if="edit && label"
      label="Layer name"
      :model-value="edit.value"
      :variant="label.isTitle ? 'section' : 'name'"
      @update:model-value="(value) => emit('update', value)"
      @cancel="emit('cancel')"
      @commit="emit('commit')"
    />
  </CanvasField>
</template>
