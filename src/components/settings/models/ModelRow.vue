<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { useModelSettings } from '@/app/ai/models/settings/use'
import SetupTag from '@/components/settings/layout/SetupTag.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import { rowBadge } from '@/theme/settings/layout'
import { modelList, modelRow } from '@/theme/settings/models'

/** One of the person's models: what it can do, or that it still has to be set up. */
const { model } = defineProps<{
  model: ReturnType<typeof useModelSettings>['models']['value'][number]
}>()
const { ai, collaboration, common } = useI18n()
const ui = modelList()

/** Nothing while a key or an address is missing: the row then offers to set the model up. */
const state = computed(() => {
  switch (model.readiness) {
    case 'connected':
      return collaboration.value.connected
    case 'own-sign-in':
      return ai.value.modelAgentConnection
    case 'unavailable':
      return common.value.unavailable
    default:
      return null
  }
})
const key = computed(() => (model.hasKey ? 'configured' : 'missing'))
const abilities = computed(() => ({
  tools: ai.value.modelCapabilityToolsShort,
  vision: ai.value.modelCapabilityVisionShort
}))
</script>

<template>
  <AppActionRow :data-model-id="model.id" :ui="modelRow">
    <template #leading>
      <span :class="rowBadge({ round: 'medium' })"><icon-hugeicons-sparkle class="size-4" /></span>
    </template>
    {{ model.name }}
    <template #description>
      {{ model.providerName }}<span v-if="model.modelName"> · {{ model.modelName }}</span>
    </template>
    <template #trailing>
      <template v-if="state">
        <span :class="ui.state()" :data-state="key">
          <span :class="ui.dot()" :data-state="key" />
          {{ state }}
        </span>
        <span v-for="ability in model.capabilities" :key="ability" :class="ui.ability()">
          {{ abilities[ability] }}
        </span>
      </template>
      <SetupTag v-else class="mr-1" />
      <icon-hugeicons-chevron-right class="size-3.5 shrink-0 text-muted" />
    </template>
  </AppActionRow>
</template>
