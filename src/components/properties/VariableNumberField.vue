<script setup lang="ts">
import { computed, useAttrs } from 'vue'

import { BindableValueRoot, useI18n, useNumberBindingProvider } from '@kalka/vue'
import type { NumberBindingPath } from '@kalka/vue'

import NumberField, { type NumberFieldProps } from '@/components/inputs/NumberField.vue'
import { useVariablePickerTexts } from '@/components/properties/binding/picker-texts'
import VariableBindingPicker from '@/components/properties/binding/VariableBindingPicker.vue'
import { BindingPill, useBindingFieldUI } from '@/components/ui/binding'

type FieldProps = Omit<
  NumberFieldProps,
  'bound' | 'disabled' | 'editPolicy' | 'inheritBinding' | 'ui'
>

/**
 * A layer's number that can follow a variable: the variable's name takes the number's place, and
 * the field's end picks, creates or detaches one.
 */
defineOptions({ inheritAttrs: false })
const { nodeId, bindingPath, bindingPaths, ...field } = defineProps<
  FieldProps & {
    nodeId: string
    bindingPath: NumberBindingPath
    /** Every path the field stands for, such as both paddings of one axis. */
    bindingPaths?: readonly NumberBindingPath[]
  }
>()
const emit = defineEmits<{
  'update:modelValue': [value: number]
  commit: [value: number, previous: number]
  cancel: []
}>()

const { panels } = useI18n()
const attrs = useAttrs()
const provider = useNumberBindingProvider()
const { root: boundRoot } = useBindingFieldUI()

const targets = computed(() => (bindingPaths ?? [bindingPath]).map((path) => ({ nodeId, path })))
const number = computed(() => (typeof field.modelValue === 'number' ? field.modelValue : 0))
const name = computed(() => {
  const given = attrs['aria-label']
  return typeof given === 'string' ? given : (field.label ?? bindingPath)
})

const texts = useVariablePickerTexts((messages) =>
  messages.createNumberVariable({ value: Math.round(number.value) })
)

/** What the variable's pill says on hover: its name and, once resolved, its value. */
function boundTooltip(variable: string, value: unknown) {
  return typeof value === 'number' ? `${variable} · ${value}${field.suffix ?? ''}` : variable
}
</script>

<template>
  <BindableValueRoot
    v-slot="{ bindingId, resolvedValue, state, variable }"
    :provider="provider"
    :targets="targets"
    :value="number"
  >
    <NumberField
      v-bind="{ ...$attrs, ...field }"
      :ui="{ root: boundRoot }"
      :data-property="bindingPath"
      :aria-label="name"
      @update:model-value="emit('update:modelValue', $event)"
      @commit="(value, previous) => emit('commit', value, previous)"
      @cancel="emit('cancel')"
    >
      <template v-if="$slots.icon" #icon><slot name="icon" /></template>
      <template v-if="$slots.display" #display="shown">
        <slot name="display" v-bind="shown" />
      </template>
      <template v-if="state === 'unresolved'" #bound>
        <BindingPill
          unresolved
          :label="variable?.name ?? bindingId ?? panels.unresolvedVariable"
          :tooltip="panels.unresolvedVariable"
        />
      </template>
      <template v-else-if="variable" #bound>
        <BindingPill :label="variable.name" :tooltip="boundTooltip(variable.name, resolvedValue)" />
      </template>
      <template #suffix>
        <span :class="['flex items-center', $slots['after-variable'] ? '' : 'pr-1']">
          <VariableBindingPicker v-bind="texts" />
        </span>
        <slot name="after-variable" />
      </template>
    </NumberField>
  </BindableValueRoot>
</template>
