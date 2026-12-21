<script setup lang="ts">
import { useNumberField } from '#vue/primitives/NumberField/context'
import type { NumberFieldValueSlots } from '#vue/primitives/NumberField/types'

defineOptions({ inheritAttrs: false })
defineSlots<NumberFieldValueSlots>()

const { displayValue, editing, slotProps, stateAttrs } = useNumberField()
</script>

<template>
  <span v-if="!editing" v-bind="{ ...$attrs, ...stateAttrs }" data-slot="value">
    <slot v-bind="slotProps" :value="displayValue">
      {{ slotProps.isMixed ? slotProps.placeholder : displayValue }}
    </slot>
  </span>
</template>
