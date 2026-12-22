<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { maxAgents } from '@/app/ai/chat/team'
import AddAgent from '@/components/chat/AddAgent.vue'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import type { AgentTab } from '@/components/chat/panel/useAgentTeam'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { agentTabsTheme } from '@/theme/chat/conversations'

/**
 * The document's agents, one under the other: who, on what, and whether they work, wait or have
 * something to show. The one chosen has its conversation below.
 */
const { tabs, selected } = defineProps<{ tabs: readonly AgentTab[]; selected: string | null }>()
const emit = defineEmits<{ select: [name: string | null]; close: [name: string] }>()

const t = useAIMessages()
const classes = slotClasses(agentTabsTheme())
const working = computed(() => tabs.filter(({ state }) => state === 'working').length)
const states = computed<Record<AgentTab['state'], string>>(() => ({
  ready: t.value.agentReady,
  working: t.value.agentWorking,
  waiting: t.value.agentWaiting,
  review: t.value.inboxToReview,
  stopped: t.value.turnStopped
}))
</script>

<template>
  <div :class="classes.root" data-slot="agent-team">
    <header :class="classes.head">
      <span :class="classes.heading">{{ t.agentsAtWork }}</span>
      <span
        :class="classes.count"
        data-slot="agents-working"
        :aria-label="t.agentsWorkingOf({ count: working, max: maxAgents() })"
        role="status"
        >{{ working }}/{{ maxAgents() }}</span
      >
      <AddAgent>
        <IconButton size="sm" :label="t.addAgent" data-test-id="chat-add-agent">
          <icon-hugeicons-plus :class="classes.icon" />
        </IconButton>
      </AddAgent>
    </header>
    <div
      role="tablist"
      aria-orientation="vertical"
      :aria-label="t.agentTabs"
      :class="classes.list"
      data-slot="agent-tabs"
    >
      <div
        v-for="tab in tabs"
        :key="tab.name ?? ''"
        :class="classes.item"
        :data-active="selected === tab.name || undefined"
        :data-working="tab.state === 'working' || undefined"
      >
        <button
          type="button"
          role="tab"
          :class="classes.tab"
          :aria-selected="selected === tab.name"
          :data-agent="tab.name ?? 'main'"
          @click="emit('select', tab.name)"
        >
          <AgentCreature
            :seed="tab.label"
            :class="classes.creature"
            :data-state="tab.state"
            :style="{ color: tab.color }"
          />
          <span :class="classes.text">
            <span :class="classes.name">{{ tab.label }}</span>
            <span v-if="tab.note" :class="classes.note">{{ tab.note }}</span>
          </span>
          <span
            :class="classes.state"
            :data-state="tab.state"
            :data-closes="tab.name !== null || undefined"
            >{{ states[tab.state] }}</span
          >
        </button>
        <IconButton
          v-if="tab.name"
          :class="classes.close"
          :label="t.closeAgent({ name: tab.name })"
          @click="emit('close', tab.name)"
        >
          <icon-hugeicons-cancel-01 :class="classes.icon" />
        </IconButton>
      </div>
    </div>
  </div>
</template>
