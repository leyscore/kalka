<script setup lang="ts">
import { computed } from 'vue'

import { ACP_AGENTS, AI_PROVIDERS } from '@kalka/core/constants'
import { useAIMessages, useCredentialMessages } from '@kalka/vue'

import { modelProviderName } from '@/app/ai/models/provider-name'
import { localServerAt } from '@/app/ai/models/settings/onboarding/connections'
import { ONBOARDING_SERVER_PROVIDER } from '@/app/ai/models/settings/onboarding/plan'
import type { OnboardingWay } from '@/app/ai/models/settings/onboarding/way'
import AgentSetup from '@/components/settings/agents/AgentSetup.vue'
import PiSetup from '@/components/settings/agents/PiSetup.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import ProviderConnectionTestButton from '@/components/settings/provider/ProviderConnectionTestButton.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import { aiSetupConnection } from '@/theme/settings/ai-setup'

import AISetupServer from './AISetupServer.vue'
import AISetupSignIn from './AISetupSignIn.vue'

/** All it takes to connect one agent, provider or server, whichever this is. */
const { way } = defineProps<{
  way: OnboardingWay
  /** Kalka proposes it, to be paid by use. The person did not pick it. */
  recommended?: boolean
  /** The setup is being saved. */
  busy?: boolean
}>()
/** The server's model can look at pictures. */
const serverVision = defineModel<boolean>('serverVision')
const ai = useAIMessages()
const credentials = useCredentialMessages()
const ui = aiSetupConnection()

const isServer = computed(() => way.id === ONBOARDING_SERVER_PROVIDER)
const agent = computed(() => ACP_AGENTS.find(({ id }) => `acp:${id}` === way.id))
const provider = computed(() => AI_PROVIDERS.find(({ id }) => id === way.id))
/** A well-known server shows its own logo. */
const logo = computed(() => localServerAt(way.state.customBaseURL)?.value ?? way.id)

const keyWords = computed(() => {
  if (way.keySaved) {
    return { hint: ai.value.aiSetupSavedKeyHint, placeholder: credentials.value.savedReplace }
  }
  return {
    hint: isServer.value ? ai.value.aiSetupServerKeyHint : undefined,
    placeholder: provider.value?.keyPlaceholder ?? ''
  }
})
</script>

<template>
  <section :class="ui.root()" :data-provider="way.id">
    <h3 :class="ui.title()">
      <ProviderLogo :provider="logo" />
      {{ isServer ? ai.aiSetupAccessServer : modelProviderName(way.id) }}
    </h3>
    <AgentSetup
      v-if="agent && way.found.agent"
      v-bind="{ agent, setup: way.found.agent }"
      @check="way.look()"
      @install="way.install"
    />
    <PiSetup
      v-else-if="way.found.pi"
      :setup="way.found.pi"
      @check="way.look()"
      @install="way.install"
    />
    <template v-else>
      <p v-if="recommended" :class="ui.words()">{{ ai.aiSetupMeteredNote }}</p>
      <AISetupSignIn
        v-if="way.id === 'openrouter'"
        :account="way.state.account"
        :sign-in="way.signIn"
        :busy="busy"
      />
      <AISetupServer v-if="isServer" v-model:vision="serverVision" :way="way" />
      <!-- Signing in brought a key, and OpenRouter vouched for it. -->
      <template v-if="!way.state.account">
        <SettingsKeyField
          v-bind="keyWords"
          :label="ai.apiKey"
          :saved="false"
          :key-u-r-l="provider?.keyURL"
          :model-value="way.state.apiKey"
          @update:model-value="way.type({ apiKey: $event })"
        />
        <ProviderConnectionTestButton
          v-bind="{ status: way.state.test, reason: way.state.reason, disabled: busy }"
          @test="way.test()"
        />
      </template>
    </template>
  </section>
</template>
