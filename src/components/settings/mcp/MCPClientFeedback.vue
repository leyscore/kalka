<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages, vTestId } from '@kalka/vue'

import type { MCPClientError, MCPClientState, MCPClientStatus } from '@/app/automation/mcp/clients'
import TechnicalDetails from '@/components/settings/layout/TechnicalDetails.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

/** What came of setting up an app: what to do next, or why it failed and what the tool printed. */
const { client, state } = defineProps<{ client: MCPClientStatus; state: MCPClientState }>()
const automation = useAutomationMessages()

function failure(error: MCPClientError) {
  const say = automation.value
  if (!error.failure) {
    return { heading: say.clientFailureUnknown({ client: client.name }), output: error.message }
  }
  const reason = error.failure
  const output = 'details' in reason ? reason.details : undefined
  switch (reason.code) {
    case 'bridge-missing':
      return { heading: say.clientFailureBridgeMissing(reason) }
    case 'extension-missing':
      return { heading: say.clientFailureExtensionMissing }
    case 'extension-failed':
      return { heading: say.clientFailureExtensionFailed(reason), output }
    case 'config-invalid':
      return { heading: say.clientFailureConfigInvalid(reason), output }
    case 'config-unusable':
      return { heading: say.clientFailureConfigUnusable(reason), output }
    case 'config-unwritable':
      return { heading: say.clientFailureConfigUnwritable(reason), output }
  }
}

const outcome = computed(() => {
  const say = automation.value
  const { name, file } = client
  if (state.state === 'error') return { tone: 'error' as const, ...failure(state.error) }
  if (state.state === 'extension-opened') {
    return { tone: 'info' as const, heading: say.clientExtensionHint({ client: name }) }
  }
  if (state.state !== 'done') return null
  const output = state.cliOutput
  return {
    tone: 'success' as const,
    heading: say.clientRestartHint({ client: name }),
    // Its own command failed, so Kalka wrote the app's file instead: worth saying.
    description: output === undefined ? undefined : say.clientFileFallback({ client: name, file }),
    output
  }
})
</script>

<template>
  <AppAlert
    v-if="outcome"
    v-test-id="`mcp-client-feedback-${client.id}`"
    :tone="outcome.tone"
    :heading="outcome.heading"
    :description="'description' in outcome ? outcome.description : undefined"
  >
    <template v-if="'output' in outcome && outcome.output" #details>
      <TechnicalDetails
        :output="outcome.output"
        :data-test-id="`mcp-client-details-${client.id}`"
      />
    </template>
  </AppAlert>
</template>
