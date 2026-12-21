<script lang="ts">
import type { HTMLAttributes, VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { CollapsibleTheme } from '@/theme/collapsible/collapsible'

export type AppCollapsibleUI = ThemeUI<CollapsibleTheme>

export interface AppCollapsibleProps {
  /** Names the toggle; the `label` slot replaces the visible text but not this name. */
  label?: string
  class?: HTMLAttributes['class']
  ui?: AppCollapsibleUI
}

export interface AppCollapsibleSlots {
  default?(): VNode[]
  label?(): VNode[]
  /** Buttons beside the toggle, outside it, so pressing one never folds the section. */
  actions?(): VNode[]
}
</script>

<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'

import { useSlotClasses } from '@/components/ui/styles'
import { collapsible } from '@/theme/collapsible/collapsible'

defineOptions({ inheritAttrs: false })
const { class: className, label, ui } = defineProps<AppCollapsibleProps>()
defineSlots<AppCollapsibleSlots>()
const open = defineModel<boolean>('open', { default: false })

const classes = useSlotClasses(
  collapsible,
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <CollapsibleRoot v-bind="$attrs" v-model:open="open" data-slot="root" :class="classes.root">
    <div :class="classes.header">
      <CollapsibleTrigger :aria-label="label" data-slot="trigger" :class="classes.trigger">
        <icon-hugeicons-chevron-right data-slot="icon" aria-hidden="true" :class="classes.icon" />
        <span data-slot="label" :class="classes.label">
          <slot name="label">{{ label }}</slot>
        </span>
      </CollapsibleTrigger>
      <div v-if="$slots.actions" data-slot="actions" :class="classes.actions">
        <slot name="actions" />
      </div>
    </div>
    <CollapsibleContent data-slot="content" :class="classes.content">
      <slot />
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
