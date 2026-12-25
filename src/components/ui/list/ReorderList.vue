<script setup lang="ts" generic="T extends { id: string }">
import type { ClassValue } from 'tailwind-variants'
import type { ComponentPublicInstance, VNode } from 'vue'

import { useFlatReorderDrag } from '@kalka/vue'

/** Rows that change places by dragging, with a line where the dragged row would land. */
const {
  items,
  movable = () => true,
  rowClass,
  spaced = false
} = defineProps<{
  items: readonly T[]
  /** Rows that keep their place are left out of the order that `move` counts in. */
  movable?: (item: T) => boolean
  rowClass?: ClassValue
  /** Rows with a gap between them show the line in the gap. */
  spaced?: boolean
}>()
const emit = defineEmits<{ move: [id: string, index: number] }>()
defineSlots<{ default(props: { item: T }): VNode[] }>()

const drag = useFlatReorderDrag({
  items: () => items.filter(movable),
  onMove: (id, index) => emit('move', id, index)
})

function register(row: Element | ComponentPublicInstance | null, item: T) {
  if (movable(item)) drag.setupItem(row instanceof HTMLElement ? row : null, () => item)
}

/** Where the line shows on a row, or nothing when the dragged row is elsewhere. */
function landing(id: string): string | undefined {
  if (drag.instructionTargetId.value !== id) return undefined
  if (drag.instruction.value?.operation === 'reorder-before') return spaced ? '-top-0.5' : 'top-0'
  return spaced ? '-bottom-0.5' : 'bottom-0'
}
</script>

<template>
  <div :class="['flex flex-col', spaced && 'gap-1']">
    <div
      v-for="item in items"
      :key="item.id"
      :ref="(row) => register(row, item)"
      :class="['relative', rowClass]"
      :data-dragging="item.id === drag.draggingId.value || undefined"
    >
      <span
        v-if="landing(item.id)"
        :class="[
          'pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent',
          landing(item.id)
        ]"
      />
      <slot :item="item" />
    </div>
  </div>
</template>
