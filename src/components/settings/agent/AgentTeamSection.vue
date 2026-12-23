<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { agentsAtOnce } from '@/app/ai/chat/preferences'
import { AGENTS_AT_ONCE } from '@/app/settings/preferences/choices'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import { useModelRoleLabels } from '@/components/settings/models/role-labels'
import TaskModel from '@/components/settings/models/TaskModel.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Several agents in one file: how many work at once, and the model of those beside the main one. */
const { settings } = useI18n()
const words = useModelRoleLabels()
const menu = { trigger: 'w-full sm:w-auto sm:max-w-64' }
const counts = AGENTS_AT_ONCE.map((value) => ({ value, label: String(value) }))
</script>

<template>
  <SettingsSection
    data-test-id="settings-agent-team"
    :heading="settings.agentTeam"
    :description="settings.agentTeamDescription"
  >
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
        <TaskModel
          role="team"
          :label="words('team').label"
          data-test-id="settings-agent-team-model"
        />
      </SettingsRow>
    </SettingsGroup>
  </SettingsSection>
</template>
