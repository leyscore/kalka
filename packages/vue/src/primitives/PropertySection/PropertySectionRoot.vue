<script setup lang="ts">
import { CollapsibleRoot } from 'reka-ui'
import { computed, getCurrentInstance, shallowRef } from 'vue'

import { presenceAttrs } from '#vue/internal/part-attrs'
import { providePropertySection } from '#vue/primitives/PropertySection/context'
import type {
  PropertySectionRootProps,
  PropertySectionRootSlots,
  PropertySectionSlotProps,
  PropertySectionStateAttrs
} from '#vue/primitives/PropertySection/types'

const {
  open: openProp,
  defaultOpen = true,
  empty = false,
  disabled = false,
  unmountOnHide = false
} = defineProps<PropertySectionRootProps>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
defineSlots<PropertySectionRootSlots>()
defineOptions({ inheritAttrs: false })

// Vue reads a missing boolean prop as `false`, so whether the owner controls the section shows
// only in what it passed.
const controlled = Object.hasOwn(getCurrentInstance()?.vnode.props ?? {}, 'open')
const ownOpen = shallowRef(defaultOpen)
const isOpen = computed(() => (controlled ? openProp : ownOpen.value))

function setOpen(next: boolean) {
  if (!controlled) ownOpen.value = next
  emit('update:open', next)
}

const actions = {
  open: () => disabled || setOpen(true),
  close: () => disabled || setOpen(false),
  toggle: () => disabled || setOpen(!isOpen.value)
}

const stateAttrs = computed<PropertySectionStateAttrs>(() => ({
  'data-state': isOpen.value ? 'open' : 'closed',
  ...presenceAttrs({ empty, disabled })
}))
const slotProps = computed<PropertySectionSlotProps>(() => ({
  open: isOpen.value,
  empty,
  stateAttrs: stateAttrs.value,
  actions
}))

providePropertySection({
  open: isOpen,
  empty: computed(() => empty),
  disabled: computed(() => disabled),
  stateAttrs,
  slotProps,
  actions
})
</script>

<template>
  <CollapsibleRoot
    v-bind="{ ...$attrs, ...stateAttrs, open: isOpen, disabled, unmountOnHide }"
    @update:open="setOpen"
  >
    <slot v-bind="slotProps" />
  </CollapsibleRoot>
</template>
