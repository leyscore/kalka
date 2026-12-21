<script setup lang="ts">
import { computed, type HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import {
  appButton,
  type AppButtonColor,
  type AppButtonShape,
  type AppButtonSize,
  type AppButtonVariant
} from '@/theme/button/button'
import { motionStyles } from '@/theme/motion/styles'

const {
  color = 'neutral',
  disabled = false,
  loading = false,
  shape = 'rounded',
  size = 'sm',
  type = 'button',
  variant = 'ghost',
  class: className,
  ui
} = defineProps<{
  color?: AppButtonColor
  variant?: AppButtonVariant
  size?: AppButtonSize
  shape?: AppButtonShape
  disabled?: boolean
  /** Shows a spinner in place of the leading icon and blocks presses until the work ends. */
  loading?: boolean
  type?: 'button' | 'submit' | 'reset'
  class?: HTMLAttributes['class']
  ui?: { base?: string; icon?: string }
}>()

const classes = useSlotClasses(
  () => appButton({ color: color, variant: variant, size: size, shape: shape }),
  () => ui,
  () => ({ slot: 'base', class: className })
)
const blocked = computed(() => disabled || loading)
</script>

<template>
  <button
    data-slot="button"
    :type="type"
    :disabled="blocked"
    :aria-disabled="blocked ? 'true' : undefined"
    :aria-busy="loading ? 'true' : undefined"
    :class="classes.base"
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
