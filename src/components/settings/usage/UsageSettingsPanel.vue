<script setup lang="ts">
import { computed } from 'vue'

import { useDiagnosticsMessages } from '@kalka/vue'

import {
  ALL_USED,
  USAGE_PERIODS,
  useUsageSettings,
  type UsagePeriod
} from '@/app/usage/settings/use'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { usagePage } from '@/theme/settings/usage'

import UsageChart from './UsageChart.vue'
import UsageTable from './UsageTable.vue'
import UsageTotals from './UsageTotals.vue'

/** What the AI used on this device: the totals, each day, then who used it. */
const t = useDiagnosticsMessages()
const {
  byConversation,
  byDay,
  byModel,
  enabled,
  file,
  files,
  model,
  models,
  paid,
  period,
  totals
} = useUsageSettings()
const ui = usagePage()

/** Enough to see where it went; the rest are crumbs. */
const LONGEST_LIST = 10

const periods = computed(() => {
  const names: Record<UsagePeriod, string> = {
    1: t.value.usageToday,
    7: t.value.usageWeek,
    30: t.value.usageMonth
  }
  return USAGE_PERIODS.map((value) => ({ value, label: names[value] }))
})
const chosenPeriod = computed({
  get: (): string => period.value,
  set: (picked) => {
    period.value = USAGE_PERIODS.find((value) => value === picked) ?? period.value
  }
})
const modelRows = computed(() =>
  byModel.value.map(({ provider, subscription, ...row }) => ({
    ...row,
    hint: subscription ? t.value.usageSubscription : t.value.usageAPIKey({ provider })
  }))
)
const conversationRows = computed(() =>
  byConversation.value.slice(0, LONGEST_LIST).map(({ file: from, title: named, ...row }) => ({
    ...row,
    name: named ?? t.value.usageDeleted,
    hint: from ?? undefined
  }))
)
</script>

<template>
  <div :class="ui.root()" data-test-id="settings-usage-panel">
    <p v-if="!enabled" :class="ui.note()">{{ t.usageOff }}</p>
    <template v-else>
      <div :class="ui.filters()">
        <SegmentedControl v-model="chosenPeriod" :label="t.usagePeriod" :options="periods" />
        <div :class="ui.choices()">
          <AppSelect
            v-if="files.length > 1"
            v-model="file"
            :label="t.usageAllFiles"
            :options="[{ value: ALL_USED, label: t.usageAllFiles }, ...files]"
          />
          <AppSelect
            v-if="models.length > 1"
            v-model="model"
            :label="t.usageAllModels"
            :options="[{ value: ALL_USED, label: t.usageAllModels }, ...models]"
          />
        </div>
      </div>
      <div :class="ui.panel()">
        <UsageTotals :totals="totals" :paid="paid" />
        <UsageChart v-if="period !== '1'" :days="byDay" />
      </div>
      <p v-if="modelRows.length === 0" :class="ui.note()">{{ t.usageNoData }}</p>
      <template v-else>
        <section :class="ui.part()">
          <h2 :class="ui.heading()">{{ t.usageByModel }}</h2>
          <UsageTable :subject="t.usageModel" :rows="modelRows" />
        </section>
        <section v-if="conversationRows.length" :class="ui.part()">
          <h2 :class="ui.heading()">{{ t.usageByConversation }}</h2>
          <UsageTable :subject="t.usageConversation" :rows="conversationRows" />
        </section>
      </template>
    </template>
  </div>
</template>
