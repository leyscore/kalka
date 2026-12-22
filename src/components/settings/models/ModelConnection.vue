<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { agentDiscovery } from '@/app/ai/agents/discovery'
import type { ModelConnectionView } from '@/app/ai/models/settings/use'
import SetupTag from '@/components/settings/layout/SetupTag.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import { connectionFold, connectionRow, modelConnection } from '@/theme/settings/models'

import ModelRow from './ModelRow.vue'

/**
 * One way to an AI, with whether it works. With one model the row opens that model; with several
 * it unfolds them.
 */
const { connection } = defineProps<{ connection: ModelConnectionView }>()
const emit = defineEmits<{ edit: [profileId: string] }>()
const { ai, collaboration, common } = useI18n()
const ui = modelConnection()

const only = computed(() => (connection.models.length === 1 ? connection.models[0] : null))
const kind = computed(() => {
  const words = {
    agent: ai.value.connectionAgent,
    key: ai.value.connectionKey,
    server: ai.value.connectionServer,
    credits: ai.value.connectKalkaAIDescription
  }
  return words[connection.kind]
})
/** An agent's one model is the agent itself, so its name would only repeat. */
const models = computed(() => {
  if (!only.value) return ai.value.connectionModels({ count: connection.models.length })
  return only.value.name === connection.name ? null : only.value.name
})
const missing = computed(() => connection.readiness.startsWith('needs-'))
/** An agent signs in by itself, so it is ready once this computer can start it. */
const agentFound = computed(() =>
  agentDiscovery.agents.value.some(
    ({ definition, status }) =>
      status === 'available' && connection.provider === `acp:${definition.id}`
  )
)
const state = computed(() => {
  if (agentFound.value) return ai.value.agentReady
  if (connection.readiness === 'connected') return collaboration.value.connected
  return connection.readiness === 'unavailable' ? common.value.unavailable : null
})
</script>

<template>
  <AppActionRow
    v-if="only"
    :data-model-id="only.id"
    :ui="connectionRow"
    @click="emit('edit', only.id)"
  >
    <template #leading>
      <span :class="ui.mark()"><ProviderLogo :provider="connection.provider" /></span>
    </template>
    {{ connection.name }}
    <template #description>
      <span :class="ui.about()">
        <span v-if="models" :class="ui.model()">{{ models }}</span>
        <span>{{ kind }}</span>
      </span>
    </template>
    <template #trailing>
      <span
        v-if="state"
        :class="ui.state()"
        :data-state="agentFound ? 'connected' : connection.readiness"
      >
        <span :class="ui.dot()" />{{ state }}
      </span>
      <SetupTag v-else-if="missing" />
      <icon-hugeicons-chevron-right :class="ui.chevron()" />
    </template>
  </AppActionRow>

  <AppCollapsible v-else :ui="connectionFold" data-test-id="settings-connection">
    <template #label>
      <span :class="ui.mark()"><ProviderLogo :provider="connection.provider" /></span>
      <span :class="ui.words()">
        <span :class="ui.name()">{{ connection.name }}</span>
        <span :class="ui.kind()">{{ models }}</span>
      </span>
      <span
        v-if="state"
        :class="ui.state()"
        :data-state="agentFound ? 'connected' : connection.readiness"
      >
        <span :class="ui.dot()" />{{ state }}
      </span>
      <SetupTag v-else-if="missing" />
    </template>
    <div :class="ui.models()">
      <ModelRow
        v-for="model in connection.models"
        :key="model.id"
        :model="model"
        @click="emit('edit', model.id)"
      />
    </div>
  </AppCollapsible>
</template>
