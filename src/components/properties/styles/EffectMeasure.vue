<script lang="ts">
import type { Effect } from '@kalka/scene-graph'

/** One number of an effect, and what setting it changes in the effect. */
export interface Measure {
  icon?: string
  suffix?: string
  label: string
  property: string
  value: number
  min?: number
  max?: number
  changes: (value: number) => Partial<Effect>
}
</script>

<script setup lang="ts">
import NumberField from '@/components/inputs/NumberField.vue'

const { measure } = defineProps<{ measure: Measure }>()
/** `scrub` follows a drag; `change` is the value it, or typing, ends on. */
const emit = defineEmits<{
  scrub: [changes: Partial<Effect>]
  change: [changes: Partial<Effect>]
}>()
</script>

<template>
  <NumberField
    :icon="measure.icon"
    :suffix="measure.suffix"
    :model-value="measure.value"
    :min="measure.min"
    :max="measure.max"
    :aria-label="measure.label"
    :data-property="measure.property"
    @update:model-value="emit('scrub', measure.changes($event))"
    @commit="(value: number) => emit('change', measure.changes(value))"
  />
</template>
