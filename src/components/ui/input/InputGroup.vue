<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/input/input-group'

/**
 * A composer: an optional header and attachment strip, the text control in the default slot, and
 * a toolbar under it with leading tools, a model picker and the send actions.
 */
const props = withDefaults(
  defineProps<{
    size?: keyof (typeof theme)['variants']['size']
    disabled?: boolean
    ui?: ThemeUI<typeof theme>
  }>(),
  { size: 'sm', disabled: false }
)
const group = tv(theme)
const classes = useSlotClasses(
  () => group({ size: props.size, disabled: props.disabled }),
  () => props.ui
)
</script>

<template>
  <div
    data-slot="input-group"
    :data-size="props.size"
    :data-disabled="props.disabled || undefined"
    :class="classes.root"
  >
    <div v-if="$slots.header" data-slot="input-group-header" :class="classes.header">
      <slot name="header" />
    </div>
    <div v-if="$slots.attachment" data-slot="input-group-attachment" :class="classes.attachment">
      <slot name="attachment" />
    </div>
    <div data-slot="input-group-control" :class="classes.control"><slot /></div>
    <div data-slot="input-group-toolbar" :class="classes.toolbar">
      <slot name="leading" />
      <div data-slot="input-group-model" :class="classes.model"><slot name="model" /></div>
      <div data-slot="input-group-actions" :class="classes.actions"><slot name="actions" /></div>
    </div>
  </div>
</template>
