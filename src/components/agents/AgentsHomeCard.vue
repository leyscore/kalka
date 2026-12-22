<script setup lang="ts">
import { useAgentsMessages } from '@kalka/vue'

import { automaticAgents, openAutomaticAgentCard } from '@/app/automatic-agents/settings'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { agentsHomeCardTheme } from '@/theme/chat/conversations'

import { useExampleAgents } from './examples'

/**
 * At the bottom of Home's sidebar: what an automatic agent is for, under the faces of the
 * person's own, or of four examples until there is one.
 */
const MAX_FACES = 5

const t = useAgentsMessages()
const classes = slotClasses(agentsHomeCardTheme())
const examples = useExampleAgents()
</script>

<template>
  <section :class="classes.root" :aria-label="t.heading" data-test-id="home-agents">
    <div v-if="automaticAgents.length > 0" :class="classes.faces">
      <Tip
        v-for="agent in automaticAgents.slice(0, MAX_FACES)"
        :key="agent.id"
        side="top"
        :label="agent.name"
      >
        <button
          type="button"
          class="cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-panel-focus"
          :aria-label="t.edit({ name: agent.name })"
          @click="openAutomaticAgentCard(agent)"
        >
          <AgentCreature :seed="agent.name" :class="classes.face" own-color />
        </button>
      </Tip>
    </div>
    <div v-else :class="classes.faces" aria-hidden="true">
      <AgentCreature
        v-for="{ name } in examples"
        :key="name"
        :seed="name"
        :class="classes.face"
        own-color
      />
    </div>
    <span :class="classes.title">{{ t.homeTitle }}</span>
    <span :class="classes.hint">{{ t.homeHint }}</span>
    <AppButton
      variant="soft"
      :class="classes.action"
      data-test-id="home-agents-add"
      @click="openAutomaticAgentCard()"
    >
      {{ t.add }}
    </AppButton>
  </section>
</template>
