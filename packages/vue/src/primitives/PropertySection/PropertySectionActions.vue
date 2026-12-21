<script setup lang="ts">
import { Primitive } from 'reka-ui'

import { usePropertySectionPart } from '#vue/primitives/PropertySection/context'
import type { PropertySectionPartProps } from '#vue/primitives/PropertySection/types'

const { as = 'div', asChild = false } = defineProps<PropertySectionPartProps>()
defineOptions({ inheritAttrs: false })

const { attrs, slotProps } = usePropertySectionPart('actions', () => ({ as, asChild }))
</script>

<template>
  <Primitive v-bind="{ ...$attrs, ...attrs }">
    <slot v-bind="slotProps" />
  </Primitive>
</template>
