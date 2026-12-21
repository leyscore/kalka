<script setup lang="ts">
import { computed } from 'vue'

import { useDiagnosticsMessages } from '@kalka/vue'

import { useUsageSettings } from '@/app/usage/settings/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

/** What the AI used on this device: four totals, then the requests each model took. */
const messages = useDiagnosticsMessages()
const { summary } = useUsageSettings()

/** Some providers never say how many tokens they counted: a dash, not a zero. */
const tokens = (count: number | null) => count?.toLocaleString() ?? '—'

const totals = computed(() => {
  const used = summary.value
  return [
    { label: messages.value.usageRequests, value: String(used.requests) },
    { label: messages.value.usageCompleted, value: String(used.completedRequests) },
    { label: messages.value.usageInputTokens, value: tokens(used.inputTokens) },
    { label: messages.value.usageOutputTokens, value: tokens(used.outputTokens) }
  ]
})
</script>

<template>
  <div class="flex flex-col gap-6" data-test-id="settings-usage-panel">
    <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4" data-test-id="settings-usage-totals">
      <div
        v-for="total in totals"
        :key="total.label"
        class="flex flex-col gap-1.5 rounded-xl bg-panel-field/60 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--color-hairline)]"
      >
        <dt class="text-xs text-muted">{{ total.label }}</dt>
        <dd class="m-0 text-xl font-semibold text-surface tabular-nums">{{ total.value }}</dd>
      </div>
    </dl>

    <SettingsSection>
      <template #title>{{ messages.usageByModel }}</template>
      <template #description>{{ messages.usageCacheNote }}</template>
      <SettingsGroup v-if="summary.models.length">
        <SettingsRow
          v-for="{ provider, model, requests } in summary.models"
          :key="`${provider}-${model}`"
          :label="model"
          :description="provider"
        >
          <span class="text-[13px] text-surface tabular-nums">{{ requests }}</span>
        </SettingsRow>
      </SettingsGroup>
      <p v-else class="px-0.5 text-xs text-muted">{{ messages.usageNoData }}</p>
    </SettingsSection>
  </div>
</template>
