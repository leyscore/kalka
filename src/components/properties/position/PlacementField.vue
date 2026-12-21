<script setup lang="ts">
import type { MixedValue } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

type Placement = 'x' | 'y' | 'width' | 'height' | 'rotation'

/** The edits of a field, as `PositionControlsRoot` gives them. */
interface PlacementEdits {
  updateProp(field: Placement, value: number): void
  commitProp(field: Placement, value: number, previous: number): void
  cancelProp(field: Placement): void
}

/**
 * Where a layer is, its size or its angle. A component of its own so that dragging a layer
 * redraws only the fields whose number moves.
 */
const { edits, field, label, value } = defineProps<{
  field: Placement
  label: string
  value: MixedValue<number>
  edits: PlacementEdits
}>()

const SHAPE: Record<Placement, { icon?: string; suffix?: string; min?: number; max?: number }> = {
  x: { icon: 'X' },
  y: { icon: 'Y' },
  width: { icon: 'W', min: 1 },
  height: { icon: 'H', min: 1 },
  rotation: { suffix: '°', min: -360, max: 360 }
}
</script>

<template>
  <Tip :label="label">
    <NumberField
      v-bind="SHAPE[field]"
      :data-property="field"
      :aria-label="label"
      :model-value="value"
      @update:model-value="edits.updateProp(field, $event)"
      @commit="(next, previous) => edits.commitProp(field, next, previous)"
      @cancel="edits.cancelProp(field)"
    >
      <template v-if="field === 'rotation'" #icon>
        <icon-hugeicons-rotate-cw class="size-3" />
      </template>
    </NumberField>
  </Tip>
</template>
