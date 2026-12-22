<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import AddAgent from '@/components/chat/AddAgent.vue'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { agentFacesTheme } from '@/theme/presence/faces'

import type { AgentFace, AgentFaceState } from './faces'

/**
 * A document's agents as their faces, the one whose conversation is open pressed. The first that
 * waits on the person is named beside them, so nobody has to look for who asked.
 */
const { faces, open = null } = defineProps<{
  faces: readonly AgentFace[]
  /** The name of the agent whose conversation shows; none when it is closed. */
  open?: string | null
}>()
const emit = defineEmits<{ choose: [face: AgentFace]; added: [name: string] }>()
defineSlots<{ default?: () => unknown }>()

const t = useAIMessages()
const classes = slotClasses(agentFacesTheme())

const waiting = computed(() => faces.find(({ state }) => state === 'waiting'))
const statuses = computed<Record<AgentFaceState, string>>(() => ({
  ready: t.value.agentReady,
  working: t.value.agentWorking,
  waiting: t.value.agentWaiting,
  review: t.value.inboxToReview,
  stopped: t.value.turnStopped
}))
const labelOf = ({ name, state }: AgentFace) => `${name}, ${statuses.value[state]}`
</script>

<template>
  <div :class="classes.root" role="group" :aria-label="t.agentTabs" data-slot="agent-faces">
    <Tip v-for="face in faces" :key="face.name" :label="labelOf(face)" side="top">
      <button
        type="button"
        :class="classes.face"
        :aria-label="labelOf(face)"
        :aria-pressed="open === face.name"
        :data-agent="face.name"
        :data-state="face.state"
        data-slot="agent-face"
        @click="emit('choose', face)"
      >
        <AgentCreature
          :seed="face.name"
          :class="classes.creature"
          :data-state="face.state"
          :style="{ color: face.color }"
        />
        <span aria-hidden="true" :class="classes.dot" :data-state="face.state" />
      </button>
    </Tip>
    <button
      v-if="waiting"
      type="button"
      :class="classes.waiting"
      data-slot="agent-faces-waiting"
      @click="emit('choose', waiting)"
    >
      {{ t.agentWaitsForYou({ agent: waiting.name }) }}
    </button>
    <slot />
    <AddAgent side="top" @added="emit('added', $event)">
      <IconButton :label="t.addAgent" :class="classes.add" data-test-id="agent-faces-add">
        <icon-hugeicons-plus :class="classes.addIcon" />
      </IconButton>
    </AddAgent>
  </div>
</template>
