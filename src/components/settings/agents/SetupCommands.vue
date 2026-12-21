<script setup lang="ts">
import { useCommonMessages } from '@kalka/vue'

import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import { agentSetup } from '@/theme/settings/agents'

/** What to run in a terminal where Kalka cannot do it. */
const { label, commands } = defineProps<{ label: string; commands: string[] }>()
const common = useCommonMessages()
const ui = agentSetup()
</script>

<template>
  <template v-if="commands.length">
    <p :class="ui.words()">{{ label }}</p>
    <AppCopyField
      v-for="command in commands"
      :key="command"
      :copy-label="common.copy"
      :copied-label="common.copied"
      :value="command"
    />
  </template>
</template>
