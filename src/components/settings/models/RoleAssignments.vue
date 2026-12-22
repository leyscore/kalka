<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { useModelRoleAssignments } from '@/app/ai/models/settings/assignments'
import type { AIModelRole } from '@/app/ai/models/types'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import AgentModelRows from './AgentModelRows.vue'
import { useModelRoleLabels } from './role-labels'

/** Picks the model of each of these tasks. */
const { roles } = defineProps<{ roles: readonly AIModelRole[] }>()
const words = useModelRoleLabels()
const { assignmentValue, optionsForRole, updateAssignment } =
  useModelRoleAssignments(useAIMessages())
const tasks = computed(() =>
  roles.map((role) => ({
    role,
    ...words(role),
    model: assignmentValue(role),
    models: optionsForRole(role)
  }))
)
</script>

<template>
  <SettingsGroup>
    <template v-for="task in tasks" :key="task.role">
      <SettingsRow
        stacked
        :label="task.label"
        :description="task.description"
        :data-model-role="task.role"
      >
        <AppSelect
          class="w-full sm:w-auto sm:max-w-64"
          :label="task.label"
          :options="task.models"
          :model-value="task.model"
          :data-test-id="`settings-model-assignment-${task.role}`"
          @update:model-value="updateAssignment(task.role, String($event))"
        />
      </SettingsRow>
      <AgentModelRows v-if="task.role === 'design'" />
    </template>
  </SettingsGroup>
</template>
