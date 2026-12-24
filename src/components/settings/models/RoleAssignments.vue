<script setup lang="ts">
import type { AIModelRole } from '@/app/ai/models/types'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'

import DesignModel from './DesignModel.vue'
import { useModelRoleLabels } from './role-labels'
import TaskModel from './TaskModel.vue'

/** Picks the model of each of these tasks. */
const { roles } = defineProps<{ roles: readonly AIModelRole[] }>()
const words = useModelRoleLabels()
</script>

<template>
  <SettingsGroup>
    <SettingsRow
      v-for="role in roles"
      :key="role"
      stacked
      :label="words(role).label"
      :description="words(role).description"
      :data-model-role="role"
    >
      <DesignModel
        v-if="role === 'design'"
        :label="words(role).label"
        :data-test-id="`settings-model-assignment-${role}`"
      />
      <TaskModel
        v-else
        :role="role"
        :label="words(role).label"
        :data-test-id="`settings-model-assignment-${role}`"
      />
    </SettingsRow>
  </SettingsGroup>
</template>
