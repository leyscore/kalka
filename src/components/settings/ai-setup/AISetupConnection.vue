<script setup lang="ts">
import { computed } from 'vue'

import { ACP_AGENTS, AI_PROVIDERS } from '@kalka/core/constants'
import { useAIMessages, useCredentialMessages } from '@kalka/vue'

import type { AgentSetupState, PiSetupState } from '@/app/ai/agents/setup'
import { modelProviderName } from '@/app/ai/models/provider-name'
import {
  serverPresetFor,
  type OnboardingConnectionPatch,
  type OnboardingConnectionState
} from '@/app/ai/models/settings/onboarding/connections'
import {
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess
} from '@/app/ai/models/settings/onboarding/plan'
import type { OnboardingSignInStatus } from '@/app/ai/models/settings/onboarding/sign-in'
import AgentSetup from '@/components/settings/agents/AgentSetup.vue'
import PiSetup from '@/components/settings/agents/PiSetup.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import ProviderConnectionTestButton from '@/components/settings/provider/ProviderConnectionTestButton.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import { aiSetupConnection } from '@/theme/settings/ai-setup'

import AISetupServer from './AISetupServer.vue'
import AISetupSignIn from './AISetupSignIn.vue'

/** All it takes to connect one agent, provider or server, whichever this is. */
const {
  providerID,
  state,
  hasSavedKey = false,
  agentSetup,
  piSetup,
  serverVision = false,
  signInStatus = 'idle',
  recommended = false,
  disabled = false
} = defineProps<{
  providerID: OnboardingAccess
  state: OnboardingConnectionState
  /** There is a key already for what is typed. */
  hasSavedKey?: boolean
  /** What was found on this computer of a coding agent, or of Pi. */
  agentSetup?: AgentSetupState
  piSetup?: PiSetupState
  /** The server's model can look at pictures. */
  serverVision?: boolean
  signInStatus?: OnboardingSignInStatus
  /** Kalka proposes it, to be paid by use. The person did not pick it. */
  recommended?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  update: [patch: OnboardingConnectionPatch]
  serverVision: [value: boolean]
  test: []
  signIn: []
  reopenSignIn: []
  cancelSignIn: []
  signOut: []
  checkAgent: []
  installAgent: []
  installBridge: []
}>()
const ai = useAIMessages()
const credentials = useCredentialMessages()
const ui = aiSetupConnection()

const isServer = computed(() => providerID === ONBOARDING_SERVER_PROVIDER)
const agent = computed(() => ACP_AGENTS.find(({ id }) => `acp:${id}` === providerID))
const provider = computed(() => AI_PROVIDERS.find(({ id }) => id === providerID))
/** A well-known server shows its own logo. */
const logo = computed(() => {
  const server = serverPresetFor(state.customBaseURL)
  return server === 'custom' ? providerID : server
})

const keyWords = computed(() => {
  if (hasSavedKey) {
    return { hint: ai.value.aiSetupSavedKeyHint, placeholder: credentials.value.savedReplace }
  }
  return {
    hint: isServer.value ? ai.value.aiSetupServerKeyHint : undefined,
    placeholder: provider.value?.keyPlaceholder ?? ''
  }
})
</script>

<template>
  <section :class="ui.root()" :data-provider="providerID">
    <h3 :class="ui.title()">
      <ProviderLogo :provider="logo" />
      {{ isServer ? ai.aiSetupAccessServer : modelProviderName(providerID) }}
    </h3>
    <AgentSetup
      v-if="agent && agentSetup"
      :agent="agent"
      :setup="agentSetup"
      @check="emit('checkAgent')"
      @install-agent="emit('installAgent')"
      @install-bridge="emit('installBridge')"
    />
    <PiSetup
      v-else-if="piSetup"
      :setup="piSetup"
      @check="emit('checkAgent')"
      @install-companion="emit('installAgent')"
      @install-bridge="emit('installBridge')"
    />
    <template v-else>
      <p v-if="recommended" :class="ui.words()">{{ ai.aiSetupMeteredNote }}</p>
      <AISetupSignIn
        v-if="providerID === 'openrouter'"
        :status="signInStatus"
        :account="state.account"
        :disabled="disabled"
        @sign-in="emit('signIn')"
        @reopen="emit('reopenSignIn')"
        @cancel="emit('cancelSignIn')"
        @sign-out="emit('signOut')"
      />
      <AISetupServer
        v-if="isServer"
        :state="state"
        :vision="serverVision"
        @update="emit('update', $event)"
        @vision="emit('serverVision', $event)"
      />
      <!-- Signing in brought a key, and OpenRouter vouched for it. -->
      <template v-if="!state.account">
        <SettingsKeyField
          v-bind="keyWords"
          :label="ai.apiKey"
          :saved="false"
          :key-u-r-l="provider?.keyURL"
          :model-value="state.apiKey"
          @update:model-value="emit('update', { apiKey: $event })"
        />
        <ProviderConnectionTestButton
          :status="state.test"
          :reason="state.reason"
          :disabled="disabled"
          @test="emit('test')"
        />
      </template>
    </template>
  </section>
</template>
