<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { PanelSectionTheme } from '@/theme/panel/section'

export interface PanelSectionProps {
  label: string
  /** Bound with `v-model:open` to control folding; left unbound, the section folds itself. */
  open?: boolean
  defaultOpen?: boolean
  /** Nothing to show yet: the section is its label and its `emptyAction` only. */
  empty?: boolean
  class?: ClassValue
  ui?: ThemeUI<PanelSectionTheme>
}

export interface PanelSectionSlots {
  default(): VNode[]
  actions?(): VNode[]
  emptyAction?(): VNode[]
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { getCurrentInstance } from 'vue'

import {
  PropertySectionActions,
  PropertySectionContent,
  PropertySectionEmptyAction,
  PropertySectionHeader,
  PropertySectionRoot,
  PropertySectionTitle
} from '@kalka/vue'

import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/panel/section'

/** A titled group of properties in the side panel. */
const props = withDefaults(defineProps<PanelSectionProps>(), { defaultOpen: true, empty: false })
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const slots = defineSlots<PanelSectionSlots>()
const classes = useSlotClasses(tv(theme), () => props.ui, () => ({ slot: 'root', class: props.class }))

/**
 * Whether the owner passed `open` at all. A boolean prop reads `false` when left out, so the
 * props alone cannot tell an uncontrolled section from one held closed.
 */
const vnodeProps = getCurrentInstance()?.vnode.props
const controlled = vnodeProps ? Object.hasOwn(vnodeProps, 'open') : false
</script>

<template>
  <PropertySectionRoot
    as="section"
    v-bind="controlled ? { open: props.open } : {}"
    :default-open="props.defaultOpen"
    :empty="props.empty"
    :aria-label="props.label"
    :class="classes.root"
    @update:open="emit('update:open', $event)"
  >
    <PropertySectionHeader :class="classes.header">
      <PropertySectionTitle :class="classes.title">
        <span role="heading" aria-level="3">{{ props.label }}</span>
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
