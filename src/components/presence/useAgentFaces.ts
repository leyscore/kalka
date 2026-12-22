import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import { currentPermission } from '@/app/ai/acp/permission'
import { isChatWorking, teamOf } from '@/app/ai/chat/team'
import { pendingQuestions } from '@/app/ai/questions/queue'
import { leadAgentName } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { agentNameColor } from '@/app/presence/colors'
import { finishedWork } from '@/app/presence/finished'
import { namedAgentColor, presenceOf } from '@/app/presence/registry'

import type { AgentFace, AgentFaceState } from './faces'

/**
 * Every agent of a document as a face: the main chat's first, then those the person named, then
 * the ones connected from outside, which have no conversation here. One that asked something or
 * needs a permission waits; one whose screens nobody looked at yet has work to review.
 */
export function agentFacesOf(store: EditorStore): AgentFace[] {
  const present = presenceOf(store).agents.value
  const team = teamOf(store).value
  const lead = leadAgentName(store)
  const outside = present.filter(({ kind, name }) => kind === 'mcp' && name !== lead)
  const names = new Set([lead, ...team.map(({ name }) => name), ...outside.map(({ name }) => name)])
  const colors = new Map<string, Color | undefined>(present.map(({ color, name }) => [name, color]))

  // Questions carry the asker's name when the host knows it; the others are the main agent's.
  const asking = new Set(
    pendingQuestions.value.map(({ agent }) => (agent && names.has(agent) ? agent : lead))
  )
  if (currentPermission.value) asking.add(lead)
  const toReview = new Set(finishedWork(store).value.map(({ agentName }) => agentName))

  const stopped = new Set(team.filter(({ failure }) => failure.value).map(({ name }) => name))

  const stateOf = (name: string, working: boolean): AgentFaceState => {
    if (asking.has(name)) return 'waiting'
    if (working) return 'working'
    if (stopped.has(name)) return 'stopped'
    return toReview.has(name) ? 'review' : 'ready'
  }
  const atWork = (name: string) =>
    present.some((agent) => agent.name === name && agent.status !== 'idle')
  const face = (name: string, conversation: AgentFace['conversation'], working: boolean) => ({
    name,
    conversation,
    state: stateOf(name, working),
    color: colorToCSS(
      colors.get(name) ??
        (conversation?.agent ? agentNameColor(name) : namedAgentColor(store, name))
    )
  })
  return [
    face(lead, { agent: null }, atWork(lead)),
    ...team.map(({ chat, name }) => face(name, { agent: name }, isChatWorking(chat.status))),
    ...outside.map(({ name }) => face(name, null, atWork(name)))
  ]
}

export const useAgentFaces = (store: EditorStore) => computed(() => agentFacesOf(store))
