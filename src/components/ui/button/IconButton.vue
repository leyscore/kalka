<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, normalizeClass, type HTMLAttributes } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/button/icon-button'
import type { ControlSize } from '@/theme/control'

/** A square button holding only an icon; its label is both its accessible name and its tooltip. */
defineOptions({ inheritAttrs: false })
const {
  type = 'button',
  size = 'xs',
  active = false,
  disabled = false,
  class: className
} = defineProps<{
  label: string
  /** Where the tooltip opens. */
  side?: 'top' | 'bottom' | 'left' | 'right'
  type?: 'button' | 'submit' | 'reset'
  size?: ControlSize
  disabled?: boolean
  /** A toggle that is on: announced as pressed and drawn highlighted. */
  active?: boolean
  class?: HTMLAttributes['class']
}>()

const iconButton = tv(theme)
const look = computed(() =>
  iconButton({ size, active, disabled, class: normalizeClass(className) })
)
</script>

<template>
  <Tip as-child :label="label" :disabled="disabled" :side="side">
    <button
      v-bind="$attrs"
      :type="type"
      data-slot="icon-button"
      :data-state="active ? 'on' : 'off'"
      :aria-pressed="active ? 'true' : undefined"
      :aria-label="label"
      :disabled="disabled"
      :class="look"
    >
      <slot />
    </button>
  </Tip>
</template>
