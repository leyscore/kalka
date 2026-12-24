import type { ShallowRef } from 'vue'

import { computeContentBounds } from '@kalka/core/io'
import type { Color } from '@kalka/scene-graph/primitives'
import { randomHex } from '@kalka/scene-graph/random'

import type { RemotePeer } from '@/app/collab/types'
import type { EditorStore } from '@/app/editor/active-store'
import { trackAgentTask } from '@/app/presence/tasks'

import { pickCallsign } from './callsigns'
import { pickAgentColor } from './colors'
import { showCursors, type TrackedCursor } from './cursor-motion'
import { createFollower, type Followed, type Follower } from './following'
import {
  agentPage,
  colorsShown,
  createDocumentRoom,
  figureOf,
  findOwnAgent,
  isAtWork,
  ownColor,
  roomAgentColor,
  roomMembers,
  type DocumentRoom,
  type Figure,
  type RoomMember
} from './room'
import { MAX_NAME_LENGTH } from './schema'
import type { AgentKind, AgentPresence, FollowTarget } from './types'

/**
 * Who is around a document and where: the agents this app runs, the room's other people with
 * theirs, and whom the view follows. Every change goes through here, so the cursors on the canvas
 * and a following view keep up with it. The people and agents are in `./room.ts`, and what
 * following does in `./following.ts`.
 */
export interface Presence extends Readonly<DocumentRoom> {
  readonly following: Readonly<ShallowRef<FollowTarget | null>>
  /** The page following last put on screen. */
  readonly followPage: string | null
}

interface PresenceEntry {
  room: DocumentRoom
  follower: Follower
  view: Presence
}

const entries = new WeakMap<EditorStore, PresenceEntry>()

function entryOf(store: EditorStore): PresenceEntry {
  const known = entries.get(store)
  if (known) return known

  const room = createDocumentRoom()
  const follower = createFollower(store, room)
  const entry: PresenceEntry = {
    room,
    follower,
    view: {
      ...room,
      following: follower.target,
      get followPage() {
        return follower.page
      }
    }
  }
  entries.set(store, entry)
  store.onEditorEvent('page:changed', () => {
    follower.pageChanged()
    refresh(store)
  })
  store.onEditorEvent('viewport:changed', (viewport, previous) =>
    follower.viewportChanged(viewport.zoom !== previous.zoom)
  )
  return entry
}

export function presenceOf(store: EditorStore): Presence {
  return entryOf(store).view
}

/** Someone's cursor, or null when they show none. */
function cursorOf(room: DocumentRoom, member: RoomMember): TrackedCursor | null {
  if (member.kind === 'person') {
    const { cursor, selection } = member.person
    return cursor ? { ...cursor, ...figureOf(room, member), selection } : null
  }
  const { cursor, selection, outline, working } = member.agent
  // An agent that builds shows as the badge on its layers, not as a cursor crossing them.
  if (!cursor || !isAtWork(member.agent) || working?.length) return null
  return { ...figureOf(room, member), x: cursor.x, y: cursor.y, selection, outline }
}

function cursorPage(member: RoomMember): string | undefined {
  return (member.kind === 'person' ? member.person : member.agent).cursor?.pageId
}

/** Redraws the cursors on the page on screen and lets following react to what changed. */
function refresh(store: EditorStore): void {
  const { room, follower } = entryOf(store)
  const cursors: TrackedCursor[] = []
  for (const member of roomMembers(room)) {
    if (cursorPage(member) !== store.state.currentPageId) continue
    const cursor = cursorOf(room, member)
    if (cursor) cursors.push(cursor)
  }
  showCursors(store, cursors)
  follower.update()
}

export function setPeers(store: EditorStore, peers: readonly RemotePeer[]): void {
  entryOf(store).room.peers.value = peers
  refresh(store)
}

/** Puts our agents in the person's room color, or back in their own outside a room. */
export function setOwnerColor(store: EditorStore, color: Color | null): void {
  entryOf(store).room.ownerColor.value = color
  refresh(store)
}

export function localAgentColor(store: EditorStore): Color {
  return ownColor(entryOf(store).room)
}

export function ownAgentColor(store: EditorStore, agent: Pick<AgentPresence, 'color'>): Color {
  return roomAgentColor(entryOf(store).room, agent, null)
}

/** The color for a name the chat mentions, which may belong to no agent any more. */
export function namedAgentColor(store: EditorStore, name: string): Color {
  const { room } = entryOf(store)
  const named = room.agents.value.find((agent) => agent.name === name)
  return roomAgentColor(room, named ?? {}, null)
}

