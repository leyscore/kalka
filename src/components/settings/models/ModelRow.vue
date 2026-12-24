<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { ModelConnectionView } from '@/app/ai/models/settings/use'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'
import { modelConnection, modelRow } from '@/theme/settings/models'

/** One of a connection's models, with what it can do. */
const { model } = defineProps<{ model: ModelConnectionView['models'][number] }>()
const ai = useAIMessages()
const ui = modelConnection()
const abilities = computed(() => ({
  tools: ai.value.modelCapabilityToolsShort,
  vision: ai.value.modelCapabilityVisionShort
}))
</script>

<template>
  <AppActionRow :data-model-id="model.id" :ui="modelRow">
    {{ model.name }}
    <template v-if="model.modelName && model.modelName !== model.name" #description>
      {{ model.modelName }}
    </template>
    <template #trailing>
      <span v-for="ability in model.capabilities" :key="ability" :class="ui.ability()">
        {{ abilities[ability] }}
      </span>
      <icon-hugeicons-chevron-right :class="ui.chevron()" />
    </template>
  </AppActionRow>
</template>
