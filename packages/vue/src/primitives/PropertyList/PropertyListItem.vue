<script setup lang="ts" generic="K extends PropertyListKey">
import { Primitive, type PrimitiveProps } from 'reka-ui'
import { computed, type VNode } from 'vue'

import { presenceAttrs } from '#vue/internal/part-attrs'
import { usePropertyListPart } from '#vue/primitives/PropertyList/context'

import type {
  PropertyListItemActions,
  PropertyListItemFor,
  PropertyListItemSlotProps,
  PropertyListKey,
  PropertyListPatchFor
} from './types'

const {
  propKey,
  index,
  dragging = false,
  disabled = false,
  as = 'div',
  asChild = false
} = defineProps<{
  propKey: K
  index: number
  dragging?: boolean
  disabled?: boolean
  as?: PrimitiveProps['as']
  asChild?: boolean
}>()
const emit = defineEmits<{
  update: [index: number, item: PropertyListItemFor<K>]
  patch: [index: number, changes: PropertyListPatchFor<K>]
  remove: [index: number]
  toggleVisibility: [index: number]
}>()
defineSlots<{ default(row: PropertyListItemSlotProps<K>): VNode[] }>()
defineOptions({ inheritAttrs: false })

const list = usePropertyListPart(propKey)
const locked = computed(() => disabled || list.disabled.value)

// Each edit is reported by the row, then by the list.
const actions: PropertyListItemActions<K> = {
  update(next) {
    if (locked.value) return
    emit('update', index, next)
    list.actions.update(index, next)
  },
  patch(changes) {
    if (locked.value) return
    emit('patch', index, changes)
    list.actions.patch(index, changes)
  },
  remove() {
    if (locked.value) return
    emit('remove', index)
    list.actions.remove(index)
  },
  toggleVisibility() {
    if (locked.value) return
    emit('toggleVisibility', index)
    list.actions.toggleVisibility(index)
  }
}

const row = computed<PropertyListItemSlotProps<K>>(() => {
  const item = list.items.value[index]
  return {
    item,
    index,
    hidden: item?.visible === false,
    dragging,
    disabled: locked.value,
    actions
  }
})
const stateAttrs = computed(() => {
  const { hidden, disabled: isDisabled } = row.value
  return presenceAttrs({ hidden, dragging, disabled: isDisabled })
})
</script>

<template>
  <Primitive v-bind="{ ...$attrs, ...stateAttrs, as, asChild }" data-slot="item">
    <slot v-bind="row" />
  </Primitive>
</template>
