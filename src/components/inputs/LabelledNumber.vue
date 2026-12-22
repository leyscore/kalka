<script setup lang="ts">
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

import NumberField, { type NumberFieldProps } from './NumberField.vue'

/** A number under its own name, which screen readers also give the field. */
defineOptions({ inheritAttrs: false })
const { label, property, ...number } = defineProps<
  Pick<NumberFieldProps, 'modelValue' | 'min' | 'max' | 'step' | 'sensitivity' | 'suffix'> & {
    label: string
    /** What the tests and the agent find the field by. */
    property?: string
  }
>()
const emit = defineEmits<{
  'update:modelValue': [value: number]
  commit: [value: number, previous: number]
}>()
defineSlots<{ icon?(): unknown }>()
</script>

<template>
  <PanelFieldGroup v-bind="$attrs" :label="label">
    <NumberField
      v-bind="number"
      :aria-label="label"
      :data-property="property"
      @commit="(value, previous) => emit('commit', value, previous)"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <template v-if="$slots.icon" #icon><slot name="icon" /></template>
    </NumberField>
  </PanelFieldGroup>
</template>
