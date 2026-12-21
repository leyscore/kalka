<script setup lang="ts">
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'

import theme from '@/theme/toggle/checkbox'

type Checked = boolean | 'indeterminate'
/** A checkbox is named either by `ariaLabel` or by visible text it points at, never both. */
type Naming =
  | { ariaLabel: string; ariaLabelledby?: never }
  | { ariaLabel?: never; ariaLabelledby: string }

const {
  modelValue = false,
  disabled = false,
  ariaLabel,
  ariaLabelledby,
  ariaDescribedby
} = defineProps<{ modelValue?: Checked; disabled?: boolean; ariaDescribedby?: string } & Naming>()
const emit = defineEmits<{ 'update:modelValue': [ticked: boolean] }>()

const classes = tv(theme)()
/** Reka reports a mixed box clicked as `true`; anything else that is not `true` means unticked. */
const toggle = (next: Checked) => emit('update:modelValue', next === true)
</script>

<template>
  <CheckboxRoot
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :aria-labelledby="ariaLabelledby"
    :aria-describedby="ariaDescribedby"
    :class="classes.box()"
    @update:model-value="toggle"
  >
    <CheckboxIndicator :class="classes.mark()">
      <icon-hugeicons-minus v-if="modelValue === 'indeterminate'" :class="classes.glyph()" />
      <icon-hugeicons-check v-else :class="classes.glyph()" />
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
