<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import { mcpRuntime, restartMCPRuntime } from '@/app/automation/mcp/runtime'
import AppButton from '@/components/ui/button/AppButton.vue'

/** Restarts the local server, unless it was started outside Kalka and is not Kalka's to stop. */
const automation = useAutomationMessages()
const restarting = computed(() => mcpRuntime.checking || mcpRuntime.status === 'starting')
</script>

<template>
  <AppButton
    color="primary"
    variant="solid"
    :disabled="mcpRuntime.externallyManaged"
    :loading="restarting"
    @click="restartMCPRuntime()"
  >
    {{ mcpRuntime.externallyManaged ? automation.externallyManaged : automation.restart }}
  </AppButton>
</template>
