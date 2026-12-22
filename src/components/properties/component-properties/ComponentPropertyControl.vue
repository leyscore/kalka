<script setup lang="ts">
import { computed } from 'vue'

import { MIXED, useI18n, type ComponentPropertyControl } from '@kalka/vue'

import AppPickerField from '@/components/ui/select/AppPickerField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import ComponentPropertyTextField from './ComponentPropertyTextField.vue'

/** Sets one property of an instance, with the control its type calls for. */
const { control } = defineProps<{ control: ComponentPropertyControl }>()
const emit = defineEmits<{
  set: [propertyId: string, value: string]
  text: [propertyId: string, value: string]
  flush: []
}>()
const { common, panels } = useI18n()

/** Stands for instances that disagree in a list of variants. */
const DISAGREE = 'MIXED'
const mixed = computed(() => control.value === MIXED)
const current = computed(() => (control.value === MIXED ? '' : control.value))

/** Every value of a variant, after an entry for instances that disagree. */
const variants = computed(() =>
  mixed.value
    ? [{ value: DISAGREE, label: panels.value.mixed }, ...control.options]
    : control.options
)

/** Components to swap to; as soon as some are preferred, the list is split in two. */
const swaps = computed(() => {
  const split = control.options.some((option) => option.preferred)
  const { allInstances, preferredInstances } = panels.value
  return control.options.map(({ disabled, label, preferred, value }) => {
    const heading = preferred ? preferredInstances : allInstances
    return { disabled, label, value, group: split ? heading : undefined }
  })
})

function set(value: string) {
  if (value !== DISAGREE || control.type !== 'VARIANT') emit('set', control.id, value)
}
</script>

<template>
  <ComponentPropertyTextField
    v-if="control.type === 'TEXT'"
    :data-property="control.id"
    :label="control.name"
    :value="control.value"
    @commit="emit('flush')"
    @update="(text) => emit('text', control.id, text)"
  />
  <div v-else-if="control.type === 'BOOLEAN'" class="flex">
    <AppSwitch
      :data-property="control.id"
      :label="control.name"
      :model-value="current === 'true'"
      :state="mixed ? 'mixed' : 'idle'"
      @update:model-value="(on) => set(String(on))"
    />
  </div>
  <AppPickerField
    v-else-if="control.type === 'INSTANCE_SWAP'"
    :close-label="common.close"
    :data-property="control.id"
    :empty-label="panels.noComponentsFound"
    :items="swaps"
    :label="control.name"
    :model-value="current"
    :placeholder="mixed ? panels.mixed : undefined"
    :search-placeholder="panels.searchInstances"
    @update:model-value="set"
  />
  <AppSelect
    v-else
    :data-property="control.id"
    :label="control.name"
    :model-value="mixed ? DISAGREE : current"
    :options="variants"
    @update:model-value="set"
  />
</template>
