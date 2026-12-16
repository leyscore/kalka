<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed } from 'vue'

import { animationSection } from '@/theme/prototype/animation'

/**
 * One setting of a layer animation as a slider: a drag shows its value as it goes and commits
 * once, on release; a double click puts back the preset's own value.
 */
const { label, modelValue, min, max, step, format, resetTo } = defineProps<{
  label: string
  modelValue: number
  min: number
  max: number
  step: number
  /** The value as the row shows it, such as "600 ms". */
  format: (value: number) => string
  /** The value a double click puts back. */
  resetTo: number
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; commit: [value: number] }>()
const ui = animationSection()

const position = computed<number[]>({
  get: () => [modelValue],
  set: ([next]) => {
    if (next !== undefined) emit('update:modelValue', next)
  }
})

function commit(values: number[]) {
  const [value] = values
  if (value !== undefined) emit('commit', value)
}
</script>

<template>
  <div :class="ui.row()">
    <span :class="ui.rowLabel()">{{ label }}</span>
    <SliderRoot
      v-model="position"
      :min="min"
      :max="max"
      :step="step"
      :class="ui.slider()"
      @value-commit="commit"
      @dblclick="emit('commit', resetTo)"
    >
      <SliderTrack :class="ui.track()">
        <SliderRange :class="ui.range()" />
      </SliderTrack>
      <SliderThumb :class="ui.thumb()" :aria-label="label" />
    </SliderRoot>
    <span :class="ui.value()">{{ format(modelValue) }}</span>
  </div>
</template>
