<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { mergeProps } from 'vue'

import { buttonElement } from '#vue/internal/part-attrs'
import { usePropertySectionPart } from '#vue/primitives/PropertySection/context'
import type { PropertySectionPartProps } from '#vue/primitives/PropertySection/types'

const { as = 'button', asChild = false } = defineProps<PropertySectionPartProps>()
const emit = defineEmits<{ activate: [] }>()
defineOptions({ inheritAttrs: false })

const { section, attrs, slotProps } = usePropertySectionPart('empty-action', () =>
  buttonElement({ as, asChild })
)
const { empty } = section

function activate() {
  if (section.disabled.value) return
  section.actions.open()
  emit('activate')
}
</script>

<template>
  <Primitive v-if="empty" v-bind="mergeProps($attrs, attrs, { onClick: activate })">
    <slot v-bind="slotProps" />
  </Primitive>
</template>
