<script setup lang="ts">
import { computed } from 'vue'

import { inviteAgent } from '@/app/ai/chat/invite'
import { shownAgent } from '@/app/ai/chat/team'
import { useEditorStore } from '@/app/editor/active-store'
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

function add() {
  openConversation(null)
  inviteAgent(
    store,
    faces.value.map(({ name }) => name)
  )
}
</script>

<template>
  <AgentFaces :faces="faces" :open="open" @choose="choose" @add="add">
    <AgentInbox review-only />
  </AgentFaces>
</template>
