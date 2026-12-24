<script setup lang="ts">
import CredentialSettingsSection from '@/components/settings/credentials/CredentialSettingsSection.vue'
import { settingsFill } from '@/theme/settings/layout'

import ModelsPanel from './ModelsPanel.vue'

/** Settings › Models: the AI Kalka works with, and where the keys to it are kept. */
</script>

<template>
  <section :class="settingsFill" data-test-id="settings-ai-panel">
    <ModelsPanel><CredentialSettingsSection /></ModelsPanel>
  </section>
</template>
