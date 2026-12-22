<script setup lang="ts">
import { ProgressIndicator, ProgressRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import theme from '@/theme/feedback/progress'

import { progressPercent, type ProgressAmount } from './progress'

/** How far a piece of work has come, as a bar with its measurement under it. */
const {
  tone = 'accent',
  amount,
  ariaLabel,
  class: className,
  label,
  ui
} = defineProps<
  Restyled<typeof theme> & {
    /** Leave out `value` or `max` for work that cannot be measured: the bar then pulses. */
    amount: ProgressAmount
    /** The measurement under the bar, formatted by whoever does the work. */
    label?: string
    /** The bar's accessible name, `label` when left out. */
    ariaLabel?: string
    tone?: keyof (typeof theme)['variants']['tone']
  }
>()
const progress = tv(theme)
const classes = useSlotClasses(
  () => progress({ tone: tone }),
  () => ui,
  () => ({ slot: 'root', class: className })
)
const percent = computed(() => progressPercent(amount))
const fillWidth = computed(() => (percent.value === null ? undefined : `${percent.value}%`))
</script>

<template>
  <div data-slot="progress" :class="classes.root">
    <ProgressRoot
      :model-value="percent"
      :max="100"
      :aria-label="ariaLabel ?? label"
      :class="classes.track"
    >
      <ProgressIndicator
        data-slot="progress-fill"
        :class="classes.fill"
        :style="{ width: fillWidth }"
      />
    </ProgressRoot>
    <p v-if="label" data-slot="progress-label" :class="classes.label">{{ label }}</p>
  </div>
</template>
