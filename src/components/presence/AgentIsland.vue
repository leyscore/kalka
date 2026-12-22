<script setup lang="ts">
import { computed } from 'vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { shownAgent } from '@/app/ai/chat/team'
import { useEditorStore } from '@/app/editor/active-store'
import { pickCallsign } from '@/app/presence/callsigns'
import { follow, presenceOf } from '@/app/presence/registry'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { closeLeftIsland, leftIslandOpen } from '@/app/shell/workspace/islands'

import AgentFaces from './AgentFaces.vue'
import AgentInbox from './AgentInbox.vue'
import type { AgentFace } from './faces'
import { useAgentFaces } from './useAgentFaces'

/**
 * The document's agents in the corner of the full-screen canvas. A face opens that agent's
 * conversation above it and closes it again; an agent connected from outside talks elsewhere, so
 * its face goes to where it works.
 */
const store = useEditorStore()
const faces = useAgentFaces(store)
const shown = shownAgent(store)
const { activePanel, show } = useLeftPanel()

const open = computed(() => {
  if (!leftIslandOpen.value || activePanel.value !== 'ai') return null
  return faces.value.find(({ conversation }) => conversation?.agent === shown.value)?.name ?? null
})

function openConversation(agent: string | null) {
  shown.value = agent
  store.state.variablesOpen = false
  show('ai')
  leftIslandOpen.value = true
}

function choose({ conversation, name }: AgentFace) {
  if (open.value === name) closeLeftIsland()
  else if (conversation) openConversation(conversation.agent)
  else {
    const agent = presenceOf(store).agents.value.find((present) => present.name === name)
    if (agent) follow(store, { kind: 'agent', agentId: agent.id })
  }
}

/** An agent joins with its first task: its name waits in the field for what it should do. */
function add() {
  const taken = new Set(faces.value.map(({ name }) => name))
  openConversation(null)
  queueChatPrompt(store, `@${pickCallsign(taken)} `, { draft: true })
}
</script>

<template>
  <AgentFaces :faces="faces" :open="open" @choose="choose" @add="add">
    <AgentInbox review-only />
  </AgentFaces>
</template>
