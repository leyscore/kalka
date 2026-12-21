<script lang="ts">
import type { PrimitiveProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import type { BindingState } from '@kalka/vue'

import type { BindingFieldUI } from './ui'

export interface BindingTriggerProps extends PrimitiveProps {
  /** The accessible name, such as "Bind to variable". */
  label: string
  state?: BindingState
  /** Its picker is open. */
  open?: boolean
  disabled?: boolean
  derived?: boolean
  class?: HTMLAttributes['class']
  ui?: BindingFieldUI
}
</script>

<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { computed, normalizeClass } from 'vue'

import { useBindingFieldUI } from './ui'

/** The diamond beside a field that binds it to a variable, filled once it is bound. */
defineOptions({ inheritAttrs: false })
const {
  as = 'button',
  asChild = false,
  derived = false,
  disabled = false,
  open = false,
  state = 'unbound',
  class: className,
  label,
  ui
} = defineProps<BindingTriggerProps>()
const classes = computed(() =>
  useBindingFieldUI(
    { state: state, open: open, disabled: disabled, derived: derived },
    { ...ui, trigger: [ui?.trigger, normalizeClass(className)].join(' ') }
  )
)
/** Only a real button takes `type` and `disabled`; another element is disabled by ARIA alone. */
const nativeButton = computed(() => !asChild && as === 'button')
</script>

<template>
  <Primitive
    v-bind="$attrs"
    :as="as"
    :as-child="asChild"
    data-slot="trigger"
    :type="nativeButton ? 'button' : undefined"
    :disabled="nativeButton ? disabled : undefined"
    :aria-label="label"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-state="state"
    :data-open="open ? '' : undefined"
    :data-disabled="disabled ? '' : undefined"
    :data-derived="derived ? '' : undefined"
    :class="classes.trigger"
  >
    <slot>
      <icon-hugeicons-diamond v-if="state === 'bound'" class="size-3" />
      <icon-hugeicons-diamond-plus v-else class="size-3" />
    </slot>
  </Primitive>
</template>
