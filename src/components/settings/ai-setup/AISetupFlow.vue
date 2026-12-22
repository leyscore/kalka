<script setup lang="ts">
import { computed, ref } from 'vue'

import { IS_TAURI } from '@kalka/core/constants'
import { useAIMessages, useCommonMessages } from '@kalka/vue'

import type { AISetupEntry } from '@/app/ai/models/settings/onboarding/dialog'
import { AI_SETUP_STEPS, useAIOnboarding } from '@/app/ai/models/settings/onboarding/use'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogBody, AppDialogFooter, AppDialogHeader } from '@/components/ui/dialog'
import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'
import { aiSetup } from '@/theme/settings/ai-setup'

import AISetupAccess from './AISetupAccess.vue'
import AISetupConnect from './AISetupConnect.vue'
import AISetupReview from './AISetupReview.vue'
import AISetupRoles from './AISetupRoles.vue'

/**
 * Sets up AI in four steps: what for, with what, connecting it, and which model does what. A
 * page before them introduces it to newcomers, and one after them says what was set.
 */
const { entry, agentsAvailable = IS_TAURI } = defineProps<{
  entry: AISetupEntry
  agentsAvailable?: boolean
}>()
const emit = defineEmits<{ close: []; advanced: [] }>()
const ai = useAIMessages()
const common = useCommonMessages()
const ui = aiSetup()

const setup = useAIOnboarding({ agentsAvailable })
const { answers, busy, canContinue, plan, roles, saveResult, step } = setup
const { isRecommended } = roles
/** The page around the steps that is showing, if one is. */
const aside = ref<'welcome' | 'saved' | null>(entry === 'welcome' ? 'welcome' : null)
const page = computed(() => aside.value ?? step.value)

const titles = computed(() => {
  const say = ai.value
  return {
    welcome: say.aiSetupWelcomeTitle,
    goals: say.aiSetupGoalsTitle,
    access: say.aiSetupAccessTitle,
    connect: say.aiSetupConnectTitle,
    review: say.aiSetupReviewTitle,
    saved: say.aiSetupSavedTitle
  }
})
const subtitle = computed(() => {
  if (aside.value === 'welcome') return ai.value.aiSetupWelcomeDescription
  if (aside.value === 'saved') return ai.value.aiSetupSavedDescription
  const current = AI_SETUP_STEPS.indexOf(step.value) + 1
  return ai.value.aiSetupProgress({ current, total: AI_SETUP_STEPS.length })
})
const goals = computed(() => {
  const say = ai.value
  return [
    {
      goal: 'design' as const,
      label: say.aiSetupGoalDesign,
      description: say.aiSetupGoalDesignDescription
    },
    {
      goal: 'vision' as const,
      label: say.aiSetupGoalVision,
      description: say.aiSetupGoalVisionDescription
    }
  ]
})

function goBack(): void {
  if (setup.back()) return
  if (entry === 'welcome') aside.value = 'welcome'
  else emit('close')
}

async function save(): Promise<void> {
  const result = await setup.apply()
  if (result === 'saved') aside.value = 'saved'
}

/** The button that leads on from the page showing. */
const forward = computed(() => {
  switch (page.value) {
    case 'welcome':
      return { label: ai.value.aiSetupStart, run: () => (aside.value = null) }
    case 'saved':
      return { label: common.value.done, run: () => emit('close') }
    case 'review':
      return { label: ai.value.aiSetupFinish, run: save, disabled: busy.value }
    default:
      return { label: ai.value.aiSetupContinue, run: setup.next, disabled: !canContinue.value }
  }
})
</script>

<template>
  <AppDialogHeader :heading="titles[page]" :description="subtitle" :close-label="common.close">
    <template #actions>
      <AppButton v-if="!aside" :class="ui.advanced()" size="xs" @click="emit('advanced')">
        {{ ai.aiSetupAdvanced }}
      </AppButton>
    </template>
  </AppDialogHeader>

  <AppDialogBody>
    <div :class="ui.root()" :data-ai-setup-step="page">
      <section v-if="page === 'welcome'" :class="ui.welcome()">
        <h3 :class="ui.welcomeTitle()">{{ ai.aiSetupWelcomeAITitle }}</h3>
        <p :class="ui.welcomeWords()">{{ ai.aiSetupWelcomeAIDescription }}</p>
      </section>
      <template v-else-if="page === 'goals'">
        <AppCheckboxCard
          v-for="{ goal, label, description } in goals"
          :key="goal"
          :label="label"
          :description="description"
          :model-value="answers.goals.includes(goal)"
          @update:model-value="setup.setGoal(goal, $event)"
        />
      </template>
      <template v-else-if="page === 'access'">
        <p :class="ui.words()">{{ ai.aiSetupAccessDescription }}</p>
        <AISetupAccess v-model="answers.access" :agents-available="agentsAvailable" />
      </template>
      <AISetupConnect v-else-if="page === 'connect'" :setup="setup" />
      <template v-else-if="page === 'review'">
        <p :class="ui.words()">{{ ai.aiSetupRolesDescription }}</p>
        <AISetupRoles
          :plan="plan"
          :options="roles.options"
          :is-recommended="isRecommended"
          @choose="roles.choose"
          @use-recommended="roles.useRecommended"
        />
        <SettingsSaveFeedback
          :result="saveResult"
          :error="saveResult === 'saved' ? null : saveResult"
        />
      </template>
      <AISetupReview v-else :plan="plan" />
    </div>
  </AppDialogBody>

  <AppDialogFooter :ui="{ footer: 'justify-between' }">
    <AppButton v-if="page === 'welcome'" variant="outline" @click="emit('close')">
      {{ ai.aiSetupSkip }}
    </AppButton>
    <AppButton v-else-if="page !== 'saved'" :disabled="busy" @click="goBack">
      {{ common.back }}
    </AppButton>
    <!-- A button of its own at each end, so that holding Enter on Continue stops at the review. -->
    <AppButton
      :key="forward.label"
      variant="solid"
      color="primary"
      :class="page === 'saved' ? 'ml-auto' : undefined"
      :disabled="forward.disabled"
      @click="forward.run()"
    >
      {{ forward.label }}
    </AppButton>
  </AppDialogFooter>
</template>
