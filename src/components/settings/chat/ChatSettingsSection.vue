<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { changePreviewSize, maxAgentSteps, reasoningDisplay } from '@/app/ai/chat/preferences'
import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'
import {
  AGENT_STEP_LIMIT_MAX as MOST,
  AGENT_STEP_LIMIT_MIN as FEWEST
} from '@/app/ai/chat/step-limit'
import { openToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** How the chat shows an agent's work and when it stops it. The disclosure around it names it. */
const { ai, settings } = useI18n()
const menu = { trigger: 'w-full sm:w-52' }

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
  <SettingsSection>
    <SettingsGroup>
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
          :range-message="ai.maxAgentStepsRange({ min: FEWEST, max: MOST })"
          :presets="[25, 50, 100, 200]"
          :min="FEWEST"
          :max="MOST"
        />
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup>
      <SettingsRow :label="settings.toolAccess">
        <AppButton size="xs" variant="outline" @click="openToolAccessSettings('ai')">
          {{ settings.toolAccess }}
        </AppButton>
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
