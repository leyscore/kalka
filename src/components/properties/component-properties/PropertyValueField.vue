<script setup lang="ts">
import type { ComponentPropertyType } from '@kalka/scene-graph'

import DraftField from '@/components/properties/fields/DraftField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** The default of a property, in the control its kind calls for. */
const { choices, disabled, kind, label, value } = defineProps<{
  kind: ComponentPropertyType
  label: string
  value: string
  /** What the select offers; text and switch properties leave it empty. */
  choices: { value: string; label: string; disabled?: boolean }[]
  disabled?: boolean
}>()
const emit = defineEmits<{ update: [value: string] }>()

function acceptText(text: string) {
  if (!disabled && text !== value) emit('update', text)
  return true
}
</script>

<template>
  <DraftField
    v-if="kind === 'TEXT'"
    :value="value"
    :label="label"
    :disabled="disabled"
    :accept="acceptText"
  />
  <AppSwitch
    v-else-if="kind === 'BOOLEAN'"
    :disabled="disabled"
    :label="label"
    :model-value="value === 'true'"
    @update:model-value="(on) => emit('update', String(on))"
  />
  <AppSelect
    v-else
    :disabled="disabled"
    :label="label"
    :options="choices"
    :model-value="value"
    class="w-full"
    @update:model-value="(id) => emit('update', id)"
  />
</template>
