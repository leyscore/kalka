<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import {
  appPreferences,
  updateCanvasBackground,
  updateCompactLayers,
  updateInstantPreviews
} from '@/app/settings/preferences/store'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { IS_TAURI } from '@/constants'

/** How the canvas is drawn, for people who need to change it. */
const { rendering } = useI18n()
</script>

<template>
  <SettingsSection>
    <template #title>{{ rendering.settingsTitle }}</template>
    <template #description>{{ rendering.settingsDescription }}</template>

    <SettingsGroup>
      <SettingsRow
        :label="rendering.documentPageColor"
        :description="rendering.documentPageColorDescription"
      >
        <AppSwitch
          :model-value="appPreferences.rendering.canvasBackground === 'document'"
          :label="rendering.documentPageColor"
          data-test-id="settings-document-page-color"
          @update:model-value="updateCanvasBackground($event ? 'document' : 'kalka')"
        />
      </SettingsRow>
      <SettingsRow
        v-if="IS_TAURI"
        :label="rendering.instantPreviews"
        :description="rendering.instantPreviewsDescription"
      >
        <AppSwitch
          :model-value="appPreferences.rendering.instantPreviews"
          :label="rendering.instantPreviews"
          data-test-id="settings-instant-previews"
          @update:model-value="updateInstantPreviews"
        />
      </SettingsRow>
      <SettingsRow
        :label="rendering.compactLayers"
        :description="rendering.compactLayersDescription"
      >
        <AppSwitch
          :model-value="appPreferences.rendering.compactLayers"
          :label="rendering.compactLayers"
          data-test-id="settings-compact-layers"
          @update:model-value="updateCompactLayers"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
