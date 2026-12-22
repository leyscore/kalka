<script setup lang="ts">
import NumberField from '@/components/inputs/NumberField.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { colorSlider } from '@/theme/color-picker'

/** A channel's name and number around its slider, which the slot draws with the row's classes. */
const {
  label,
  value,
  max = 100,
  suffix,
  transparency = false
} = defineProps<{
  label: string
  /** The number shown, from 0 to `max`. */
  value: number
  max?: number
  suffix?: string
  /** Puts a checkerboard behind the track, for a channel that lets it show. */
  transparency?: boolean
}>()
const emit = defineEmits<{ change: [value: number] }>()
const classes = useSlotClasses(
  () => colorSlider({ transparency }),
  () => undefined
)
</script>

<template>
  <div :class="classes.row">
    <span :class="classes.name">{{ label }}</span>
    <slot :classes="classes" />
    <NumberField
      :class="classes.number"
      :aria-label="label"
      :model-value="value"
      :min="0"
      :max
      :step="1"
      :suffix
      :ui="{ leading: 'hidden', field: 'pl-1.5', display: 'pl-1.5' }"
      @update:model-value="emit('change', $event)"
    />
  </div>
</template>
