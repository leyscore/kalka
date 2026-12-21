<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import type { ACPAgentDef } from '@kalka/core/constants'
import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { codingAgentGuideURL, codingAgentSetupPrompt } from '@/app/ai/acp/setup-prompt'
import { agentSetupView, type AgentSetupState } from '@/app/ai/agents/setup'
import SettingsLink from '@/components/settings/layout/SettingsLink.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { agentSetup } from '@/theme/settings/agents'

import CompanionCheck from './CompanionCheck.vue'
import SetupCheck from './SetupCheck.vue'
import SetupChecks from './SetupChecks.vue'
import SetupCommands from './SetupCommands.vue'

/** A coding agent of this computer: its own program, and Kalka's server that lets it draw. */
const { agent, setup } = defineProps<{ agent: ACPAgentDef; setup: AgentSetupState }>()
const emit = defineEmits<{ check: []; installAgent: []; installBridge: [] }>()
const ai = useAIMessages()
const common = useCommonMessages()
const ui = agentSetup()
const { copy, copied } = useClipboard({ copiedDuring: 1500 })
const view = computed(() => agentSetupView(agent, setup))

const program = computed(() => {
  const say = ai.value
  switch (setup.detected?.status) {
    case undefined:
      return null
    case 'available':
      return { ready: true, state: say.aiSetupAgentInstalled }
    case 'needs-adapter':
      return { ready: false, state: say.aiSetupAgentNeedsAdapter }
    default:
      return { ready: false, state: say.aiSetupAgentNotFound, download: agent.setupURL }
  }
})
const fixProgram = computed(() => {
  if (!view.value.canInstallAdapter) return undefined
  const { aiSetupAgentInstalling, aiSetupAgentInstallAdapter } = ai.value
  return setup.installingAgent ? aiSetupAgentInstalling : aiSetupAgentInstallAdapter
})

/** The agent can set itself up, from a prompt pasted into it. */
function copyPrompt(): void {
  void copy(codingAgentSetupPrompt(agent.id, { bundledMCP: setup.bridgeBundled }))
}
</script>

<template>
  <p :class="ui.words()">{{ ai.aiSetupAgentDescription({ agent: agent.name }) }}</p>
  <SetupChecks
    v-if="setup.supported"
    :looking="setup.scanning && !setup.checked"
    :problem="view.problem"
  >
    <template v-if="program" #default>
      <SetupCheck
        :ready="program.ready"
        :fix="fixProgram"
        :fixing="setup.installingAgent"
        :disabled="view.busy"
        @fix="emit('installAgent')"
      >
        {{ agent.name }} · {{ program.state }}
        <template v-if="program.download" #link>
          <SettingsLink :href="program.download">
            {{ ai.aiSetupAgentGetCLI({ agent: agent.name }) }}
          </SettingsLink>
        </template>
      </SetupCheck>
      <CompanionCheck
        :check="view.bridge"
        :name="ai.aiSetupAgentMCP"
        :install="ai.aiSetupAgentInstallMCP"
        :update="ai.aiSetupAgentUpdateMCP"
        :disabled="view.busy"
        @fix="emit('installBridge')"
      />
    </template>
  </SetupChecks>
  <SetupCommands :label="ai.aiSetupAgentInstall" :commands="compact([view.manualAgentCommand])" />
  <SetupCommands
    :label="ai.aiSetupAgentMCPInstall"
    :commands="compact([view.manualBridgeCommand])"
  />
  <p :class="ui.words()">{{ ai.aiSetupAgentPromptHint({ agent: agent.name }) }}</p>
  <div :class="ui.buttons()">
    <AppButton variant="outline" size="xs" @click="copyPrompt">
      <template #leading><icon-hugeicons-clipboard-copy class="size-3" /></template>
      {{ copied ? common.copied : ai.aiSetupAgentCopyPrompt }}
    </AppButton>
    <AppButton
      v-if="setup.supported"
      size="xs"
      :disabled="setup.scanning || view.busy"
      @click="emit('check')"
    >
      {{ ai.aiSetupAgentCheckAgain }}
    </AppButton>
    <SettingsLink :href="codingAgentGuideURL(agent.id)">{{ ai.aiSetupAgentGuide }}</SettingsLink>
  </div>
</template>
