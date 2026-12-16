<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  appPreferences,
  updateCanvasBackground,
  updateInstantPreviews
} from '@/app/settings/preferences/store'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { IS_TAURI } from '@/constants'

const { rendering } = useI18n()

const documentPageColor = computed(
  () => appPreferences.value.rendering.canvasBackground === 'document'
)

function setDocumentPageColor(enabled: boolean): void {
  updateCanvasBackground(enabled ? 'document' : 'kalka')
}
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
          :model-value="documentPageColor"
          :label="rendering.documentPageColor"
          data-test-id="settings-document-page-color"
          @update:model-value="setDocumentPageColor"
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
    </SettingsGroup>
  </SettingsSection>
</template>
