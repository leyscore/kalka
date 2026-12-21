<script setup lang="ts">
import { CollapsibleContent } from 'reka-ui'

import { usePropertySectionPart } from '#vue/primitives/PropertySection/context'
import type { PropertySectionPartProps } from '#vue/primitives/PropertySection/types'

const { as = 'div', asChild = false } = defineProps<PropertySectionPartProps>()
defineOptions({ inheritAttrs: false })

const { attrs, slotProps } = usePropertySectionPart('content', () => ({ as, asChild }))
</script>

<template>
  <CollapsibleContent v-bind="{ ...$attrs, ...attrs }">
    <slot v-bind="slotProps" />
  </CollapsibleContent>
</template>
