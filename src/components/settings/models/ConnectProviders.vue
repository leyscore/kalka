<script setup lang="ts">
import { computed, ref } from 'vue'

import { IS_TAURI, KALKA_AI_PROVIDER_ID } from '@kalka/core/constants'
import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { modelProviderName } from '@/app/ai/models/provider-name'
import {
  isOnboardingAgent,
  ONBOARDING_AGENTS,
  ONBOARDING_API_PROVIDERS,
  ONBOARDING_MORE_API_PROVIDERS,
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess
} from '@/app/ai/models/settings/onboarding/plan'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { modelConnection } from '@/theme/settings/models'

/** The ways to an AI that are not set up yet, to search and connect. */
const { connected } = defineProps<{
  /** The providers already in use, which the list above shows. */
  connected: readonly string[]
}>()
const emit = defineEmits<{ connect: [provider: OnboardingAccess]; connectKalka: [] }>()
const ai = useAIMessages()
const common = useCommonMessages()
const ui = modelConnection()

const ACCOUNTS = [...ONBOARDING_API_PROVIDERS, ...ONBOARDING_MORE_API_PROVIDERS]
/** Only the desktop app can start an agent. */
const WAYS: readonly OnboardingAccess[] = IS_TAURI ? [...ONBOARDING_AGENTS, ...ACCOUNTS] : ACCOUNTS

const search = ref('')
function offered(provider: string): boolean {
  const wanted = search.value.trim().toLowerCase()
  if (connected.includes(provider)) return false
  return modelProviderName(provider).toLowerCase().includes(wanted)
}
const rows = computed(() =>
  WAYS.filter(offered).map((provider) => ({
    provider,
    name: modelProviderName(provider),
    hint: isOnboardingAgent(provider) ? ai.value.connectionAgent : ai.value.connectionKey
  }))
)
const kalka = computed(() => kalkaCloudAI.value !== null && offered(KALKA_AI_PROVIDER_ID))
</script>

<template>
  <div :class="ui.find()">
    <AppInput
      v-model="search"
      type="search"
      :class="ui.search()"
      :placeholder="ai.searchProviders"
      :aria-label="ai.searchProviders"
    />
    <AppButton
      variant="outline"
      data-test-id="settings-connect-server"
      @click="emit('connect', ONBOARDING_SERVER_PROVIDER)"
    >
      <template #leading><icon-hugeicons-plus class="size-3" /></template>
      {{ ai.otherServer }}
    </AppButton>
  </div>
  <p v-if="!kalka && rows.length === 0" :class="ui.nothing()">{{ common.noResults }}</p>
  <SettingsGroup v-else data-test-id="settings-providers">
    <div v-if="kalka" :class="ui.provider()">
      <span :class="ui.mark()"><ProviderLogo provider="kalka" /></span>
      <span :class="ui.words()">
        <span :class="ui.name()">{{ modelProviderName(KALKA_AI_PROVIDER_ID) }}</span>
        <span :class="ui.kind()">{{ ai.connectKalkaAIDescription }}</span>
      </span>
      <AppButton variant="outline" @click="emit('connectKalka')">{{ common.connect }}</AppButton>
    </div>
    <div v-for="{ hint, name, provider } in rows" :key="provider" :class="ui.provider()">
      <span :class="ui.mark()"><ProviderLogo :provider="provider" /></span>
      <span :class="ui.words()">
        <span :class="ui.name()">{{ name }}</span>
        <span :class="ui.kind()">{{ hint }}</span>
      </span>
      <AppButton
        variant="outline"
        :data-provider="provider"
        :aria-label="`${common.connect}: ${name}`"
        @click="emit('connect', provider)"
      >
        {{ common.connect }}
      </AppButton>
    </div>
  </SettingsGroup>
  <p v-if="!IS_TAURI" :class="ui.note()">{{ ai.aiSetupAccessAgentsDesktop }}</p>
</template>
