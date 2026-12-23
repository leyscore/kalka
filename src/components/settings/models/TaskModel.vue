<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { modelProfile } from '@/app/ai/models'
import { useModelRoleAssignments } from '@/app/ai/models/settings/assignments'
import type { AIModelRole } from '@/app/ai/models/types'
import { modelLine, type ModelLine } from '@/components/chat/models/lines'

import ModelPicker from './ModelPicker.vue'

/** The model of a task other than designing: one that was set up, the agent's own, or none. */
const { label, role } = defineProps<{ role: AIModelRole; label: string }>()
const t = useAIMessages()
const { assignmentValue, optionsForRole, updateAssignment } = useModelRoleAssignments(t)

const lines = computed(() =>
  optionsForRole(role).map(({ label: name, value }): ModelLine => {
    const profile = modelProfile(value)
    return profile ? modelLine(profile, t.value.agentGroupKalka) : { key: value, name }
  })
)
</script>

<template>
  <ModelPicker
    :label="label"
    :lines="lines"
    :chosen="assignmentValue(role)"
    @choose="updateAssignment(role, $event)"
  />
</template>
