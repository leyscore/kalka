import { shallowRef, type ShallowRef } from 'vue'

import type { PresenceCursor } from '@kalka/core/canvas'
import type { Color } from '@kalka/scene-graph/primitives'

import type { RemotePeer } from '@/app/collab/types'

import type { AgentPresence, FollowTarget } from './types'

/** Agents outside a room have no person's color to take, so they show in kalka.design's orange. */
const LONE_AGENT_COLOR: Color = { r: 0.851, g: 0.467, b: 0.341, a: 1 }

type Colored = Pick<AgentPresence, 'color'>

/** Everyone around one document: this app's agents, and the other people with theirs. */
export interface DocumentRoom {
  /** This app's own agents. */
  readonly agents: ShallowRef<readonly AgentPresence[]>
  readonly peers: ShallowRef<readonly RemotePeer[]>
  /** The person's color in the room, or null outside one. */
  readonly ownerColor: ShallowRef<Color | null>
}

/** A collaborator, or an agent beside the collaborator who runs it: null for one of ours. */
export type RoomMember =
  | { kind: 'person'; person: RemotePeer }
  | { kind: 'agent'; agent: AgentPresence; owner: RemotePeer | null }

export function createDocumentRoom(): DocumentRoom {
  return {
    agents: shallowRef<readonly AgentPresence[]>([]),
    peers: shallowRef<readonly RemotePeer[]>([]),
    ownerColor: shallowRef<Color | null>(null)
  }
}

/** Collaborators, each followed by their agents, then our agents: the order they are drawn in. */
export function* roomMembers(room: DocumentRoom): Generator<RoomMember> {
  for (const person of room.peers.value) {
    yield { kind: 'person', person }
    for (const agent of person.agents) yield { kind: 'agent', agent, owner: person }
  }
  for (const agent of room.agents.value) yield { kind: 'agent', agent, owner: null }
}

export function findOwnAgent(room: DocumentRoom, agentId: string): AgentPresence | undefined {
  return room.agents.value.find((agent) => agent.id === agentId)
}

/** Whom a target names. Our agents win, so no peer can stand in for one by reusing its id. */
export function findMember(room: DocumentRoom, target: FollowTarget): RoomMember | undefined {
  if (target.kind === 'agent') {
    const own = findOwnAgent(room, target.agentId)
    if (own) return { kind: 'agent', agent: own, owner: null }
  }
  for (const member of roomMembers(room)) {
    if (member.kind === 'person') {
      if (target.kind === 'person' && member.person.clientId === target.clientId) return member
    } else if (target.kind === 'agent' && member.agent.id === target.agentId) return member
  }
  return undefined
}

/** What our agents show in unless they have a color of their own. */
export function ownColor(room: DocumentRoom): Color {
  return room.ownerColor.value ?? LONE_AGENT_COLOR
}

/** An agent's own color, else that of the person who runs it. */
export function roomAgentColor(
  room: DocumentRoom,
  agent: Colored,
  owner: RemotePeer | null
): Color {
  return agent.color ?? owner?.color ?? ownColor(room)
}

/** Every color someone in the room already shows in. */
export function colorsShown(room: DocumentRoom): Color[] {
  const shown = [ownColor(room)]
  for (const member of roomMembers(room)) {
    shown.push(
      member.kind === 'person'
        ? member.person.color
        : roomAgentColor(room, member.agent, member.owner)
    )
  }
  return shown
}

/** How someone shows on the canvas and in lists. Two can share a name, but never an id. */
export interface Figure extends Pick<PresenceCursor, 'kind' | 'name' | 'color'> {
  id: string
}

export function figureOf(room: DocumentRoom, member: RoomMember): Figure {
  if (member.kind === 'person') {
    const { clientId, name, color } = member.person
    return { kind: 'person', id: `person:${clientId}`, name, color }
  }
  const { id, name } = member.agent
  const color = roomAgentColor(room, member.agent, member.owner)
  return { kind: 'agent', id: `agent:${id}`, name, color }
}

export function isAtWork(agent: AgentPresence): boolean {
  return agent.status !== 'idle'
}

/** The page a working agent is on; a resting one is on none. */
export function agentPage(agent: AgentPresence): string | undefined {
  if (!isAtWork(agent)) return undefined
  return agent.pageId ?? agent.cursor?.pageId
}
