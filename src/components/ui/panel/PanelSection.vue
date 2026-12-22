<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { getCurrentInstance, type VNode } from 'vue'

import {
  PropertySectionActions,
  PropertySectionContent,
  PropertySectionEmptyAction,
  PropertySectionHeader,
  PropertySectionRoot,
  PropertySectionTitle
} from '@kalka/vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import theme from '@/theme/panel/section'

/** A titled group of properties in the side panel. */
const {
  defaultOpen = true,
  class: className,
  open,
  ui
} = defineProps<
  Restyled<typeof theme> & {
    label: string
    /** Nothing to show yet: the section is its label and its `emptyAction` only. */
    empty?: boolean
    /** Bound with `v-model:open` to control folding; left unbound, the section folds itself. */
    open?: boolean
    defaultOpen?: boolean
  }
>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const slots = defineSlots<{ default(): VNode[]; emptyAction?(): VNode[]; actions?(): VNode[] }>()
const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)

/**
 * Whether the owner passed `open` at all. A boolean prop reads `false` when left out, so the
 * props alone cannot tell an uncontrolled section from one held closed.
 */
const vnodeProps = getCurrentInstance()?.vnode.props
const controlled = vnodeProps ? Object.hasOwn(vnodeProps, 'open') : false
</script>

<template>
  <PropertySectionRoot
    v-bind="controlled ? { open } : {}"
    as="section"
    :aria-label="label"
    :class="classes.root"
    :default-open="defaultOpen"
    :empty="empty"
    @update:open="emit('update:open', $event)"
  >
    <PropertySectionHeader :class="classes.header">
      <PropertySectionTitle :class="classes.title">
        <span aria-level="3" role="heading">{{ label }}</span>
      </PropertySectionTitle>
      <PropertySectionActions v-if="slots.actions" :class="classes.actions">
        <slot name="actions" />
      </PropertySectionActions>
    </PropertySectionHeader>
    <PropertySectionContent :class="classes.body">
      <slot />
      <PropertySectionEmptyAction v-if="slots.emptyAction" as-child>
        <slot name="emptyAction" />
      </PropertySectionEmptyAction>
    </PropertySectionContent>
  </PropertySectionRoot>
</template>
