<script setup lang="ts">
import { computed } from 'vue'

import { useSettingsMessages } from '@kalka/vue'

import { openToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import { appPreferences, updateWorkflowFocus } from '@/app/settings/preferences/store'
import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
import PreferenceToggles from '@/components/settings/general/PreferenceToggles.vue'
import { usePreferenceToggles } from '@/components/settings/general/toggles'
import WorkflowFocusRule from '@/components/settings/general/WorkflowFocusRule.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { settingsLine, settingsParts } from '@/theme/settings/layout'

/** Settings › Agent: what Kalka's agent may do, how it works, and the place it takes. */
const settings = useSettingsMessages()
const { agentWork } = usePreferenceToggles()
const line = settingsLine({ kind: 'switch' })

const focusDescription = computed(
  () =>
    ({
      design: settings.value.workflowFocusDesignDescription,
      balanced: settings.value.workflowFocusBalancedDescription,
      ai: settings.value.workflowFocusAIDescription
    })[appPreferences.value.workflow.focus]
)
</script>

<template>
  <SettingsPage>
    <div :class="settingsParts()" data-test-id="settings-agent-panel">
      <SettingsSection>
        <template #title>{{ settings.agentRights }}</template>
        <template #description>{{ settings.agentRightsDescription }}</template>
        <SettingsGroup>
          <SettingsRow
            :label="settings.drawingTools"
            :description="settings.drawingToolsDescription"
          >
            <AppButton
              variant="outline"
              :aria-label="`${settings.choose}: ${settings.drawingTools}`"
              data-test-id="settings-agent-tools"
              @click="openToolAccessSettings('ai')"
            >
              {{ settings.choose }}
            </AppButton>
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
      <ChatSettingsSection />
      <SettingsSection>
        <template #title>{{ settings.agentDone }}</template>
        <template #description>{{ settings.agentDoneDescription }}</template>
        <PreferenceToggles :toggles="agentWork()" />
      </SettingsSection>
      <SettingsSection>
        <template #title>{{ settings.agentPlace }}</template>
        <template #description>{{ settings.agentPlaceDescription }}</template>
        <SettingsGroup>
          <div class="flex flex-col gap-3 px-4 py-3">
            <span>
              <span :class="line.title()">{{ settings.workflowFocus }}</span>
              <span :class="line.description()">{{ focusDescription }}</span>
            </span>
            <WorkflowFocusRule
              :model-value="appPreferences.workflow.focus"
              @update:model-value="updateWorkflowFocus"
            />
          </div>
        </SettingsGroup>
      </SettingsSection>
    </div>
  </SettingsPage>
</template>
