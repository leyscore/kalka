<script setup lang="ts">
import { ComboboxRoot } from 'reka-ui'

import { useBindableValue } from '#vue/primitives/BindableValue/context'

const { open, variable, slotProps, actions } = useBindableValue()

/** The list's options are variables, or anything else that carries the id of one. */
function choose(option: unknown) {
  const id = option instanceof Object && 'id' in option ? option.id : undefined
  if (typeof id === 'string') actions.bind(id)
}

function setOpen(next: boolean) {
  if (next) actions.openPicker()
  else actions.closePicker()
}
</script>

<template>
  <!-- The provider filters the list, so the combobox shows all it is given. -->
  <ComboboxRoot
    ignore-filter
    :open="open"
    :model-value="variable"
    @update:open="setOpen"
    @update:model-value="choose"
  >
    <slot v-bind="slotProps" />
  </ComboboxRoot>
</template>
