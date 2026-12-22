<script setup lang="ts">
import { computed } from 'vue'
import IconGapAcross from '~icons/hugeicons/align-horizontal-space-between'
import IconGapDown from '~icons/hugeicons/align-vertical-space-between'
import IconBottom from '~icons/hugeicons/panel-bottom'
import IconLeft from '~icons/hugeicons/panel-left'
import IconRight from '~icons/hugeicons/panel-right'
import IconTop from '~icons/hugeicons/panel-top'

import { autoLayoutValueAnchor, type useCanvasInput } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import CanvasField from '@/components/canvas/CanvasField.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

/** Where the field of a padding opens, from its middle, so as not to hide the value. */
const PADDING_OFFSET = { x: 18, y: 36 }

type ValueEdit = ReturnType<typeof useCanvasInput>['autoLayoutValueEdit']['value']

/** Types a padding or the gap of an auto layout frame, over the space it sets. */
const { edit, canvas } = defineProps<{ edit: ValueEdit; canvas: HTMLElement | null }>()
const emit = defineEmits<{ update: [value: number]; commit: [value: number]; cancel: [] }>()

const PADDING_ICONS = {
  paddingTop: IconTop,
  paddingRight: IconRight,
  paddingBottom: IconBottom,
  paddingLeft: IconLeft
}

const store = useEditorStore()
const anchor = computed(() =>
  edit ? autoLayoutValueAnchor(store, edit.nodeId, edit.field, edit.gap) : null
)
const icon = computed(() => {
  if (!edit) return undefined
  if (edit.field !== 'itemSpacing') return PADDING_ICONS[edit.field]
  const isColumn = store.graph.getNode(edit.nodeId)?.layoutMode === 'VERTICAL'
  return isColumn ? IconGapDown : IconGapAcross
})

/** Leaving the field keeps what it holds. */
function editing(isEditing: boolean) {
  if (!isEditing && edit) emit('commit', edit.value)
}
</script>

<template>
  <CanvasField
    data-test-id="auto-layout-value-editor"
    :class="['z-50 w-20 p-1', floatingSurface, motionStyles.floating]"
    :canvas
    :anchor
    :above="PADDING_OFFSET.y"
    :align-offset="PADDING_OFFSET.x"
    @keydown.escape.prevent="emit('cancel')"
  >
    <NumberField
      v-if="edit"
      data-test-id="auto-layout-value-input"
      :model-value="edit.value"
      :min="0"
      :step="1"
      @update:model-value="(value) => emit('update', value)"
      @commit="(value: number) => emit('commit', value)"
      @editing-change="editing"
    >
      <template #icon><component :is="icon" class="size-3.5" /></template>
    </NumberField>
  </CanvasField>
</template>
