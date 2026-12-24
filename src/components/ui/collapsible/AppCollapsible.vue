<script lang="ts">
import type { ThemeUI } from '@/components/ui/styles'

export type AppCollapsibleUI = ThemeUI<CollapsibleTheme>
</script>

<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import type { VNode } from 'vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import { collapsible, type CollapsibleTheme } from '@/theme/collapsible/collapsible'

/** A header that folds what is under it, closed until asked. */
defineOptions({ inheritAttrs: false })
const {
  class: className,
  label,
  ui
} = defineProps<
  Restyled<CollapsibleTheme> & {
    /** Names the toggle; the `label` slot replaces the visible text but not this name. */
    label?: string
  }
>()
defineSlots<{
  label?(): VNode[]
  default?(): VNode[]
  /** Buttons beside the toggle, outside it, so pressing one never folds the section. */
  actions?(): VNode[]
}>()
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
