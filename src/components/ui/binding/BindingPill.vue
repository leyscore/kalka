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
const {
  derived = false,
  disabled = false,
  unresolved = false,
  class: className,
  label,
  tooltip,
  ui
} = defineProps<BindingPillProps>()
const classes = computed(() =>
  useBindingFieldUI(
    {
      state: unresolved ? 'unresolved' : 'bound',
      disabled: disabled,
      derived: derived
    },
    { ...ui, pill: [ui?.pill, normalizeClass(className)].join(' ') }
  )
)
/** A missing variable says why in its name, since the tooltip alone is not announced. */
const missingName = computed(() => {
  if (!unresolved) return undefined
  return tooltip ? `${label}: ${tooltip}` : label
})
</script>

<template>
  <Tip :label="tooltip" :disabled="!tooltip">
    <span
      v-bind="$attrs"
      data-slot="pill"
      :data-unresolved="unresolved ? '' : undefined"
      :data-disabled="disabled ? '' : undefined"
      :data-derived="derived ? '' : undefined"
      :aria-label="missingName"
      :class="classes.pill"
    >
      <span :class="classes.pillLabel">{{ label }}</span>
    </span>
  </Tip>
</template>
