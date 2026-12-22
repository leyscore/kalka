<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatCardTheme } from '@/theme/chat/card'
import type { AgentBannerState } from '@/theme/chat/sky'

/** The top of a conversation floating over the canvas: whose it is, what they do, and close. */
const {
  leaves = false,
  color,
  name,
  state,
  status
} = defineProps<{
  name: string
  /** The agent's color, as a CSS color. */
  color: string
  state: AgentBannerState
  /** One short line, such as "Composing the hero" or "Waiting for you". */
  status: string
  /** Whether the agent can leave the document, which ends its conversation. */
  leaves?: boolean
}>()
const emit = defineEmits<{ close: []; leave: [] }>()

const t = useAIMessages()
const classes = slotClasses(chatCardTheme())
</script>

<template>
  <header :class="classes.root" data-slot="chat-card-header" :data-state="state">
    <AgentCreature :seed="name" :class="classes.creature" :data-state="state" :style="{ color }" />
    <span :class="classes.name">{{ name }}</span>
    <span :class="classes.status" :data-state="state" role="status">{{ status }}</span>
    <IconButton
      v-if="leaves"
      size="sm"
      :label="t.agentLeaves({ agent: name })"
      data-test-id="chat-card-leave"
      @click="emit('leave')"
    >
      <icon-hugeicons-user-remove-01 :class="classes.icon" />
    </IconButton>
    <IconButton
      size="sm"
      :label="t.closeConversation"
      data-test-id="chat-card-close"
      @click="emit('close')"
    >
      <icon-hugeicons-cancel-01 :class="classes.icon" />
    </IconButton>
  </header>
</template>
