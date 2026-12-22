<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { useAIOnboarding } from '@/app/ai/models/settings/onboarding/use'
import { OPENROUTER_KEY_LABEL } from '@/app/ai/providers/openrouter/sign-in'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

import AISetupConnection from './AISetupConnection.vue'

/** Connects what the plan needs, after pointing out the goals it cannot reach. */
const { setup } = defineProps<{ setup: ReturnType<typeof useAIOnboarding> }>()
const { answers, busy, gaps, hasDesign, recommended } = setup
const ai = useAIMessages()

/** OpenRouter can fill a gap, and be taken out again. Without a design model setup stops here. */
const gap = computed(() => {
  if (!gaps.value.length) return null
  const say = ai.value
  const covered = answers.spending === 'metered'
  if (covered) {
    return { covered, heading: say.aiSetupGapCoveredByOpenRouter, tone: 'info' as const }
  }
  return {
    covered,
    heading: gaps.value.includes('design') ? say.aiSetupGapDesign : say.aiSetupGapVision,
    description: hasDesign.value ? say.aiSetupGapContinue : say.aiSetupNothingDescription,
    tone: hasDesign.value ? ('info' as const) : ('warning' as const)
  }
})
</script>

<template>
  <AppAlert
    v-if="gap"
    data-slot="setup-gap"
    :tone="gap.tone"
    :heading="gap.heading"
    :description="gap.description"
  >
    <template #actions>
      <AppButton v-if="gap.covered" size="xs" @click="answers.spending = 'existing'">
        {{ ai.aiSetupGapRemoveOpenRouter }}
      </AppButton>
      <AppButton v-else variant="outline" size="xs" @click="answers.spending = 'metered'">
        {{ ai.aiSetupGapAddOpenRouter }}
      </AppButton>
    </template>
  </AppAlert>
  <AppAlert
    v-if="hasDesign && recommended.connections.length === 0"
    tone="success"
    :heading="ai.aiSetupAlreadyConnected"
  />
  <AISetupConnection
    v-for="way in recommended.connections"
    :key="way"
    :provider-i-d="way"
    :recommended="!answers.access.includes(way)"
    :state="setup.connection(way)"
    :has-saved-key="setup.hasSavedKey(way)"
    :sign-in-status="setup.signInStatus(way)"
    :agent-setup="setup.agentSetup(way)"
    :pi-setup="setup.piSetup(way)"
    :server-vision="answers.serverVision ?? false"
    :disabled="busy"
    @update="setup.updateConnection(way, $event)"
    @server-vision="answers.serverVision = $event"
    @test="setup.testConnection(way)"
    @sign-in="setup.signIn(way, { keyLabel: OPENROUTER_KEY_LABEL })"
    @reopen-sign-in="setup.reopenSignIn(way)"
    @cancel-sign-in="setup.cancelSignIn(way)"
    @sign-out="setup.signOut(way)"
    @check-agent="setup.refreshAgents()"
    @install-agent="setup.installAgent(way)"
    @install-bridge="setup.setupCanvasBridge()"
  />
</template>
