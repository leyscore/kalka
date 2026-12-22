<script setup lang="ts">
import type { VNode } from 'vue'

import type { MixedValue, NumberBindingPath } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'

/**
 * A number of the selection. A single layer's can follow a variable; several layers share a plain
 * field, since each could follow its own.
 */
const { nodeId, path, paths, ...field } = defineProps<{
  /** The selected layer; left out for several. */
  nodeId?: string
  path: NumberBindingPath
  /** Every path the field stands for, such as the four corners of a radius. */
  paths?: readonly NumberBindingPath[]
  label: string
  modelValue: MixedValue<number>
  min?: number
  max?: number
  suffix?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [value: number]
  commit: [value: number, previous: number]
}>()
defineSlots<{ icon(): VNode[] }>()
</script>

<template>
  <VariableNumberField
    v-if="nodeId"
    :node-id="nodeId"
    :binding-path="path"
    :binding-paths="paths"
    :aria-label="field.label"
    :model-value="field.modelValue"
    :min="field.min"
    :max="field.max"
    :suffix="field.suffix"
    @update:model-value="emit('update:modelValue', $event)"
    @commit="(value, previous) => emit('commit', value, previous)"
  >
    <template #icon><slot name="icon" /></template>
  </VariableNumberField>
  <NumberField
    v-else
    :data-property="path"
    :aria-label="field.label"
    :model-value="field.modelValue"
    :min="field.min"
    :max="field.max"
    :suffix="field.suffix"
    @update:model-value="emit('update:modelValue', $event)"
    @commit="(value, previous) => emit('commit', value, previous)"
  >
    <template #icon><slot name="icon" /></template>
  </NumberField>
</template>
