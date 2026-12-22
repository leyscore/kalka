<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
import SettingsDisclosure from '@/components/settings/layout/SettingsDisclosure.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import UsageSettingsPanel from '@/components/settings/usage/UsageSettingsPanel.vue'
import { settingsFill } from '@/theme/settings/layout'

import ModelsPanel from './ModelsPanel.vue'

/** Settings › Kalka AI: the models, how the chat behaves, and what they used, on one page. */
const { ai, settings } = useI18n()
</script>

<template>
  <section :class="settingsFill" data-test-id="settings-ai-panel">
    <ModelsPanel>
      <SettingsDisclosure data-test-id="settings-chat-options">
        <template #label>{{ ai.chatOptions }}</template>
        <ChatSettingsSection />
      </SettingsDisclosure>
      <SettingsSection id="settings-usage">
        <template #title>{{ settings.usage }}</template>
        <template #description>{{ settings.usageDescription }}</template>
        <UsageSettingsPanel />
      </SettingsSection>
    </ModelsPanel>
  </section>
</template>
