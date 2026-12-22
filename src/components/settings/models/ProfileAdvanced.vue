<script setup lang="ts">
import { without } from 'es-toolkit/array'
import { computed } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { THINKING_LEVELS } from '@/app/ai/models/shape'
import { thinkingLevelNames } from '@/app/ai/models/thinking'
import type { AIModelCapability, ThinkingLevel } from '@/app/ai/models/types'
import SettingsField from '@/components/settings/form/SettingsField.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { modelOptions, settingsMore } from '@/theme/settings/form'

/** What a model can do and how it works, when the catalog and the defaults are not enough. */
const { known, thinks, outputTokens } = defineProps<{
  /** What the catalog says the model can do; null leaves it to the person. */
  known: AIModelCapability[] | null
  /** The model takes a level of reasoning. */
  thinks: boolean
  outputTokens: number
}>()
const open = defineModel<boolean>('open', { required: true })
const capabilities = defineModel<AIModelCapability[]>('capabilities', { required: true })
const thinking = defineModel<ThinkingLevel>('thinking', { required: true })

const ai = useAIMessages()
const common = useCommonMessages()
const ui = modelOptions()

const abilities = computed(() => [
  { id: 'tools' as const, label: ai.value.modelCapabilityTools },
  { id: 'vision' as const, label: ai.value.modelCapabilityVision }
])
const levels = computed(() => {
  const names = thinkingLevelNames(ai.value)
  return THINKING_LEVELS.map((value) => ({ value, label: names[value] }))
})

function allow(ability: AIModelCapability, can: boolean): void {
  const others = without(capabilities.value, ability)
  capabilities.value = can ? [...others, ability] : others
}
</script>

<template>
  <AppCollapsible v-model:open="open" :ui="settingsMore">
    <template #label>{{ ai.advancedModelSettings }}</template>
    <div :class="ui.root()">
      <div>
        <p :class="ui.title()">{{ ai.modelCapabilities }}</p>
        <p :class="ui.words()">
          {{ known ? ai.modelCapabilitiesDetected : ai.modelCapabilitiesManual }}
        </p>
      </div>
      <div :class="ui.list()">
        <div v-for="{ id, label } in abilities" :key="id" :class="ui.line()">
          <span :class="ui.name()">{{ label }}</span>
          <span v-if="known" :class="ui.answer()">
            {{ known.includes(id) ? common.supported : common.unsupported }}
          </span>
          <AppSwitch
            v-else
            :label="label"
            :model-value="capabilities.includes(id)"
            @update:model-value="allow(id, $event)"
          />
        </div>
      </div>

      <SettingsField v-if="thinks" :label="ai.thinkingLevel">
        <AppSelect v-model="thinking" :label="ai.thinkingLevel" :options="levels" />
        <p :class="ui.after()">{{ ai.thinkingLevelDescription }}</p>
      </SettingsField>

      <div :class="ui.limit()">
        <p :class="ui.title()">{{ ai.outputLimit }}</p>
        <p :class="ui.words()">
          {{ ai.outputLimitAutomatic }}, {{ outputTokens.toLocaleString() }} {{ common.tokens }}
        </p>
      </div>
    </div>
  </AppCollapsible>
</template>
