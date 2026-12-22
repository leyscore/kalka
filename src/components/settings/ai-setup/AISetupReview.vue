<script setup lang="ts">
import type { OnboardingPlan } from '@/app/ai/models/settings/onboarding/plan'
import { SETUP_MODEL_ROLES } from '@/app/ai/models/types'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import { useModelRoleLabels } from '@/components/settings/models/role-labels'

import { useChoiceWords } from './choice-words'

/** What each role ended up running on. */
const { plan } = defineProps<{ plan: OnboardingPlan }>()
const words = useModelRoleLabels()
const choiceWords = useChoiceWords()
</script>

<template>
  <SettingsGroup>
    <SettingsRow
      v-for="role in SETUP_MODEL_ROLES"
      :key="role"
      :data-model-role="role"
      :label="words(role).label"
      :description="choiceWords(plan[role])"
    />
  </SettingsGroup>
</template>
