<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatPanelTheme } from '@/theme/chat/panel'

/** The agent works on a page other than the one in view, a click away. */
const { agent, page } = defineProps<{ agent: string; page: string }>()
const emit = defineEmits<{ open: [] }>()
const t = useAIMessages()
const classes = slotClasses(chatPanelTheme())
</script>

<template>
  <p data-test-id="chat-run-location" role="status" :class="classes.location">
    <span :class="classes.locationText">{{ t.chatAgentWorkingOn({ agent, page }) }}</span>
    <AppButton variant="link" size="xs" @click="emit('open')">{{ t.chatGoToPage }}</AppButton>
  </p>
</template>
