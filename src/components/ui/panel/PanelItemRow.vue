<script setup lang="ts">
import { tv } from 'tailwind-variants'
import type { VNode } from 'vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import theme from '@/theme/panel/item-row'

/** One entry of a list in the properties panel: a fill, a stroke, an effect, an export. */
const { class: className, ui } = defineProps<Restyled<typeof theme>>()
defineSlots<{
  default(): VNode[]
  /** A second line across the whole row, such as a fill's opacity and blend. */
  details?(): VNode[]
  /** Buttons at the row's end; `removeClass` styles its remove button like every other row's. */
  rail?(props: { removeClass: string }): VNode[]
}>()
const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <div data-slot="item-row" :class="classes.root">
    <div data-slot="content" :class="classes.content"><slot /></div>
    <div v-if="$slots.rail" data-slot="rail" :class="classes.rail">
      <slot name="rail" :remove-class="classes.remove" />
    </div>
    <div v-if="$slots.details" data-slot="details" :class="classes.details">
      <slot name="details" />
    </div>
  </div>
</template>
