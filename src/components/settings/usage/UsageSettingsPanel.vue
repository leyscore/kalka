<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useUsageSettings } from '@/app/usage/settings/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

const { diagnostics: diagnosticMessages } = useI18n()

/** A tile shows a dash for a count the provider did not report; its tooltip says so. */
function formatTile(value: number | null): string {
  return value === null ? '—' : value.toLocaleString()
}

const { summary } = useUsageSettings()
const stats = computed(() => [
  { label: diagnosticMessages.value.usageRequests, value: String(summary.value.requests) },
  {
    label: diagnosticMessages.value.usageCompleted,
    value: String(summary.value.completedRequests)
  },
  {
    label: diagnosticMessages.value.usageInputTokens,
    value: formatTile(summary.value.inputTokens)
  },
  {
    label: diagnosticMessages.value.usageOutputTokens,
    value: formatTile(summary.value.outputTokens)
  }
])
</script>

<template>
  <div class="flex flex-col gap-6" data-test-id="settings-usage-panel">
    <!-- The page's own title already says Usage: the totals open it as four tiles. -->
    <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4" data-test-id="settings-usage-totals">
      <div
        v-for="stat in stats"
        :key="stat.label"
        class="flex flex-col gap-1.5 rounded-xl bg-panel-field/60 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--color-hairline)]"
      >
        <dt class="text-xs text-muted">{{ stat.label }}</dt>
        <dd
          class="m-0 text-xl font-semibold text-surface tabular-nums"
          :title="stat.value === '—' ? diagnosticMessages.usageNotReported : undefined"
        >
          {{ stat.value }}
        </dd>
      </div>
    </dl>

    <SettingsSection>
      <template #title>{{ diagnosticMessages.usageByModel }}</template>
      <template #description>{{ diagnosticMessages.usageCacheNote }}</template>
      <SettingsGroup v-if="summary.models.length > 0">
        <SettingsRow
          v-for="model in summary.models"
          :key="`${model.provider}-${model.model}`"
          :label="model.model"
          :description="model.provider"
        >
          <span class="text-[13px] text-surface tabular-nums">{{ model.requests }}</span>
        </SettingsRow>
      </SettingsGroup>
      <p v-else class="px-0.5 text-xs text-muted">{{ diagnosticMessages.usageNoData }}</p>
    </SettingsSection>
  </div>
</template>
