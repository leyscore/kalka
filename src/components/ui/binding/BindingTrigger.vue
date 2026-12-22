<script lang="ts">
import type { PrimitiveProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import type { BindingFieldState, BindingFieldUI } from './ui'

export interface BindingTriggerProps extends PrimitiveProps, BindingFieldState {
  /** The accessible name, such as "Bind to variable". */
  label: string
  class?: HTMLAttributes['class']
  ui?: BindingFieldUI
}
</script>

<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { computed } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'

import { bindingField } from './ui'

/** The diamond beside a field that binds it to a variable, filled once it is bound. */
defineOptions({ inheritAttrs: false })
const {
  as = 'button',
  asChild = false,
  class: className,
  derived = false,
  disabled = false,
  label,
  open = false,
  state = 'unbound',
  ui
} = defineProps<BindingTriggerProps>()
const classes = useSlotClasses(
  () => bindingField({ state, open, disabled, derived }),
  () => ui,
  () => ({ slot: 'trigger', class: className })
)
/** Only a real button takes `type` and `disabled`; another element is disabled by ARIA alone. */
const buttonAttributes = computed(() =>
  as === 'button' && !asChild ? { type: 'button', disabled } : {}
)
</script>

<template>
  <Primitive
    v-bind="{ ...$attrs, ...buttonAttributes }"
    :as="as"
    :as-child="asChild"
    data-slot="trigger"
    :class="classes.trigger"
    :aria-label="label"
    :aria-disabled="disabled || undefined"
    :data-state="state"
    :data-open="open ? '' : undefined"
    :data-disabled="disabled ? '' : undefined"
    :data-derived="derived ? '' : undefined"
  >
    <slot>
      <icon-hugeicons-diamond v-if="state === 'bound'" class="size-3" />
      <icon-hugeicons-diamond-plus v-else class="size-3" />
    </slot>
  </Primitive>
</template>
