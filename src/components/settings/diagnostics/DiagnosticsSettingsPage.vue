<script setup lang="ts">
import RenderingSettingsSection from '@/components/settings/general/RenderingSettingsSection.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'

import DiagnosticsSettingsPanel from './DiagnosticsSettingsPanel.vue'
</script>

<template>
  <SettingsPage>
    <div class="flex flex-col gap-8">
      <DiagnosticsSettingsPanel />
      <RenderingSettingsSection />
    </div>
  </SettingsPage>
</template>
