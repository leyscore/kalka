<script setup lang="ts">
import AgentCreature from '@/components/chat/AgentCreature.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatSkyTheme, type AgentBannerState } from '@/theme/chat/sky'

/** The agent as the welcome presents it: its creature in a glass tile, its name, what it is doing. */
const { name, color, state, status } = defineProps<{
  name: string
  /** The agent's color, as a CSS color. */
  color: string
  state: AgentBannerState
  /** One short line, such as "Composing the hero" or "Waiting for you". */
  status: string
}>()

const classes = slotClasses(chatSkyTheme())
</script>

<template>
  <div :class="classes.agent" data-slot="chat-agent-banner" :data-state="state">
    <span :class="classes.tile">
      <AgentCreature
        :seed="name"
        :class="classes.creature"
        :data-state="state"
        :style="{ color }"
      />
    </span>
    <div :class="classes.text">
      <span :class="classes.name">{{ name }}</span>
      <span :class="classes.status" role="status">
        <span aria-hidden="true" :class="classes.dot" :data-state="state" />
        <span :class="classes.statusText">{{ status }}</span>
      </span>
    </div>
    <span v-if="state === 'working'" aria-hidden="true" :class="classes.progress">
      <span :class="classes.liquid" />
    </span>
  </div>
</template>
