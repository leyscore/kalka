<script setup lang="ts">
import { computed } from 'vue'

import { useAgentsMessages } from '@kalka/vue'

import {
  automaticAgents,
  openAutomaticAgentCard,
  type AgentMoment,
  type AutomaticAgent
} from '@/app/automatic-agents/settings'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { automaticAgentsTheme } from '@/theme/chat/conversations'

import { useExampleAgents } from './examples'

/**
 * The person's automatic agents: each row opens its card, and its play button sets it to work on
 * the document now. With none yet, a line says what one is for.
 */
const emit = defineEmits<{ run: [agent: AutomaticAgent] }>()

const t = useAgentsMessages()
const classes = slotClasses(automaticAgentsTheme())

const moments = computed<Record<AgentMoment, string>>(() => ({
  ready: t.value.whenReady,
  request: t.value.whenRequest,
  morning: t.value.whenMorning
}))
const examples = useExampleAgents()
</script>

<template>
  <section :class="classes.root" :aria-label="t.heading" data-slot="automatic-agents">
    <header :class="classes.head">
      <h3 :class="classes.heading">{{ t.heading }}</h3>
      <IconButton
        size="sm"
        :label="t.add"
        data-test-id="automatic-agent-add"
        @click="openAutomaticAgentCard()"
      >
        <icon-hugeicons-plus :class="classes.icon" />
      </IconButton>
    </header>
    <ul v-if="automaticAgents.length > 0" :class="classes.list">
      <li v-for="agent in automaticAgents" :key="agent.id" :class="classes.item">
        <button
          type="button"
          :class="classes.row"
          :aria-label="t.edit({ name: agent.name })"
          :data-agent="agent.name"
          data-slot="automatic-agent"
          @click="openAutomaticAgentCard(agent)"
        >
          <AgentCreature :seed="agent.name" :class="classes.creature" own-color />
          <span :class="classes.text">
            <span :class="classes.name">{{ agent.name }}</span>
            <span :class="classes.when">{{ moments[agent.when] }}</span>
          </span>
        </button>
        <IconButton
          size="sm"
          :class="classes.run"
          :label="t.run({ name: agent.name })"
          @click="emit('run', agent)"
        >
          <icon-hugeicons-play class="size-3.5" />
        </IconButton>
      </li>
    </ul>
    <button v-else type="button" :class="classes.empty" @click="openAutomaticAgentCard()">
      <span :class="classes.emptyFaces" aria-hidden="true">
        <AgentCreature
          v-for="{ name } in examples"
          :key="name"
          :seed="name"
          :class="classes.emptyFace"
          own-color
        />
      </span>
      {{ t.emptyHint }}
    </button>
  </section>
</template>
