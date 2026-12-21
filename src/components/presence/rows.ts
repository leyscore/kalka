import type { Color } from '@kalka/scene-graph/primitives'

import { roomPicture } from '@/app/collab/avatar'
import type { RemotePeer } from '@/app/collab/types'
import { agentPage, isAtWork } from '@/app/presence/room'
import type { AgentPresence } from '@/app/presence/types'

/** An agent as a list of people shows it, under the person who runs it. */
export interface PresenceAgentRow extends Pick<AgentPresence, 'id' | 'name' | 'color' | 'status'> {
  /** The name of the page it works on. */
  page?: string
  /** Only your own agents take another name. */
  renamable: boolean
}

/** What a person looks like to everyone. */
interface Person {
  name: string
  color: Color
  /** A photo, or a pixel creature. */
  picture: string
}

export interface PresencePersonRow extends Person {
  /** Absent for yourself, whom you cannot follow. */
  clientId?: number
  agents: PresenceAgentRow[]
}

/** You, with the picture this device keeps and the agents this app runs. */
export interface PresenceSelf extends Person {
  agents: readonly AgentPresence[]
}

type PageName = (pageId: string) => string | undefined

/** You first, then the others, whichever list they are for. */
function everyone(
  { agents, ...self }: PresenceSelf,
  peers: readonly RemotePeer[],
  agentRows: (agents: readonly AgentPresence[], own: boolean) => PresenceAgentRow[]
): PresencePersonRow[] {
  const others = peers.map((peer) => ({
    clientId: peer.clientId,
    name: peer.name,
    color: peer.color,
    picture: roomPicture(peer),
    agents: agentRows(peer.agents, false)
  }))
  return [{ ...self, agents: agentRows(agents, true) }, ...others]
}

function agentRow(
  { id, name, color, status }: AgentPresence,
  renamable: boolean,
  page?: string
): PresenceAgentRow {
  return { id, name, color, status, page, renamable }
}

/** Everyone in the room, each with the agents they run and the page those work on. */
export function presenceRows(
  self: PresenceSelf,
  peers: readonly RemotePeer[],
  pageName: PageName
): PresencePersonRow[] {
  return everyone(self, peers, (agents, own) =>
    agents.map((agent) => {
      const workplace = isAtWork(agent) ? agent.cursor : undefined
      return agentRow(agent, own, workplace && pageName(workplace.pageId))
    })
  )
}

/**
 * The people on one page, each with only the agents they run there: collaborators whose cursor is
 * on it, and anyone, you included, whose agents work there.
 */
export function pagePresenceRows(
  self: PresenceSelf,
  peers: readonly RemotePeer[],
  pageId: string
): PresencePersonRow[] {
  const pointing = new Set(
    peers.filter((peer) => peer.cursor?.pageId === pageId).map((peer) => peer.clientId)
  )
  return everyone(self, peers, (agents) =>
    agents.filter((agent) => agentPage(agent) === pageId).map((agent) => agentRow(agent, false))
  ).filter(
    ({ agents, clientId }) =>
      agents.length > 0 || (clientId !== undefined && pointing.has(clientId))
  )
}