export function peerAgentColor(peer: RemotePeer, agent: Pick<AgentPresence, 'color'>): Color {
  return agent.color ?? peer.color
}

/** Who is on each page. It reads reactive state, so a computed around it stays current. */
export function presenceByPage(store: EditorStore): Map<string, Figure[]> {
  const { room } = entryOf(store)
  const pages = new Map<string, Figure[]>()
  for (const member of roomMembers(room)) {
    const pageId = member.kind === 'person' ? cursorPage(member) : agentPage(member.agent)
    if (!pageId) continue
    const onPage = pages.get(pageId) ?? []
    pages.set(pageId, onPage)
    onPage.push(figureOf(room, member))
  }
  return pages
}

/** Keeps the view on a person or an agent; null stops. */
export function follow(store: EditorStore, target: FollowTarget | null): void {
  entryOf(store).follower.choose(target)
}

export function followedBy(store: EditorStore): Followed | null {
  return entryOf(store).follower.followed()
}

/** Turning Follow agents on takes the view to an agent already at work. */
export function followWorkingAgents(store: EditorStore): void {
  entryOf(store).follower.update()
}

/** Centers the view on something an agent made without ending the person's following. */
export function centerViewForAgent(store: EditorStore, x: number, y: number, zoom: number): void {
  entryOf(store).follower.moveView(() => store.centerOn(x, y, zoom))
}

/** Our end of one agent's presence, for whatever runs it. */
export type AgentHandle = ReturnType<typeof addAgent>

/** What an agent may change of itself. */
type AgentUpdate = Partial<Omit<AgentPresence, 'id' | 'name' | 'kind'>>

function givenName(name: string | undefined): string | undefined {
  return name?.trim().slice(0, MAX_NAME_LENGTH) || undefined
}

function updateOwnAgent(
  store: EditorStore,
  agentId: string,
  change: (agent: AgentPresence) => AgentPresence | null
): void {
  const { agents } = entryOf(store).room
  agents.value = agents.value.flatMap((agent) =>
    agent.id === agentId ? (change(agent) ?? []) : agent
  )
  refresh(store)
}

export function renameAgent(store: EditorStore, agentId: string, name: string): void {
  const next = givenName(name)
  if (next) updateOwnAgent(store, agentId, (agent) => ({ ...agent, name: next }))
}

/**
 * Brings an agent into the document, at rest until its first update. Unless the person chose a
 * `name`, it gets a callsign that no agent in the room goes by.
 */
export function addAgent(store: EditorStore, kind: AgentKind, model?: string, name?: string) {
  const { room } = entryOf(store)
  const names = new Set<string>()
  for (const member of roomMembers(room)) {
    if (member.kind === 'agent') names.add(member.agent.name)
  }
  // Alone, an agent reads as its owner's; beside others, each one needs a color to tell it by, and one the
  // person named keeps the color of its name.
  const color =
    room.agents.value.length > 0 || (kind === 'chat' && name)
      ? pickAgentColor(colorsShown(room), name)
      : undefined
  const added: AgentPresence = {
    id: randomHex(8),
    name: givenName(name) ?? pickCallsign(names),
    kind,
    model,
    status: 'idle',
    ...(color && { color })
  }
  room.agents.value = [...room.agents.value, added]

  return {
    id: added.id,
    kind,
    get name(): string {
      return findOwnAgent(room, added.id)?.name ?? added.name
    },
    update(patch: AgentUpdate): void {
      const before = findOwnAgent(room, added.id)
      if (!before) return
      const after = { ...before, ...patch }
      trackAgentTask(store.graph, before, after)
      updateOwnAgent(store, added.id, () => after)
    },
    remove(): void {
      updateOwnAgent(store, added.id, () => null)
    }
  }
}

/**
 * The presence of an agent working on `nodeIds`: the page that holds them, which need not be the
 * one its run began on, a cursor at their top left corner, and the layers outlined. Null once
 * none of them is left.
 */
export function agentPlacement(
  store: EditorStore,
  nodeIds: readonly string[],
  fallbackPageId: string
): Pick<AgentPresence, 'pageId' | 'cursor' | 'selection' | 'outline'> | null {
  const { graph } = store
  const selection = nodeIds.filter((id) => graph.hasNode(id))
  const bounds = computeContentBounds(graph, selection)
  if (!bounds) return null
  const page = graph.closest(selection[0], (node) => node.type === 'CANVAS')
  const pageId = page?.id ?? fallbackPageId
  return {
    pageId,
    cursor: { x: bounds.minX, y: bounds.minY, pageId },
    selection,
    outline: undefined
  }
}
