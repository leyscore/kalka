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
const props = withDefaults(defineProps<BindingTriggerProps>(), {
  as: 'button',
  asChild: false,
  state: 'unbound',
  open: false,
  disabled: false,
  derived: false
})
const classes = computed(() =>
  useBindingFieldUI(
    { state: props.state, open: props.open, disabled: props.disabled, derived: props.derived },
    { ...props.ui, trigger: [props.ui?.trigger, normalizeClass(props.class)].join(' ') }
  )
)
/** Only a real button takes `type` and `disabled`; another element is disabled by ARIA alone. */
const nativeButton = computed(() => !props.asChild && props.as === 'button')
</script>

<template>
  <Primitive
    v-bind="$attrs"
    :as="props.as"
    :as-child="props.asChild"
    data-slot="trigger"
    :type="nativeButton ? 'button' : undefined"
    :disabled="nativeButton ? props.disabled : undefined"
    :aria-label="props.label"
    :aria-disabled="props.disabled ? 'true' : undefined"
    :data-state="props.state"
    :data-open="props.open ? '' : undefined"
    :data-disabled="props.disabled ? '' : undefined"
    :data-derived="props.derived ? '' : undefined"
    :class="classes.trigger"
  >
    <slot>
      <icon-hugeicons-diamond v-if="props.state === 'bound'" class="size-3" />
      <icon-hugeicons-diamond-plus v-else class="size-3" />
    </slot>
  </Primitive>
</template>
