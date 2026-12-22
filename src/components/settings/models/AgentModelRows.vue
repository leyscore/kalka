<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { useAnswerers } from '@/components/chat/models/useAnswerers'
import { useEfforts } from '@/components/chat/models/useEfforts'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** The model and thinking of the coding agent that designs, once it has said what it offers. */
const t = useAIMessages()
const { answerers, choose, current } = useAnswerers()
const { effort, efforts } = useEfforts()

const models = computed(() => {
  const agent = current.value?.model?.agent
  return answerers.value
    .filter(({ model }) => agent && model?.agent === agent)
    .map(({ about, key, name }) => ({ value: key, label: name, description: about }))
})

function pick(key: string) {
  const picked = answerers.value.find((line) => line.key === key)
  if (picked) choose(picked)
}
</script>

<template>
  <template v-if="current?.model">
    <SettingsRow stacked :label="t.modelConfiguration" :description="current.about">
      <AppSelect
        class="w-full sm:w-auto sm:max-w-64"
        data-test-id="settings-agent-model"
        :label="t.modelConfiguration"
        :model-value="current.key"
        :options="models"
        @update:model-value="pick(String($event))"
      />
    </SettingsRow>
    <SettingsRow v-if="efforts.length > 1 && effort" stacked :label="t.thinkingLevel">
      <AppSelect
        v-model="effort"
        class="w-full sm:w-auto sm:max-w-64"
        data-test-id="settings-agent-effort"
        :label="t.thinkingLevel"
        :options="efforts"
      />
    </SettingsRow>
  </template>
</template>
