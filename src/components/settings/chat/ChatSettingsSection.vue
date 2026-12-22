<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { changePreviewSize, maxAgentSteps, reasoningDisplay } from '@/app/ai/chat/preferences'
import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'
import { AGENT_STEPS } from '@/app/ai/chat/step-limit'
import { appPreferences, updateReduceAgentAnimations } from '@/app/settings/preferences/store'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** While the agent works: when it has to stop, and what the chat shows of it. */
const { ai, settings } = useI18n()
const menu = { trigger: 'w-full sm:w-auto sm:max-w-64' }

const choices = computed(() => ({
  reasoning: [
    { value: 'collapsed' as const, label: ai.value.reasoningCollapsed },
    { value: 'while-thinking' as const, label: ai.value.reasoningWhileThinking },
    { value: 'expanded' as const, label: ai.value.reasoningExpanded }
  ],
  previews: [
    { value: 'off' as const, label: ai.value.changePreviewOff },
    { value: 'small' as const, label: ai.value.changePreviewSmall },
    { value: 'medium' as const, label: ai.value.changePreviewMedium },
    { value: 'large' as const, label: ai.value.changePreviewLarge }
  ],
  timeLimits: [
    { value: 'off' as const, label: ai.value.runTimeLimitOff },
    { value: '2m' as const, label: ai.value.runTimeLimitTwo },
    { value: '10m' as const, label: ai.value.runTimeLimitTen }
  ]
}))
</script>

<template>
  <SettingsSection data-test-id="settings-chat-options">
    <template #title>{{ settings.agentAtWork }}</template>
    <template #description>{{ settings.agentAtWorkDescription }}</template>
    <SettingsGroup>
      <SettingsRow stacked :label="ai.runTimeLimit" :description="ai.runTimeLimitHint">
        <AppSelect
          v-model="runTimeLimit"
          :label="ai.runTimeLimit"
          :options="choices.timeLimits"
          :ui="menu"
          data-test-id="settings-run-time-limit"
        />
      </SettingsRow>
      <SettingsRow stacked :label="ai.maxAgentSteps" :description="ai.maxAgentStepsHint">
        <PresetNumberField
          v-model:number="maxAgentSteps"
          :label="ai.maxAgentSteps"
          :custom-label="ai.maxAgentStepsCustom"
          :range-message="ai.maxAgentStepsRange({ min: AGENT_STEPS.fewest, max: AGENT_STEPS.most })"
          :presets="[25, 50, 100, 200]"
          :min="AGENT_STEPS.fewest"
          :max="AGENT_STEPS.most"
        />
      </SettingsRow>
      <SettingsRow stacked :label="ai.reasoningDisplay">
        <AppSelect
          v-model="reasoningDisplay"
          :label="ai.reasoningDisplay"
          :options="choices.reasoning"
          :ui="menu"
        />
      </SettingsRow>
      <SettingsRow stacked :label="ai.changePreview" :description="ai.changePreviewHint">
        <AppSelect
          v-model="changePreviewSize"
          :label="ai.changePreview"
          :options="choices.previews"
          :ui="menu"
        />
      </SettingsRow>
      <SettingsSwitch
        :model-value="appPreferences.appearance.reduceAgentAnimations"
        :label="settings.reduceAgentAnimations"
        :description="settings.reduceAgentAnimationsDescription"
        data-test-id="settings-reduce-agent-animations"
        @update:model-value="updateReduceAgentAnimations"
      />
    </SettingsGroup>
  </SettingsSection>
</template>
