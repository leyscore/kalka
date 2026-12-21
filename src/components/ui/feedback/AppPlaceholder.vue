<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/feedback/placeholder'

/** What an empty list, panel or page shows instead: an icon, a line, and what to do next. */
const props = withDefaults(
  defineProps<{
    label: string
    description?: string
    /** A heading level when the placeholder stands in for a whole page or view. */
    labelAs?: 'p' | 'h1' | 'h2' | 'h3'
    /** Fills and centers in the space it is given. */
    fill?: boolean
    size?: keyof (typeof theme)['variants']['size']
    ui?: ThemeUI<typeof theme>
  }>(),
  { labelAs: 'p', fill: true, size: 'panel' }
)
const placeholder = tv(theme)
const classes = useSlotClasses(
  () => placeholder({ fill: props.fill, size: props.size }),
  () => props.ui
)
</script>

<template>
  <div data-slot="placeholder" :class="classes.root">
    <div data-slot="placeholder-content" :class="classes.content">
      <div v-if="$slots.icon" data-slot="placeholder-icon" aria-hidden="true" :class="classes.icon">
        <slot name="icon" />
      </div>
      <component :is="props.labelAs" data-slot="placeholder-label" :class="classes.label">
        {{ props.label }}
      </component>
      <p v-if="props.description" data-slot="placeholder-description" :class="classes.description">
        {{ props.description }}
      </p>
      <div v-if="$slots.default" data-slot="placeholder-body" :class="classes.body">
        <slot />
      </div>
      <div v-if="$slots.action" data-slot="placeholder-action" :class="classes.action">
        <slot name="action" />
      </div>
    </div>
  </div>
</template>
