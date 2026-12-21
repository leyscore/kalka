<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { normalizeClass, type HTMLAttributes } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/button/icon-button'
import type { ControlSize } from '@/theme/control'

/** A square button holding only an icon; its label is both its accessible name and its tooltip. */
defineOptions({ inheritAttrs: false })
const props = withDefaults(
  defineProps<{
    label: string
    /** A toggle that is on: announced as pressed and drawn highlighted. */
    active?: boolean
    disabled?: boolean
    side?: 'top' | 'bottom' | 'left' | 'right'
    size?: ControlSize
    type?: 'button' | 'submit' | 'reset'
    class?: HTMLAttributes['class']
  }>(),
  { active: false, disabled: false, side: 'top', size: 'xs', type: 'button' }
)

const iconButton = tv(theme)
</script>

<template>
  <Tip as-child :label="props.label" :side="props.side" :disabled="props.disabled">
    <button
      v-bind="$attrs"
      data-slot="icon-button"
      :type="props.type"
      :disabled="props.disabled"
      :aria-label="props.label"
      :aria-pressed="props.active ? 'true' : undefined"
      :data-state="props.active ? 'on' : 'off'"
      :class="
        iconButton({
          size: props.size,
          active: props.active,
          disabled: props.disabled,
          class: normalizeClass(props.class)
        })
      "
    >
      <slot />
    </button>
  </Tip>
</template>
