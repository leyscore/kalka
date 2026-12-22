<script setup lang="ts">
import { Primitive, type PrimitiveProps } from 'reka-ui'
import { computed, normalizeClass } from 'vue'

import type { Restyled } from '@/components/ui/styles'
import type { BindingFieldTheme } from '@/theme/binding/field'

import { bindingData, useBindingFieldUI, type BindingLook } from './ui'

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
} = defineProps<
  BindingLook &
    PrimitiveProps &
    Restyled<BindingFieldTheme> & {
      /** The accessible name, such as "Bind to variable". */
      label: string
    }
>()
const look = computed<BindingLook>(() => ({ state, open, derived, disabled }))
const classes = computed(() =>
  useBindingFieldUI(look.value, {
    ...ui,
    trigger: [ui?.trigger, normalizeClass(className)].join(' ')
  })
)
/** Only a real button takes `type` and `disabled`; another element is disabled by ARIA alone. */
const native = computed(() =>
  !asChild && as === 'button' ? { type: 'button' as const, disabled } : {}
)
</script>

<template>
  <Primitive
    v-bind="{ ...$attrs, ...native, ...bindingData(look) }"
    :as="as"
    :as-child="asChild"
    data-slot="trigger"
    :data-state="state"
    :aria-label="label"
    :aria-disabled="disabled ? 'true' : undefined"
    :class="classes.trigger"
  >
    <slot>
      <icon-hugeicons-diamond v-if="state === 'bound'" class="size-3" />
      <icon-hugeicons-diamond-plus v-else class="size-3" />
    </slot>
  </Primitive>
</template>
