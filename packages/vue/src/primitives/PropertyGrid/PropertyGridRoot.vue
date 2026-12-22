<script setup lang="ts">
import type {
  PropertyGridRootProps,
  PropertyGridRootSlots
} from '#vue/primitives/PropertyGrid/types'

const slots = defineSlots<PropertyGridRootSlots>()
const { columns = 1, distribution = 'equal' } = defineProps<PropertyGridRootProps>()
defineOptions({ inheritAttrs: false })
</script>

<template>
  <div
    v-bind="{ ...$attrs, 'data-columns': columns, 'data-distribution': distribution }"
    data-property-grid
    data-slot="root"
  >
    <div data-slot="fields"><slot /></div>
    <div v-if="slots.actions" data-slot="actions"><slot name="actions" /></div>
  </div>
</template>
