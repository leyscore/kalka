<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  roleChoiceKey,
  type OnboardingPlan,
  type PlannedRole
} from '@/app/ai/models/settings/onboarding/plan'
import { SETUP_MODEL_ROLES, type SetupModelRole } from '@/app/ai/models/types'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import { useModelRoleLabels } from '@/components/settings/models/role-labels'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { useChoiceWords } from './choice-words'

/** The model setup proposes for each role, in a menu of what else it could be. */
const { plan, options, isRecommended } = defineProps<{
  plan: OnboardingPlan
  options: (role: SetupModelRole) => PlannedRole[]
  /** Nothing differs from the proposal, so there is nothing to go back to. */
  isRecommended: boolean
}>()
const emit = defineEmits<{ choose: [role: SetupModelRole, key: string]; useRecommended: [] }>()
const ai = useAIMessages()
const words = useModelRoleLabels()
const choiceWords = useChoiceWords()

const rows = computed(() =>
  SETUP_MODEL_ROLES.map((role) => ({
    role,
    ...words(role),
    chosen: roleChoiceKey(plan[role]),
    choices: options(role).map((choice) => ({
      label: choiceWords(choice),
      value: roleChoiceKey(choice)
    }))
  }))
)
</script>

<template>
  <SettingsGroup>
    <SettingsRow
      v-for="row in rows"
      :key="row.role"
      stacked
      :data-model-role="row.role"
      :label="row.label"
      :description="row.description"
    >
      <AppSelect
        class="w-full sm:w-64"
        :label="row.label"
        :options="row.choices"
        :model-value="row.chosen"
        @update:model-value="emit('choose', row.role, String($event))"
      />
    </SettingsRow>
  </SettingsGroup>
  <AppButton v-if="!isRecommended" class="self-start" @click="emit('useRecommended')">
    {{ ai.aiSetupUseRecommended }}
  </AppButton>
</template>
