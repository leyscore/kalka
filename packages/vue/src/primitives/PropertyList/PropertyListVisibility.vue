<script setup lang="ts" generic="K extends PropertyListKey">
import { Primitive } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { usePropertyListButton } from '#vue/primitives/PropertyList/context'

import type { PropertyListKey, PropertyListPartProps } from './types'

const {
  propKey,
  index,
  as = 'button',
  asChild = false,
  disabled = false
} = defineProps<PropertyListPartProps<K> & { index: number }>()
const emit = defineEmits<{ toggle: [index: number] }>()
defineOptions({ inheritAttrs: false })

const { list, button } = usePropertyListButton(
  'visibility',
  () => ({ propKey, as, asChild, disabled }),
  ({ actions }) => {
    emit('toggle', index)
    actions.toggleVisibility(index)
  }
)
/** An item without the flag is visible, as is the row of one just removed. */
const visible = computed(() => list.items.value[index]?.visible !== false)
</script>

<template>
  <Primitive
    v-bind="mergeProps($attrs, button)"
    :aria-pressed="visible"
    :data-hidden="visible ? undefined : ''"
  >
    <slot :visible="visible" />
  </Primitive>
</template>
