<script setup lang="ts">
import { computed } from 'vue'

import { useDiagnosticsMessages } from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import { usageChart } from '@/theme/settings/usage'

import { useUsageFormat } from './useUsageFormat'

/** A bar for each day of the period, the busiest one filling the height. */
const { days } = defineProps<{ days: readonly { day: string; tokens: number }[] }>()
const t = useDiagnosticsMessages()
const format = useUsageFormat()
const ui = usageChart()

const most = computed(() => Math.max(0, ...days.map(({ tokens }) => tokens)))
const bars = computed(() =>
  days.map(({ day, tokens }) => ({
    day,
    label: t.value.usageDay({ day: format.day(day), tokens: format.tokens(tokens) }),
    // A day with a little use still shows.
    height: tokens > 0 ? `max(2px, ${(tokens / most.value) * 100}%)` : '0'
  }))
)
</script>

<template>
  <figure :class="ui.root()" data-test-id="settings-usage-chart">
    <figcaption :class="ui.title()">
      {{ t.usagePerDay({ max: format.tokens(most) }) }}
    </figcaption>
    <ol :class="ui.days()">
      <Tip v-for="{ day, height, label } in bars" :key="day" as-child :label="label">
        <li :class="ui.day()" :aria-label="label">
          <span :class="ui.bar()" :style="{ height }" aria-hidden="true" />
        </li>
      </Tip>
    </ol>
    <div :class="ui.ends()" aria-hidden="true">
      <span>{{ t.usageDaysAgo({ count: days.length - 1 }) }}</span>
      <span>{{ t.usageToday }}</span>
    </div>
  </figure>
</template>
