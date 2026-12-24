<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { LOCAL_SERVERS, localServerAt } from '@/app/ai/models/settings/onboarding/connections'
import { ONBOARDING_SERVER_PROVIDER } from '@/app/ai/models/settings/onboarding/plan'
import type { OnboardingWay } from '@/app/ai/models/settings/onboarding/way'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'
import { aiSetupConnection } from '@/theme/settings/ai-setup'

/** Where a server is and what it runs. Picking a well-known one fills in its address. */
const { way } = defineProps<{ way: Pick<OnboardingWay, 'state' | 'type'> }>()
/** Its model can look at pictures. */
const vision = defineModel<boolean>('vision', { default: false })
const ai = useAIMessages()
const ui = aiSetupConnection()
const OTHER = 'custom'

const servers = computed(() => [
  ...LOCAL_SERVERS,
  { value: OTHER, label: ai.value.aiSetupServerOther, address: '' }
])
const server = computed(() => localServerAt(way.state.customBaseURL)?.value ?? OTHER)

function pick(picked: string): void {
  const known = servers.value.find(({ value }) => value === picked)
  way.type({ customBaseURL: known?.address ?? '' })
}
</script>

<template>
  <SegmentedControl
    :label="ai.aiSetupAccessServer"
    :options="servers"
    :model-value="server"
    :ui="{ root: ui.servers() }"
    @update:model-value="pick"
  >
    <template #option="{ option: { value, label } }">
      <span :class="ui.server()">
        <ProviderLogo :provider="value === OTHER ? ONBOARDING_SERVER_PROVIDER : value" />
        {{ label }}
      </span>
    </template>
  </SegmentedControl>
  <SettingsTextField
    :label="ai.baseURL"
    :placeholder="ai.baseURLPlaceholder"
    :model-value="way.state.customBaseURL"
    @update:model-value="way.type({ customBaseURL: $event })"
  />
  <SettingsTextField
    :label="ai.modelID"
    :model-value="way.state.customModelID"
    @update:model-value="way.type({ customModelID: $event })"
  />
  <AppCheckboxCard v-model="vision" :label="ai.aiSetupServerVision" />
</template>
