<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'
import { useBindableValue } from '@kalka/vue'

import {
  VariablePicker,
  type VariablePickerItem,
  type VariablePickerProps
} from '@/components/ui/binding'

/**
 * Reads its choices from the surrounding `BindableValueRoot`, and binds whatever that root targets.
 */
defineOptions({ inheritAttrs: false })
const { ui, ...looks } =
  defineProps<Omit<VariablePickerProps, 'items' | 'selected' | 'side' | 'state'>>()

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
    v-bind="{ ...$attrs, ...looks }"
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
