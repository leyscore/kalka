import { shallowRef, type ShallowRef } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'

import type { RemotePeer } from '@/app/collab/types'

import type { AgentPresence } from './types'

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

/** An agent beside the collaborator who runs it, who is null for one of ours. */
export interface RoomAgent {
  agent: AgentPresence
  owner: RemotePeer | null
}

export type RoomMember = ({ kind: 'agent' } & RoomAgent) | { kind: 'person'; person: RemotePeer }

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

/** The agent with this id. Ours win, so no peer can stand in for one by reusing its id. */
export function findRoomAgent(room: DocumentRoom, agentId: string): RoomAgent | undefined {
  const own = findOwnAgent(room, agentId)
  if (own) return { agent: own, owner: null }
  for (const owner of room.peers.value) {
    const agent = owner.agents.find((candidate) => candidate.id === agentId)
    if (agent) return { agent, owner }
  }
  return undefined
}

export function findPerson(room: DocumentRoom, clientId: number): RemotePeer | undefined {
  return room.peers.value.find((person) => person.clientId === clientId)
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

export function isAtWork(agent: AgentPresence): boolean {
  return agent.status !== 'idle'
}

/** The page a working agent is on; a resting one is on none. */
export function agentPage(agent: AgentPresence): string | undefined {
  if (!isAtWork(agent)) return undefined
  return agent.pageId ?? agent.cursor?.pageId
}
