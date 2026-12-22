<script setup lang="ts">
import { DialogDescription, DialogTitle } from 'reka-ui'

import { DEFAULT_CALLSIGN } from '@/app/presence/callsigns'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import { welcomeScreen } from '@/theme/onboarding'

/**
 * One turn of the welcome's conversation: what the person just answered, then what Pebble asks
 * next. The answers it takes come under it, through the slot.
 */
const {
  ask,
  said = null,
  more = null
} = defineProps<{
  ask: string
  /** The person's last answer, on their side of the conversation. */
  said?: string | null
  /** A sentence under the question. */
  more?: string | null
}>()
const ui = welcomeScreen()
</script>

<template>
  <div :class="ui.turn()">
    <p v-if="said" :class="ui.said()" data-test-id="welcome-said">{{ said }}</p>
    <div :class="ui.question()">
      <AgentCreature :seed="DEFAULT_CALLSIGN" :class="ui.pebble()" />
      <div :class="ui.words()">
        <DialogTitle tabindex="-1" :class="ui.title()">{{ ask }}</DialogTitle>
        <DialogDescription v-if="more" :class="ui.intro()">{{ more }}</DialogDescription>
      </div>
    </div>
    <div :class="ui.answer()"><slot /></div>
  </div>
</template>
