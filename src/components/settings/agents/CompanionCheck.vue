<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { CompanionCheck } from '@/app/ai/agents/setup'

import SetupCheck from './SetupCheck.vue'

/** A program of Kalka's own that agents go through: it can be missing, or of another version. */
const {
  check,
  name,
  install,
  update,
  disabled = false
} = defineProps<{
  check: CompanionCheck
  name: string
  /** What the button says to put it there, and to bring it up to date. */
  install: string
  update: string
  disabled?: boolean
}>()
const emit = defineEmits<{ fix: [] }>()
const ai = useAIMessages()

const state = computed(() => {
  const { aiSetupAgentInstalled, aiSetupAgentNotFound, aiSetupAgentOutdated } = ai.value
  return {
    ready: aiSetupAgentInstalled,
    missing: aiSetupAgentNotFound,
    outdated: aiSetupAgentOutdated
  }[check.state]
})
const fix = computed(() => {
  if (!check.fixable) return undefined
  if (check.installing) return ai.value.aiSetupAgentInstalling
  return check.state === 'outdated' ? update : install
})
</script>

<template>
  <SetupCheck
    :ready="check.state === 'ready'"
    :fix="fix"
    :fixing="check.installing"
    :disabled="disabled"
    @fix="emit('fix')"
  >
    {{ name }} · {{ state }}
  </SetupCheck>
</template>
