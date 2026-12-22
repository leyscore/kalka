<script setup lang="ts">
import {
  aiSetupDialogOpen,
  aiSetupEntry,
  closeAISetup
} from '@/app/ai/models/settings/onboarding/dialog'
import { openSettings } from '@/app/settings/open'
import ConnectAgent from '@/components/chat/connect/ConnectAgent.vue'
import { AppDialogRoot } from '@/components/ui/dialog'

import AISetupFlow from './AISetupFlow.vue'

/** The app's one AI setup dialog, whichever way it was opened. */
function goToSettings(): void {
  closeAISetup()
  openSettings('ai')
}
</script>

<template>
  <AppDialogRoot
    size="md"
    data-test-id="ai-setup-dialog"
    :open="aiSetupDialogOpen"
    @update:open="$event || closeAISetup()"
  >
    <ConnectAgent
      v-if="aiSetupEntry === 'connect'"
      placement="dialog"
      @advanced="goToSettings"
      @connected="closeAISetup"
    />
    <AISetupFlow v-else :entry="aiSetupEntry" @advanced="goToSettings" @close="closeAISetup" />
  </AppDialogRoot>
</template>
