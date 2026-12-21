<script setup lang="ts" generic="K extends PropertyListKey">
import { Primitive } from 'reka-ui'
import { mergeProps } from 'vue'

import { usePropertyListButton } from '#vue/primitives/PropertyList/context'

import type { PropertyListItemFor, PropertyListKey, PropertyListPartProps } from './types'

const {
  propKey,
  item,
  as = 'button',
  asChild = false,
  disabled = false
} = defineProps<PropertyListPartProps<K> & { item: PropertyListItemFor<K> }>()
const emit = defineEmits<{ add: [item: PropertyListItemFor<K>] }>()
defineOptions({ inheritAttrs: false })

const { button } = usePropertyListButton(
  'add',
  () => ({ propKey, as, asChild, disabled }),
  (list) => {
    emit('add', item)
    list.actions.add(item)
  }
)
</script>

<template>
  <Primitive v-bind="mergeProps($attrs, button)"><slot /></Primitive>
</template>
