<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { normalizeClass, type HTMLAttributes } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/button/icon-button'
import type { ControlSize } from '@/theme/control'

/** A square button holding only an icon; its label is both its accessible name and its tooltip. */
defineOptions({ inheritAttrs: false })
const {
  active = false,
  disabled = false,
  side = 'top',
  size = 'xs',
  type = 'button',
  class: className,
  label
} = defineProps<{
  label: string
  /** A toggle that is on: announced as pressed and drawn highlighted. */
  active?: boolean
  disabled?: boolean
  side?: 'top' | 'bottom' | 'left' | 'right'
  size?: ControlSize
  type?: 'button' | 'submit' | 'reset'
  class?: HTMLAttributes['class']
}>()

const iconButton = tv(theme)
</script>

<template>
  <Tip as-child :label="label" :side="side" :disabled="disabled">
    <button
      v-bind="$attrs"
      data-slot="icon-button"
      :type="type"
      :disabled="disabled"
      :aria-label="label"
      :aria-pressed="active ? 'true' : undefined"
      :data-state="active ? 'on' : 'off'"
      :class="
        iconButton({
          size: size,
          active: active,
          disabled: disabled,
          class: normalizeClass(className)
        })
      "
    >
      <slot />
    </button>
  </Tip>
</template>
