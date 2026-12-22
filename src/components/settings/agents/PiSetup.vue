<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { piSetupView, type PiSetupState } from '@/app/ai/agents/setup'
import AppButton from '@/components/ui/button/AppButton.vue'
import { agentSetup } from '@/theme/settings/agents'

import CompanionCheck from './CompanionCheck.vue'
import SetupCheck from './SetupCheck.vue'
import SetupChecks from './SetupChecks.vue'
import SetupCommands from './SetupCommands.vue'

/** Pi runs through a program of Kalka's own, on the model chosen in Pi itself. */
const { setup } = defineProps<{ setup: PiSetupState }>()
const emit = defineEmits<{ check: []; installCompanion: []; installBridge: [] }>()
const ai = useAIMessages()
const ui = agentSetup()
const view = computed(() => piSetupView(setup))
</script>

<template>
  <p :class="ui.words()">{{ ai.aiSetupPiDescription }}</p>
  <SetupChecks :looking="setup.scanning && !setup.checked" :problem="view.problem">
    <CompanionCheck
      :check="view.companion"
      :name="ai.aiSetupPiCompanion"
      :install="ai.aiSetupPiInstallCompanion"
      :update="ai.aiSetupPiUpdateCompanion"
      :disabled="view.busy"
      @fix="emit('installCompanion')"
    />
    <CompanionCheck
      :check="view.bridge"
      :name="ai.aiSetupAgentMCP"
      :install="ai.aiSetupAgentInstallMCP"
      :update="ai.aiSetupAgentUpdateMCP"
      :disabled="view.busy"
      @fix="emit('installBridge')"
    />
    <SetupCheck :ready="Boolean(setup.defaultModel)">
      <template v-if="setup.defaultModel">
        {{ ai.aiSetupPiModel({ model: setup.defaultModel }) }}
      </template>
      <template v-else>{{ ai.aiSetupPiNoModel }}</template>
    </SetupCheck>
  </SetupChecks>
  <SetupCommands :label="ai.aiSetupAgentInstall" :commands="view.manualCommands" />
  <p :class="ui.words()">{{ ai.aiSetupPiSignIn }}</p>
  <div :class="ui.buttons()">
    <AppButton size="xs" :disabled="setup.scanning || view.busy" @click="emit('check')">
      {{ ai.aiSetupAgentCheckAgain }}
    </AppButton>
  </div>
</template>
