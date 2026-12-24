<script setup lang="ts">
import { computed } from 'vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import { appButton, type ButtonLook, type ButtonTheme } from '@/theme/button/button'
import { motionStyles } from '@/theme/motion/styles'

/** A button with words, and room for an icon on either side of them. */
const {
  disabled = false,
  loading = false,
  type = 'button',
  class: className,
  color,
  shape,
  size,
  ui,
  variant
} = defineProps<
  ButtonLook &
    Restyled<ButtonTheme> & {
      type?: 'button' | 'submit' | 'reset'
      /** Shows a spinner in place of the leading icon and blocks presses until the work ends. */
      loading?: boolean
      disabled?: boolean
    }
>()

const classes = useSlotClasses(
  () => appButton({ color, shape, size, variant }),
  () => ui,
  () => ({ slot: 'base', class: className })
)
const blocked = computed(() => loading || disabled)
</script>

<template>
  <button
    :type="type"
    data-slot="button"
    :class="classes.base"
    :disabled="blocked"
    :aria-disabled="blocked ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
  >
    <span v-if="loading" data-slot="loading-icon" :class="classes.icon">
      <icon-hugeicons-loading-03 :class="motionStyles.spinner" />
    </span>
    <span v-else-if="$slots.leading" data-slot="leading-icon" :class="classes.icon">
      <slot name="leading" />
    </span>
    <slot />
    <span v-if="$slots.trailing" data-slot="trailing-icon" :class="classes.icon">
      <slot name="trailing" />
    </span>
  </button>
</template>
