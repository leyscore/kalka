<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { agentsAtOnce } from '@/app/ai/chat/preferences'
import { useModelRoleAssignments } from '@/app/ai/models/settings/assignments'
import { AGENTS_AT_ONCE } from '@/app/settings/preferences/choices'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import { useModelRoleLabels } from '@/components/settings/models/role-labels'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Several agents in one file: how many work at once, and the model of those beside the main one. */
const { ai, settings } = useI18n()
const words = useModelRoleLabels()
const { assignmentValue, optionsForRole, updateAssignment } = useModelRoleAssignments(ai)
const menu = { trigger: 'w-full sm:w-auto sm:max-w-64' }
const counts = AGENTS_AT_ONCE.map((value) => ({ value, label: String(value) }))
const models = computed(() => optionsForRole('team'))
</script>

<template>
  <SettingsSection data-test-id="settings-agent-team">
    <template #title>{{ settings.agentTeam }}</template>
    <template #description>{{ settings.agentTeamDescription }}</template>
    <SettingsGroup>
      <SettingsRow
        stacked
        :label="settings.agentsAtOnce"
        :description="settings.agentsAtOnceDescription"
      >
        <AppSelect
          v-model="agentsAtOnce"
          :label="settings.agentsAtOnce"
          :options="counts"
          :ui="menu"
          data-test-id="settings-agents-at-once"
        />
      </SettingsRow>
      <SettingsRow stacked :label="words('team').label" :description="words('team').description">
        <AppSelect
          :model-value="assignmentValue('team')"
          :label="words('team').label"
          :options="models"
          :ui="menu"
          data-test-id="settings-agent-team-model"
          @update:model-value="updateAssignment('team', String($event))"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
