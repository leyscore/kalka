<script lang="ts">
import type { HTMLAttributes } from 'vue'

import type { BindingFieldUI } from './ui'

export interface BindingPillProps {
  /** The variable's name, shown in place of the value. */
  label: string
  tooltip?: string
  /** The variable is missing, such as from a library no longer linked: the pill is marked. */
  unresolved?: boolean
  disabled?: boolean
  /** The value comes from elsewhere, such as an instance's main component. */
  derived?: boolean
  class?: HTMLAttributes['class']
  ui?: BindingFieldUI
}
</script>

<script setup lang="ts">
import { computed, normalizeClass } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'

import { useBindingFieldUI } from './ui'

/** Stands in a field for a value taken from a variable. */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<BindingPillProps>(), {
  unresolved: false,
  disabled: false,
  derived: false
})
const classes = computed(() =>
  useBindingFieldUI(
    {
      state: props.unresolved ? 'unresolved' : 'bound',
      disabled: props.disabled,
      derived: props.derived
    },
    { ...props.ui, pill: [props.ui?.pill, normalizeClass(props.class)].join(' ') }
  )
)
/** A missing variable says why in its name, since the tooltip alone is not announced. */
const missingName = computed(() => {
  if (!props.unresolved) return undefined
  return props.tooltip ? `${props.label}: ${props.tooltip}` : props.label
})
</script>

<template>
  <Tip :label="props.tooltip" :disabled="!props.tooltip">
    <span
      v-bind="$attrs"
      data-slot="pill"
      :data-unresolved="props.unresolved ? '' : undefined"
      :data-disabled="props.disabled ? '' : undefined"
      :data-derived="props.derived ? '' : undefined"
      :aria-label="missingName"
      :class="classes.pill"
    >
      <span :class="classes.pillLabel">{{ props.label }}</span>
    </span>
  </Tip>
</template>
