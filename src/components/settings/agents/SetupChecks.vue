<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { SetupProblem } from '@/app/ai/agents/setup'
import SettingsLink from '@/components/settings/layout/SettingsLink.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { NODE_DOWNLOAD_URL } from '@/constants'
import { agentSetup } from '@/theme/settings/agents'

/** The checks of an agent once they are in, and what Kalka could not put right by itself. */
const { looking, problem } = defineProps<{
  /** The first look at this computer is still going on. */
  looking: boolean
  problem: SetupProblem | null
}>()
const ai = useAIMessages()
const ui = agentSetup()

const heading = computed(() => {
  if (!problem) return null
  const say = ai.value
  const headings: Record<SetupProblem, string> = {
    'needs-npm': say.aiSetupAgentNeedsNpm,
    'install-failed': say.aiSetupAgentInstallFailed,
    'mcp-start-failed': say.aiSetupAgentMCPStartFailed,
    'lookup-failed': say.aiSetupAgentLookupFailed
  }
  return headings[problem]
})
</script>

<template>
  <p v-if="looking" :class="ui.checking()" role="status">
    <icon-hugeicons-loading-03 :class="ui.spinner()" aria-hidden="true" />
    {{ ai.aiSetupAgentChecking }}
  </p>
  <ul v-else-if="$slots.default" :class="ui.checks()">
    <slot />
  </ul>
  <AppAlert v-if="heading" :heading="heading" tone="warning">
    <template v-if="problem === 'needs-npm'" #actions>
      <SettingsLink :href="NODE_DOWNLOAD_URL">Node.js</SettingsLink>
    </template>
  </AppAlert>
</template>
