<script lang="ts">
import type { ClassValue } from 'tailwind-variants'

import type { BindingFieldState, BindingFieldUI } from './ui'

export interface BindingPillProps extends Pick<BindingFieldState, 'disabled' | 'derived'> {
  /** The variable's name, shown in place of the value. */
  label: string
  tooltip?: string
  /** The variable is missing, such as from a library no longer linked: the pill is marked. */
  unresolved?: boolean
  class?: ClassValue
  ui?: BindingFieldUI
}
</script>

<script setup lang="ts">
import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'

import { bindingField } from './ui'

/** Stands in a field for a value taken from a variable. */
defineOptions({ inheritAttrs: false })
const {
  class: className,
  derived = false,
  disabled = false,
  label,
  tooltip,
  ui,
  unresolved = false
} = defineProps<BindingPillProps>()
const classes = useSlotClasses(
  () => bindingField({ state: unresolved ? 'unresolved' : 'bound', disabled, derived }),
  () => ui,
  () => ({ slot: 'pill', class: className })
)
/** A missing variable says why in its name, since the tooltip alone is not announced. */
const missing = computed(() => (unresolved ? compact([label, tooltip]).join(': ') : undefined))
</script>

<template>
  <Tip :label="tooltip" :disabled="!tooltip">
    <span
      v-bind="$attrs"
      data-slot="pill"
      :class="classes.pill"
      :aria-label="missing"
      :data-unresolved="unresolved ? '' : undefined"
      :data-disabled="disabled ? '' : undefined"
      :data-derived="derived ? '' : undefined"
    >
      <span :class="classes.pillLabel">{{ label }}</span>
    </span>
  </Tip>
</template>
