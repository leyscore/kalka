<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { recoveryEnabled, setRecoveryEnabled } from '@/app/document/recovery/preferences'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import { settingsParts } from '@/theme/settings/layout'

import NudgeAmount from './NudgeAmount.vue'
import PreferenceToggles from './PreferenceToggles.vue'
import RenderingSettingsSection from './RenderingSettingsSection.vue'
import { usePreferenceToggles } from './toggles'

/** Settings › Editing: what the canvas does while someone draws, and what it keeps for them. */
const { recovery, settings } = useI18n()
const { snapping, drawing } = usePreferenceToggles()
</script>

<template>
  <SettingsPage>
    <div :class="settingsParts()" data-test-id="settings-editing-panel">
      <SettingsSection>
        <template #title>{{ settings.snapping }}</template>
        <template #description>{{ settings.temporaryDisableSnappingHint }}</template>
        <PreferenceToggles :toggles="snapping()" />
      </SettingsSection>
      <SettingsSection>
        <template #title>{{ settings.drawing }}</template>
        <template #description>{{ settings.drawingDescription }}</template>
        <PreferenceToggles :toggles="drawing()"><NudgeAmount /></PreferenceToggles>
      </SettingsSection>
      <RenderingSettingsSection />
      <SettingsSection>
        <template #title>{{ recovery.settingsTitle }}</template>
        <SettingsGroup>
          <SettingsSwitch
            :model-value="recoveryEnabled"
            :label="recovery.preserveUnsavedWork"
            :description="recovery.preserveUnsavedWorkDescription"
            data-test-id="settings-recovery-enabled"
            @update:model-value="setRecoveryEnabled"
          />
        </SettingsGroup>
      </SettingsSection>
    </div>
  </SettingsPage>
</template>
