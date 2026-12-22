<script setup lang="ts">
import { ref } from 'vue'

import { useI18n } from '@kalka/vue'

import AgentCreature from '@/components/chat/AgentCreature.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import { otherAgentsTheme } from '@/theme/chat/header'

/** An agent at work in the document, beside the one on screen. */
export interface OtherAgent {
  id: string
  name: string
  /** What it says it is doing, from `set_status`; empty while it has not said. */
  note: string
  /** Its color, as a CSS color. */
  color: string
}

/** The other agents at work, folded into one chip, whose list names each and goes to it. */
const { agents } = defineProps<{ agents: readonly OtherAgent[] }>()
const emit = defineEmits<{ show: [agentId: string] }>()

/** Dots the chip shows; the count says how many there are in all. */
const MAX_DOTS = 3

const { ai, collaboration } = useI18n()
const classes = slotClasses(otherAgentsTheme())
const popover = usePopoverUI({ content: classes.list })
const open = ref(false)

function show(agentId: string) {
  open.value = false
  emit('show', agentId)
}
</script>

<template>
  <AppPopover
    v-model:open="open"
    align="end"
    :offset="6"
    :surface="popover.content"
    data-test-id="chat-other-agents-list"
  >
    <template #trigger>
      <button
        type="button"
        :class="classes.chip"
        :aria-label="ai.otherAgentsWorking({ count: agents.length })"
        data-test-id="chat-other-agents"
      >
        <span aria-hidden="true" :class="classes.dots">
          <span
            v-for="agent in agents.slice(0, MAX_DOTS)"
            :key="agent.id"
            :class="classes.dot"
            :style="{ background: agent.color }"
          />
        </span>
        +{{ agents.length }}
      </button>
    </template>
    <button
      v-for="agent in agents"
      :key="agent.id"
      type="button"
      :class="classes.row"
      :aria-label="collaboration.follow({ name: agent.name })"
      @click="show(agent.id)"
    >
      <span :class="classes.tile" :style="{ background: agent.color }">
        <AgentCreature :seed="agent.name" :class="classes.creature" />
      </span>
      <span :class="classes.name">{{ agent.name }}</span>
      <span :class="classes.note">{{ agent.note || ai.agentWorking }}</span>
      <icon-hugeicons-view aria-hidden="true" :class="classes.show" />
    </button>
  </AppPopover>
</template>
