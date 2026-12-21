<script setup lang="ts">
import { ProgressIndicator, ProgressRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/feedback/progress'

import { progressPercent, type ProgressAmount } from './progress'

const props = withDefaults(
  defineProps<{
    /** Leave out `value` or `max` for work that cannot be measured: the bar then pulses. */
    amount: ProgressAmount
    /** The measurement under the bar, formatted by whoever does the work. */
    label?: string
    /** The bar's accessible name, `label` when left out. */
    ariaLabel?: string
    tone?: keyof (typeof theme)['variants']['tone']
    class?: string
    ui?: ThemeUI<typeof theme>
  }>(),
  { tone: 'accent' }
)
const progress = tv(theme)
const classes = useSlotClasses(
  () => progress({ tone: props.tone }),
  () => props.ui,
  () => ({ slot: 'root', class: props.class })
)
const percent = computed(() => progressPercent(props.amount))
const fillWidth = computed(() =>
  percent.value === null ? undefined : { width: `${percent.value}%` }
)
</script>

<template>
  <div data-slot="progress" :class="classes.root">
    <ProgressRoot
      :model-value="percent"
      :max="100"
      :aria-label="props.ariaLabel ?? props.label"
      :class="classes.track"
    >
      <ProgressIndicator data-slot="progress-fill" :class="classes.fill" :style="fillWidth" />
    </ProgressRoot>
    <p v-if="props.label" data-slot="progress-label" :class="classes.label">{{ props.label }}</p>
  </div>
</template>
