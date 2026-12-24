<script setup lang="ts" generic="K extends PropertyListKey">
import { computed } from 'vue'

import { providePropertyList } from '#vue/primitives/PropertyList/context'

import type {
  PropertyListActions,
  PropertyListContext,
  PropertyListEvents,
  PropertyListKey,
  PropertyListRootProps,
  PropertyListRootSlots
} from './types'

const { propKey, items, mixed, disabled, getKey } = defineProps<PropertyListRootProps<K>>()
const emit = defineEmits<PropertyListEvents<K>>()
defineSlots<PropertyListRootSlots<K>>()

/** An edit that is ignored while the list is disabled. */
const guarded =
  <Args extends unknown[]>(edit: (...args: Args) => void) =>
  (...args: Args) => {
    if (!disabled) edit(...args)
  }

const actions: PropertyListActions<K> = {
  add: guarded((item) => emit('add', item)),
  remove: guarded((index) => emit('remove', index)),
  update: guarded((index, item) => emit('update', index, item)),
  patch: guarded((index, changes) => emit('patch', index, changes)),
  toggleVisibility: guarded((index) => emit('toggleVisibility', index)),
  reorder: guarded((from, to) => emit('reorder', from, to))
}
const keyOf: PropertyListContext<K>['keyOf'] = (item, index) => getKey?.(item, index) ?? index

providePropertyList({
  propKey,
  items: computed(() => items),
  isMixed: computed(() => mixed),
  disabled: computed(() => disabled),
  keyOf,
  actions
})
</script>

<template>
  <slot v-bind="{ items, isMixed: mixed, disabled, keyOf, actions }" />
</template>
