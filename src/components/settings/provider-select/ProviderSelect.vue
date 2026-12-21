<script setup lang="ts">
import { computed } from 'vue'

import {
  ACP_AGENTS,
  AI_PROVIDERS,
  HARNESS_PROVIDER_ID,
  KALKA_AI_PROVIDER_ID,
  type AIProviderID
} from '@kalka/core/constants'
import { useAIMessages } from '@kalka/vue'

import { useAgentBridge } from '@/app/ai/agents/bridge'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import AppGroupedSelect from '@/components/ui/select/AppGroupedSelect.vue'

/** Who runs the model: a coding agent on this computer, or a provider reached with a key. */
const chosen = defineModel<AIProviderID>({ required: true })
const ai = useAIMessages()
const bridge = useAgentBridge()

const agents = computed(() => {
  // An agent draws through the local server, so without it there is nothing to offer.
  if (!bridge.value) return []
  return ACP_AGENTS.map(({ id, name }) => ({ value: `acp:${id}`, label: name }))
})
const providers = computed(() => {
  // Kalka AI needs a Cloud that offers it, but a model already set to it keeps showing it.
  const kalka = kalkaCloudAI.value !== null || chosen.value === KALKA_AI_PROVIDER_ID
  const offered = AI_PROVIDERS.filter(({ id }) => kalka || id !== KALKA_AI_PROVIDER_ID)
  return offered
    .toSorted((one, other) => one.name.localeCompare(other.name))
    .map(({ id, name }) => ({ value: id, label: name }))
})
const groups = computed(() =>
  agents.value.length
    ? [
        { label: ai.value.providerGroupAgents, items: agents.value },
        { label: ai.value.providerGroupProviders, items: providers.value }
      ]
    : [{ items: providers.value }]
)

const name = computed(() => {
  const id = chosen.value
  if (id === HARNESS_PROVIDER_ID) return 'Pi'
  if (id.startsWith('acp:')) return ACP_AGENTS.find((agent) => id === `acp:${agent.id}`)?.name ?? id
  return (AI_PROVIDERS.find((provider) => provider.id === id) ?? AI_PROVIDERS[0]).name
})
</script>

<template>
  <AppGroupedSelect v-model="chosen" :groups="groups" :display-value="name" />
</template>
