<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { useCollaborationMessages, useInlineRename } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'
import { slotClasses } from '@/components/ui/styles'
import { presenceList } from '@/theme/collaboration/presence'

import FollowButton from './FollowButton.vue'
import type { PresenceAgentRow } from './rows'

/** One agent under the person who runs it: its name, which its owner can change, and its work. */
const { agent, ownerColor, following } = defineProps<{
  agent: PresenceAgentRow
  ownerColor: Color
  following: FollowTarget | null
}>()
const emit = defineEmits<{
  follow: [target: FollowTarget | null]
  rename: [agentId: string, name: string]
}>()

const messages = useCollaborationMessages()
const classes = slotClasses(presenceList())
const naming = useInlineRename<string>((agentId, name) => emit('rename', agentId, name))

const activity = computed(() => {
  const { agentThinking, agentEditing, agentIdle } = messages.value
  const doing = { thinking: agentThinking, editing: agentEditing, idle: agentIdle }[agent.status]
  // A page's name is the document's own words, so it is set apart from the translated ones.
  return agent.page ? `${doing} · ${agent.page}` : doing
})

function startNaming(): void {
  naming.start(agent.id, agent.name)
}

function focusWhenShown(input: unknown): void {
  if (input instanceof HTMLInputElement) void naming.focusInput(input)
}
</script>

<template>
  <li data-slot="agent" :class="classes.agent">
    <icon-hugeicons-sparkle
      :class="classes.agentIcon"
      :style="{ color: colorToCSS(agent.color ?? ownerColor) }"
    />
    <input
      v-if="naming.editingId.value === agent.id"
      :ref="focusWhenShown"
      :value="agent.name"
      :aria-label="messages.agentName"
      :class="classes.agentNameInput"
      @keydown.stop="naming.onKeydown"
      @blur="naming.commit(agent.id, $event)"
    />
    <button
      v-else-if="agent.renamable"
      type="button"
      :class="classes.agentName"
      :aria-label="messages.renameAgent({ name: agent.name })"
      @click="startNaming"
      @keydown.enter.prevent="startNaming"
    >
      {{ agent.name }}
    </button>
    <span v-else :class="classes.agentName">{{ agent.name }}</span>
    <span :class="classes.activity">{{ activity }}</span>
    <FollowButton
      :target="{ kind: 'agent', agentId: agent.id }"
      :name="agent.name"
      :following="following"
      @follow="emit('follow', $event)"
    />
  </li>
</template>
