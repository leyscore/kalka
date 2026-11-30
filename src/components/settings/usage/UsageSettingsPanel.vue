<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { useUsageSettings } from '@/app/usage/settings/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

const { diagnostics: diagnosticMessages, settings } = useI18n()

function formatTokenValue(value: number | null): string {
  return value === null ? diagnosticMessages.value.usageNotReported : value.toLocaleString()
}

const { summary } = useUsageSettings()
</script>

<template>
  <div class="flex flex-col gap-6" data-test-id="settings-usage-panel">
    <SettingsSection>
      <template #title>{{ settings.usage }}</template>
      <template #description>{{ diagnosticMessages.usageDescription }}</template>
      <SettingsGroup>
        <SettingsRow :label="diagnosticMessages.usageRequests">
          <span class="text-[13px] text-surface tabular-nums">{{ summary.requests }}</span>
        </SettingsRow>
        <SettingsRow :label="diagnosticMessages.usageCompleted">
          <span class="text-[13px] text-surface tabular-nums">{{
            summary.completedRequests
          }}</span>
        </SettingsRow>
        <SettingsRow :label="diagnosticMessages.usageInputTokens">
          <span class="text-[13px] text-surface tabular-nums">{{
            formatTokenValue(summary.inputTokens)
          }}</span>
        </SettingsRow>
        <SettingsRow :label="diagnosticMessages.usageOutputTokens">
          <span class="text-[13px] text-surface tabular-nums">{{
            formatTokenValue(summary.outputTokens)
          }}</span>
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>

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
