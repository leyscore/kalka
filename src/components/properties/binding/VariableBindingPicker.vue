<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'
import { useBindableValue } from '@kalka/vue'

import {
  VariablePicker,
  type BindingFieldUI,
  type VariablePickerItem
} from '@/components/ui/binding'

/** The variable picker of a field inside `BindableValueRoot`, binding the field's targets. */
defineOptions({ inheritAttrs: false })
const { ui, ...texts } = defineProps<{
  triggerLabel: string
  searchPlaceholder: string
  emptyLabel: string
  detachLabel: string
  closeLabel?: string
  /** Offers a new variable with the field's value; left out, none can be made here. */
  createLabel?: string
  createNamePlaceholder?: string
  createSubmitLabel?: string
  createDefaultName?: string
  disabled?: boolean
  derived?: boolean
  ui?: BindingFieldUI
}>()

const { actions, open, provider, state, variable, variables } = useBindableValue<unknown>()

function swatch(id: string): Color | undefined {
  const value = provider.resolve(id)
  return typeof value === 'object' && value !== null && 'r' in value ? (value as Color) : undefined
}

// The list is read again on every scene change, a keystroke included; the items keep their
// identity while they show the same, so the picker and its options do not re-render each time.
const items = computed<VariablePickerItem[]>((shown) => {
  // A color variable's value changes in place; the revision says when to read it again.
  void provider.revision?.value
  const current = variables.value.map((item) => ({
    id: item.id,
    name: item.name,
    collection: provider.collectionName?.(item),
    color: item.type === 'COLOR' ? swatch(item.id) : undefined
  }))
  return shown && isEqual(shown, current) ? shown : current
})
</script>

<template>
  <VariablePicker
    v-bind="{ ...$attrs, ...texts }"
    :ui="ui"
    :open="open"
    :items="items"
    :selected="variable?.id"
    :state="state"
    @update:open="$event ? actions.openPicker() : actions.closePicker()"
    @select="actions.bind"
    @highlight="actions.preview"
    @detach="actions.unbind"
    @create="actions.create"
  />
</template>
