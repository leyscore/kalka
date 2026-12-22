<script setup lang="ts">
import { computed, normalizeClass } from 'vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import type { Restyled } from '@/components/ui/styles'
import type { BindingFieldTheme } from '@/theme/binding/field'

import { bindingData, useBindingFieldUI, type BindingLook } from './ui'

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
} = defineProps<
  Pick<BindingLook, 'derived' | 'disabled'> &
    Restyled<BindingFieldTheme> & {
      /** The variable is missing, such as from a library no longer linked: the pill is marked. */
      unresolved?: boolean
      tooltip?: string
      /** The variable's name, shown in place of the value. */
      label: string
    }
>()
const look = computed<BindingLook>(() => ({
  state: unresolved ? 'unresolved' : 'bound',
  derived,
  disabled
}))
const classes = computed(() =>
  useBindingFieldUI(look.value, { ...ui, pill: [ui?.pill, normalizeClass(className)].join(' ') })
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
      v-bind="{ ...$attrs, ...bindingData(look) }"
      data-slot="pill"
      :data-unresolved="unresolved ? '' : undefined"
      :aria-label="missingName"
      :class="classes.pill"
    >
      <span :class="classes.pillLabel">{{ label }}</span>
    </span>
  </Tip>
</template>
