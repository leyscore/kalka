<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  ONBOARDING_SERVER_PRESETS,
  serverPresetFor,
  type OnboardingConnectionPatch,
  type OnboardingConnectionState
} from '@/app/ai/models/settings/onboarding/connections'
import { ONBOARDING_SERVER_PROVIDER } from '@/app/ai/models/settings/onboarding/plan'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'
import { aiSetupConnection } from '@/theme/settings/ai-setup'

/** Where a server is and what it runs. Picking a well-known one fills in its address. */
const { state, vision = false } = defineProps<{
  state: Pick<OnboardingConnectionState, 'customBaseURL' | 'customModelID'>
  /** Its model can look at pictures. */
  vision?: boolean
}>()
const emit = defineEmits<{ update: [patch: OnboardingConnectionPatch]; vision: [value: boolean] }>()
const ai = useAIMessages()
const ui = aiSetupConnection()

const servers = computed(() => [
  ...ONBOARDING_SERVER_PRESETS.map(({ id, name }) => ({ value: id, label: name })),
  { value: 'custom', label: ai.value.aiSetupServerOther }
])

function pick(server: string): void {
  const known = ONBOARDING_SERVER_PRESETS.find(({ id }) => id === server)
  emit('update', { customBaseURL: known ? known.baseURL : '' })
}
</script>

<template>
  <SegmentedControl
    :label="ai.aiSetupAccessServer"
    :options="servers"
    :model-value="serverPresetFor(state.customBaseURL)"
    @update:model-value="pick"
  >
    <template #option="{ option: { value, label } }">
      <span :class="ui.server()">
        <ProviderLogo :provider="value === 'custom' ? ONBOARDING_SERVER_PROVIDER : value" />
        {{ label }}
      </span>
    </template>
  </SegmentedControl>
  <SettingsTextField
    :label="ai.baseURL"
    :placeholder="ai.baseURLPlaceholder"
    :model-value="state.customBaseURL"
    @update:model-value="emit('update', { customBaseURL: $event })"
  />
  <SettingsTextField
    :label="ai.modelID"
    :model-value="state.customModelID"
    @update:model-value="emit('update', { customModelID: $event })"
  />
  <AppCheckboxCard
    :label="ai.aiSetupServerVision"
    :model-value="vision"
    @update:model-value="emit('vision', $event)"
  />
</template>
