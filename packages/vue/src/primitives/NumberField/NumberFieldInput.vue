<script setup lang="ts">
import { computed, type ComponentPublicInstance } from 'vue'

import { useNumberField } from '#vue/primitives/NumberField/context'

defineOptions({ inheritAttrs: false })

const field = useNumberField()
const { actions, disabled, draftValue, editing, stateAttrs } = field

const spinbuttonAttrs = computed(() => {
  const { ariaLabel, isMixed, max, min, numericValue } = field
  return {
    role: 'spinbutton' as const,
    'aria-label': ariaLabel.value,
    'aria-valuenow': isMixed.value ? undefined : numericValue.value,
    'aria-valuemin': Number.isFinite(min.value) ? min.value : undefined,
    'aria-valuemax': Number.isFinite(max.value) ? max.value : undefined,
    'aria-disabled': disabled.value ? ('true' as const) : undefined
  }
})

/** The root focuses the text field when it opens. */
function hold(element: Element | ComponentPublicInstance | null) {
  field.inputRef.value = element instanceof HTMLInputElement ? element : null
}
</script>

<template>
  <input
    v-if="editing"
    :ref="hold"
    v-bind="{ ...$attrs, ...stateAttrs, ...spinbuttonAttrs }"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    data-slot="input"
    :spellcheck="false"
    :value="draftValue"
    :disabled
    @input="actions.input"
    @keydown.stop="actions.keydown"
    @blur="actions.commitEdit"
  />
</template>
