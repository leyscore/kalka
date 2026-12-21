<script setup lang="ts" generic="K extends PropertyListKey">
import { Primitive } from 'reka-ui'
import { mergeProps } from 'vue'

import { usePropertyListButton } from '#vue/primitives/PropertyList/context'

import type { PropertyListKey, PropertyListPartProps } from './types'

const {
  propKey,
  index,
  as = 'button',
  asChild = false,
  disabled = false
} = defineProps<PropertyListPartProps<K> & { index: number }>()
const emit = defineEmits<{ remove: [index: number] }>()
defineOptions({ inheritAttrs: false })

const { button } = usePropertyListButton(
  'remove',
  () => ({ propKey, as, asChild, disabled }),
  (list) => {
    emit('remove', index)
    list.actions.remove(index)
  }
)
</script>

<template>
  <Primitive v-bind="mergeProps($attrs, button)"><slot /></Primitive>
</template>
