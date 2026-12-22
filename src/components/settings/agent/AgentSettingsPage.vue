<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages, useSettingsMessages } from '@kalka/vue'

import { agentAccess, agentOwnSkills, webAccess } from '@/app/ai/chat/preferences'
import { openToolAccessSettings } from '@/app/automation/tool-access/settings/use'
import { appPreferences, updateWorkflowFocus } from '@/app/settings/preferences/store'
import { useRightChoices, type RightChoice } from '@/components/chat/rights/choices'
import ChatSettingsSection from '@/components/settings/chat/ChatSettingsSection.vue'
import PreferenceToggles from '@/components/settings/general/PreferenceToggles.vue'
import { usePreferenceToggles } from '@/components/settings/general/toggles'
import WorkflowFocusRule from '@/components/settings/general/WorkflowFocusRule.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { settingsLine, settingsParts } from '@/theme/settings/layout'

import AgentTeamSection from './AgentTeamSection.vue'

/** Settings › Agent: what Kalka's agent may do, how it works, and the place it takes. */
const settings = useSettingsMessages()
const ai = useAIMessages()
const { access, web } = useRightChoices()
const menu = { trigger: 'w-full sm:w-auto sm:max-w-64' }
const { agentWork } = usePreferenceToggles()
const line = settingsLine({ kind: 'switch' })

const hintOf = (choices: readonly RightChoice[], chosen: string) =>
  choices.find(({ value }) => value === chosen)?.hint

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
          <SettingsRow stacked :label="ai.accessHeading" :description="hintOf(access, agentAccess)">
            <AppSelect
              v-model="agentAccess"
              data-test-id="settings-agent-access"
              :label="ai.accessHeading"
              :options="access"
              :ui="menu"
            />
          </SettingsRow>
          <SettingsRow stacked :label="ai.webHeading" :description="hintOf(web, webAccess)">
            <AppSelect
              v-model="webAccess"
              data-test-id="settings-agent-web"
              :label="ai.webHeading"
              :options="web"
              :ui="menu"
            />
          </SettingsRow>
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
          <SettingsSwitch
            v-model="agentOwnSkills"
            :label="settings.agentOwnSkills"
            :description="settings.agentOwnSkillsDescription"
            data-test-id="settings-agent-own-skills"
          />
        </SettingsGroup>
      </SettingsSection>
      <AgentTeamSection />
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
