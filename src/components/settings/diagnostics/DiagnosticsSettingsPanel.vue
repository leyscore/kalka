<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  DIAGNOSTICS_RETENTION_MAX as LONGEST,
  DIAGNOSTICS_RETENTION_MIN as SHORTEST,
  diagnosticsRetentionPresets,
  pruneDiagnostics,
  useDiagnosticsSettings
} from '@/app/diagnostics/settings'
import { useDiagnosticsReport } from '@/app/diagnostics/settings/report'
import { toast } from '@/app/shell/ui'
import { clearUsage } from '@/app/usage'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'

import DiagnosticsEventList from './DiagnosticsEventList.vue'

/** What Kalka records on this device to explain a problem: how much, for how long, and the list. */
const { common, diagnostics: messages } = useI18n()
const {
  diagnosticsEnabled,
  usageEnabled,
  diagnosticsRetention: kept,
  recordedSize,
  measureRecorded
} = useDiagnosticsSettings()
const kilobytes = computed(() => Math.ceil(recordedSize.value.characters / 1024))

const report = useDiagnosticsReport((outcome) => {
  const failed = outcome === 'copyFailed' || outcome === 'saveFailed'
  toast[failed ? 'error' : 'info'](messages.value[outcome])
})

/** Keeping fewer events drops the oldest at once, when the number is settled rather than typed. */
async function prune(limit: number): Promise<void> {
  await pruneDiagnostics(limit)
  await measureRecorded()
}

const confirmingClear = ref(false)
async function clear(): Promise<void> {
  await report.clear()
  clearUsage()
  await measureRecorded()
  confirmingClear.value = false
}
</script>

<template>
  <SettingsSection data-test-id="settings-diagnostics-panel">
    <template #title>{{ messages.title }}</template>
    <template #description>{{ messages.description }}</template>
    <SettingsGroup>
      <SettingsSwitch
        v-model="diagnosticsEnabled"
        :label="messages.localDiagnostics"
        :description="messages.localDiagnosticsDescription"
      />
      <SettingsSwitch
        v-model="usageEnabled"
        :label="messages.usageHistory"
        :description="usageEnabled ? messages.usageHistoryDescription : undefined"
      />
      <SettingsRow stacked :label="messages.retention" :description="messages.retentionDescription">
        <PresetNumberField
          v-model:number="kept"
          :label="messages.retention"
          :custom-label="messages.retentionCustom"
          :range-message="messages.retentionRange({ min: SHORTEST, max: LONGEST })"
          :presets="diagnosticsRetentionPresets"
          :min="SHORTEST"
          :max="LONGEST"
          @commit="prune"
        />
      </SettingsRow>
    </SettingsGroup>
    <DiagnosticsEventList @recorded="measureRecorded" />
    <div class="flex items-center justify-between text-2xs text-muted">
      <span>{{ messages.eventCount({ count: recordedSize.events, size: kilobytes }) }}</span>
      <div class="flex items-center gap-1.5">
        <AppButton size="xs" @click="report.copy">
          <template #leading><icon-hugeicons-copy /></template>
          {{ messages.copy }}
        </AppButton>
        <AppButton size="xs" @click="report.save">
          <template #leading><icon-hugeicons-download-01 /></template>
          {{ messages.save }}
        </AppButton>
        <AppButton
          size="xs"
          color="error"
          :disabled="recordedSize.events === 0"
          @click="confirmingClear = true"
        >
          <template #leading><icon-hugeicons-delete-02 /></template>
          {{ messages.clear }}
        </AppButton>
      </div>
    </div>
  </SettingsSection>

  <AppConfirmationDialog
    v-model:open="confirmingClear"
    tone="danger"
    :heading="messages.clear"
    :description="messages.clearDescription"
    :cancel-label="common.cancel"
    :confirm-label="messages.clear"
    @confirm="clear"
  />
</template>
