<script setup lang="ts">
import { useSettingsMessages } from '@kalka/vue'

import type { SettingsSaveResult } from '@/app/settings/save-result'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

/** What a failed save says; one that kept some of the changes warns about the rest. */
const { error, result } = defineProps<{
  error?: string | null
  result?: SettingsSaveResult | null
}>()
const messages = useSettingsMessages()
</script>

<template>
  <template v-if="error">
    <AppAlert
      v-if="result === 'partial'"
      tone="warning"
      :heading="messages.saveFailed"
      :description="messages.partialSaveWarning"
    />
    <AppAlert v-else tone="error" :heading="messages.saveFailed" />
  </template>
</template>
