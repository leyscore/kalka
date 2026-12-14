import { shallowRef, type ShallowRef } from 'vue'

import { computeContentBounds } from '@kalka/core/io'
import type { Color, Vector } from '@kalka/scene-graph/primitives'
import { randomHex } from '@kalka/scene-graph/random'

import type { RemotePeer } from '@/app/collab/types'
import type { EditorStore } from '@/app/editor/active-store'
import { trackAgentTask } from '@/app/presence/tasks'
import { appPreferences } from '@/app/settings/preferences/store'

import { pickCallsign } from './callsigns'
import { pickAgentColor } from './colors'
import {
  canAnimate,
  glideViewTo,
  showCursors,
  stopViewGlide,
  type TrackedCursor
} from './cursor-motion'
import { MAX_NAME_LENGTH } from './schema'
import type { AgentKind, AgentPresence, FollowTarget, PersonPoint } from './types'

/**
 * Agents' color outside a room, where there is no collaborator color to inherit: the warm orange of
 * the agent on kalka.design, so its cursor never reads as yours, which is the app's blue.
 */
const SOLO_AGENT_COLOR: Color = { r: 0.851, g: 0.467, b: 0.341, a: 1 }

interface Presence {
  /** Agents running in this app for the document. */
  agents: ShallowRef<readonly AgentPresence[]>
  /** People in the room, with their agents. */
  peers: ShallowRef<readonly RemotePeer[]>
  /** The local collaborator's color while in a room. */
  ownerColor: ShallowRef<Color | null>
  /** Who the viewport follows, if anyone. */
  following: ShallowRef<FollowTarget | null>
  /** The page following put the view on; landing anywhere else means you left. */
  followPage: string | null
  /** The page a follow switch is on its way to, so cursor updates do not restart it. */
  switching: string | null
  /** True while following centers the view; any other viewport change is yours. */
  moving: boolean
  /** Our agents the person stopped following mid-work; following them again waits until they rest. */
  declined: Set<string>
  /** The agent Follow agents started following, which ends when it rests; null for one picked. */
  autoFollowed: string | null
}

const presences = new WeakMap<EditorStore, Presence>()

export function presenceOf(store: EditorStore): Presence {
  const existing = presences.get(store)
  if (existing) return existing
  const presence: Presence = {
    agents: shallowRef([]),
    peers: shallowRef([]),
    ownerColor: shallowRef(null),
    following: shallowRef(null),
    followPage: null,
    switching: null,
    moving: false,
    declined: new Set(),
    autoFollowed: null
  }
  presences.set(store, presence)
  store.onEditorEvent('page:changed', () => {
    stopIfLeftFollowedPage(store)
    refreshCursors(store)
  })
  // Moving the view yourself ends following; zooming on an agent does not, so you can look closer
  // at what it draws and keep being taken along. A page switch restores that page's viewport without
  // this event, so only centering is ours.
  store.onEditorEvent('viewport:changed', (viewport, previous) => {
    const target = presence.following.value
    if (!target || presence.moving) return
    // A person's zoom is part of what is followed, and a page still loading must not land later.
    const zoomed = viewport.zoom !== previous.zoom
    if (zoomed && target.kind === 'agent' && !presence.switching) return
    stopFollowing(store, true)
  })
  return presence
}

/** The color our agents show in: ours in a room, else the AI color. */
export function localAgentColor(store: EditorStore): Color {
  return presenceOf(store).ownerColor.value ?? SOLO_AGENT_COLOR
}

/** The color one of our agents shows in: its own when it has one, else ours. */
export function ownAgentColor(store: EditorStore, agent: Pick<AgentPresence, 'color'>): Color {
  return agent.color ?? localAgentColor(store)
}

/** The color of our agent called `name`, or ours while none goes by it, as the chat shows it. */
export function namedAgentColor(store: EditorStore, name: string): Color {
  const agent = presenceOf(store).agents.value.find((entry) => entry.name === name)
  return agent ? ownAgentColor(store, agent) : localAgentColor(store)
}

/** The color a person's agent shows in: its own when it has one, else its owner's. */
export function peerAgentColor(peer: RemotePeer, agent: Pick<AgentPresence, 'color'>): Color {
  return agent.color ?? peer.color
}

/** Every color on show in the document: ours, people's, and every agent's. */
function colorsInUse(store: EditorStore): Color[] {
  const { agents, peers } = presenceOf(store)
  return [
    localAgentColor(store),
    ...agents.value.map((agent) => ownAgentColor(store, agent)),
    ...peers.value.flatMap((peer) => [
      peer.color,
      ...peer.agents.map((agent) => peerAgentColor(peer, agent))
    ])
  ]
}

/** Someone working on a page, as page lists show them. */
export interface PagePresenceEntry {
  /** Stable per person or agent; names can repeat, such as two people named Anonymous. */
  id: string
  kind: 'person' | 'agent'
  name: string
  color: Color
}

/** The page an agent is working on, or undefined while it is idle. */
export function agentPage(agent: AgentPresence): string | undefined {
  return agent.status === 'idle' ? undefined : (agent.pageId ?? agent.cursor?.pageId)
}

/**
 * People and working agents by page. Reads reactive state, so computed values that call it
 * update as people move and agents start and stop.
 */
export function presenceByPage(store: EditorStore): Map<string, PagePresenceEntry[]> {
  const { agents, peers } = presenceOf(store)
  const byPage = new Map<string, PagePresenceEntry[]>()
  const add = (pageId: string | undefined, entry: PagePresenceEntry) => {
    if (pageId) byPage.set(pageId, [...(byPage.get(pageId) ?? []), entry])
  }
  for (const peer of peers.value) {
    add(peer.cursor?.pageId, {
      id: `person:${peer.clientId}`,
      kind: 'person',
      name: peer.name,
      color: peer.color
    })
    for (const agent of peer.agents)
      add(agentPage(agent), {
        id: `agent:${agent.id}`,
        kind: 'agent',
        name: agent.name,
        color: peerAgentColor(peer, agent)
      })
  }
  for (const agent of agents.value) {
    add(agentPage(agent), {
      id: `agent:${agent.id}`,
      kind: 'agent',
      name: agent.name,
      color: ownAgentColor(store, agent)
    })
  }
  return byPage
}

function agentCursor(agent: AgentPresence, color: Color, pageId: string): TrackedCursor[] {
  if (agent.status === 'idle' || agent.cursor?.pageId !== pageId) return []
  // While it builds, the agent shows as the badge on what it builds, not a cursor flying about.
  if ((agent.working?.length ?? 0) > 0) return []
  const { x, y } = agent.cursor
  return [
    {
      id: `agent:${agent.id}`,
      kind: 'agent',
      // Its name alone: what it is doing reads in the chat, not over the canvas.
      name: agent.name,
      color,
      x,
      y,
      selection: agent.selection,
      outline: agent.outline
    }
  ]
}

/** Draw everyone working on the page on screen: people, their agents, and ours. */
export function refreshCursors(store: EditorStore): void {
  const { agents, peers } = presenceOf(store)
  const pageId = store.state.currentPageId
  showCursors(store, [
    ...peers.value.flatMap((peer): TrackedCursor[] => [
      ...(peer.cursor?.pageId === pageId
        ? [
            {
              id: `person:${peer.clientId}`,
              kind: 'person' as const,
              name: peer.name,
              color: peer.color,
              ...peer.cursor,
              selection: peer.selection
            }
          ]
        : []),
      ...peer.agents.flatMap((agent) => agentCursor(agent, peerAgentColor(peer, agent), pageId))
    ]),
    ...agents.value.flatMap((agent) => agentCursor(agent, ownAgentColor(store, agent), pageId))
  ])
  autoFollow(store)
  keepFollowing(store)
}

/** An agent in a run: following it starts here and waits for its first cursor. */
function isWorking(agent: AgentPresence): boolean {
  return agent.status !== 'idle'
}

/**
 * With Follow agents on, the view follows our agents while they work: whichever starts first
 * when nobody is followed, and the next one at work once the followed agent rests. Following
 * starts with the run, so leaving the page or moving the view while the agent thinks counts as
 * stopping, and an agent the person stopped following is left alone until it rests. When the
 * last one rests, as its reply finishes, stops, or fails, following ends; an agent the person
 * picked to follow keeps its followers while it rests.
 */
function autoFollow(store: EditorStore): void {
  const presence = presenceOf(store)
  const working = presence.agents.value.filter(isWorking)
  for (const id of presence.declined) {
    if (!working.some((agent) => agent.id === id)) presence.declined.delete(id)
  }
  const target = presence.following.value
  if (target?.kind !== 'agent' || target.agentId !== presence.autoFollowed) {
    presence.autoFollowed = null
  }
  if (!appPreferences.value.chat.followAgents) return
  if (target?.kind === 'person') return
  if (target && working.some((agent) => agent.id === target.agentId)) return
  // A followed agent of someone else's is theirs to stop; only a resting one of ours hands over.
  if (target && !presence.agents.value.some((agent) => agent.id === target.agentId)) return
  const next = working.find((agent) => !presence.declined.has(agent.id))
  if (next) {
    presence.following.value = { kind: 'agent', agentId: next.id }
    presence.autoFollowed = next.id
    presence.followPage = store.state.currentPageId
  } else if (presence.autoFollowed !== null && target?.agentId === presence.autoFollowed) {
    presence.autoFollowed = null
    stopFollowing(store, false)
  }
}

/** Starts following our agents at work right away, for when Follow agents is turned on. */
export function followWorkingAgents(store: EditorStore): void {
  autoFollow(store)
  keepFollowing(store)
}

/**
 * Where the followed person or agent is: null when they left, idle while an agent rests or a
 * person has not pointed anywhere yet.
 */
function followedPoint(store: EditorStore, target: FollowTarget): PersonPoint | 'idle' | null {
  const { agents, peers } = presenceOf(store)
  if (target.kind === 'person') {
    const peer = peers.value.find((entry) => entry.clientId === target.clientId)
    return peer ? (peer.cursor ?? 'idle') : null
  }
  const agent = [...agents.value, ...peers.value.flatMap((peer) => peer.agents)].find(
    (entry) => entry.id === target.agentId
  )
  if (!agent) return null
  return agent.status === 'idle' ? 'idle' : (agent.cursor ?? 'idle')
}

/** The middle of the view an agent's work may move in before following pans to it, per side. */
export const FOLLOW_COMFORT_INSET = 0.2

/**
 * Where the view's center goes to keep an agent's `point` in the middle of the view: unchanged
 * while it is there, else moved only as far as it went past, so the view eases along with the
 * build instead of recentering on each step. Null when the agent works at another zoom.
 */
export function comfortCenter(store: EditorStore, point: PersonPoint): Vector | null {
  if (point.zoom !== undefined && point.zoom !== store.state.zoom) return null
  const { panX, panY, zoom } = store.state
  const screen = store.viewportCanvasCenter()
  const center = { x: (screen.x - panX) / zoom, y: (screen.y - panY) / zoom }
  const halfWidth = screen.x / zoom
  const halfHeight = screen.y / zoom
  const past = (value: number, middle: number, half: number) => {
    const reach = half * (1 - 2 * FOLLOW_COMFORT_INSET)
    if (value < middle - reach) return value - (middle - reach)
    if (value > middle + reach) return value - (middle + reach)
    return 0
  }
  return {
    x: center.x + past(point.x, center.x, halfWidth),
    y: center.y + past(point.y, center.y, halfHeight)
  }
}

/** Move the view to the followed person or agent; stop when they are gone. */
function keepFollowing(store: EditorStore): void {
  const presence = presenceOf(store)
  const target = presence.following.value
  if (!target) return
  const point = followedPoint(store, target)
  if (point === 'idle') return
  if (!point) {
    presence.following.value = null
    return
  }
  // A peer's cursor can name a page this document does not have; wait as for a resting agent.
  if (store.graph.getNode(point.pageId)?.type !== 'CANVAS') return
  presence.followPage = point.pageId
  if (point.pageId !== store.state.currentPageId) {
    // Each switch cancels the one before it, so frequent cursor updates must not restart one
    // already heading to this page; when it lands, follow wherever they went meanwhile.
    if (presence.switching === point.pageId) return
    const pageId = point.pageId
    presence.switching = pageId
    void store.switchPage(pageId).finally(() => {
      if (presence.switching === pageId) presence.switching = null
      if (store.state.currentPageId === pageId) keepFollowing(store)
    })
    return
  }
  // An agent is kept in view, not centered on every step: the view moves only when its work
  // leaves the middle of the screen, and only as far as it went. Without motion the view jumps
  // to each place anyway, so it centers there as it always did.
  const easing = target.kind === 'agent' && canAnimate()
  const center = easing ? (comfortCenter(store, point) ?? point) : point
  glideViewTo(store, center, point.zoom ?? store.state.zoom, (x, y, zoom) => {
    // Following ended while the view was on its way: leave it where the person left it.
    if (!presence.following.value) return
    presence.moving = true
    try {
      store.centerOn(x, y, zoom)
    } finally {
      presence.moving = false
    }
  })
}

/**
 * Centers the view for something an agent made, as a move of ours: the person did not move the
 * view, so whoever is followed stays followed and the glide is not cut short.
 */
export function centerViewForAgent(store: EditorStore, x: number, y: number, zoom: number): void {
  const presence = presenceOf(store)
  presence.moving = true
  try {
    store.centerOn(x, y, zoom)
  } finally {
    presence.moving = false
  }
}

/** A page change following did not make is yours, so it ends following, even of a resting agent. */
function stopIfLeftFollowedPage(store: EditorStore): void {
  const presence = presenceOf(store)
  if (presence.following.value && store.state.currentPageId !== presence.followPage) {
    declineFollowed(presence)
    presence.following.value = null
  }
}

/** The person stopped following an agent of ours at work: auto-follow leaves it until it rests. */
function declineFollowed(presence: Presence): void {
  const target = presence.following.value
  if (target?.kind !== 'agent') return
  const agent = presence.agents.value.find((entry) => entry.id === target.agentId)
  if (agent && isWorking(agent)) presence.declined.add(agent.id)
}

/** Who the view follows, for showing it: their name, an agent's owner, and the color. */
export interface FollowedLabel {
  kind: FollowTarget['kind']
  name: string
  /** For an agent, the person who runs it; undefined for our own agents. */
  owner?: string
  color: Color
  /** Followed by Follow agents rather than picked: the view goes along quietly, unannounced. */
  auto: boolean
}

export function followedLabel(store: EditorStore): FollowedLabel | null {
  const { agents, peers, following, autoFollowed } = presenceOf(store)
  const target = following.value
  if (!target) return null
  if (target.kind === 'person') {
    const peer = peers.value.find((entry) => entry.clientId === target.clientId)
    return peer ? { kind: 'person', name: peer.name, color: peer.color, auto: false } : null
  }
  const auto = autoFollowed === target.agentId
  const own = agents.value.find((agent) => agent.id === target.agentId)
  if (own) return { kind: 'agent', name: own.name, color: ownAgentColor(store, own), auto }
  for (const peer of peers.value) {
    const agent = peer.agents.find((entry) => entry.id === target.agentId)
    if (agent)
      return {
        kind: 'agent',
        name: agent.name,
        owner: peer.name,
        color: peerAgentColor(peer, agent),
        auto
      }
  }
  return null
}

/** Stop following; a follow switch still loading is overtaken, so it does not land later. */
function stopFollowing(store: EditorStore, byPerson: boolean): void {
  const presence = presenceOf(store)
  if (byPerson) declineFollowed(presence)
  presence.following.value = null
  stopViewGlide(store)
  if (presence.switching) {
    presence.switching = null
    void store.switchPage(store.state.currentPageId)
  }
}

/** Follow a person or an agent, or stop following with null. */
export function follow(store: EditorStore, target: FollowTarget | null): void {
  if (!target) {
    stopFollowing(store, true)
    return
  }
  const presence = presenceOf(store)
  presence.following.value = target
  // Picked by the person, so it keeps following an agent that rests.
  presence.autoFollowed = null
  presence.followPage = store.state.currentPageId
  keepFollowing(store)
}

/** Rename one of our agents; the new name reaches the room with our next awareness update. */
export function renameAgent(store: EditorStore, agentId: string, name: string): void {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH)
  const presence = presenceOf(store)
  if (!trimmed) return
  presence.agents.value = presence.agents.value.map((agent) =>
    agent.id === agentId ? { ...agent, name: trimmed } : agent
  )
  refreshCursors(store)
}

export function setPeers(store: EditorStore, peers: readonly RemotePeer[]): void {
  presenceOf(store).peers.value = peers
  refreshCursors(store)
}

export function setOwnerColor(store: EditorStore, color: Color | null): void {
  presenceOf(store).ownerColor.value = color
  refreshCursors(store)
}

export interface AgentHandle {
  readonly id: string
  readonly name: string
  readonly kind: AgentKind
  update: (patch: Partial<Omit<AgentPresence, 'id' | 'name' | 'kind'>>) => void
  remove: () => void
}

/**
 * Announce an agent working in this document under a callsign unique among visible agents, or
 * under `name` when the person named it.
 */
export function addAgent(
  store: EditorStore,
  kind: AgentKind,
  model?: string,
  name?: string
): AgentHandle {
  const presence = presenceOf(store)
  const taken = new Set([
    ...presence.agents.value.map((agent) => agent.name),
    ...presence.peers.value.flatMap((peer) => peer.agents.map((agent) => agent.name))
  ])
  const agent: AgentPresence = {
    id: randomHex(8),
    name: name?.trim().slice(0, MAX_NAME_LENGTH) || pickCallsign(taken),
    kind,
    model,
    status: 'idle',
    // The first agent shows in its owner's color; the next ones each take their own.
    ...(presence.agents.value.length > 0 && { color: pickAgentColor(colorsInUse(store)) })
  }
  presence.agents.value = [...presence.agents.value, agent]
  const current = () => presence.agents.value.find((entry) => entry.id === agent.id)
  const replace = (next: AgentPresence | null) => {
    const agents = presence.agents.value
    presence.agents.value = next
      ? agents.map((entry) => (entry.id === agent.id ? next : entry))
      : agents.filter((entry) => entry.id !== agent.id)
    refreshCursors(store)
  }
  return {
    id: agent.id,
    kind,
    // The owner may rename the agent.
    get name() {
      return current()?.name ?? agent.name
    },
    update: (patch) => {
      const entry = current()
      if (!entry) return
      const next = { ...entry, ...patch }
      trackAgentTask(store.graph, entry, next)
      replace(next)
    },
    remove: () => replace(null)
  }
}

/**
 * Where an agent shows it is working on `nodeIds`: on the page they are on, whichever page the
 * agent started from, with its cursor at their top-left corner and their outlines. Null when
 * none of them is in the document.
 */
export function agentPlacement(
  store: EditorStore,
  nodeIds: readonly string[],
  fallbackPageId: string
): Pick<AgentPresence, 'pageId' | 'cursor' | 'selection' | 'outline'> | null {
  const present = nodeIds.filter((id) => store.graph.getNode(id))
  const bounds = computeContentBounds(store.graph, present)
  if (!bounds) return null
  const [first] = present
  const pageId =
    (first && store.graph.closest(first, (node) => node.type === 'CANVAS')?.id) ?? fallbackPageId
  return {
    pageId,
    cursor: { x: bounds.minX, y: bounds.minY, pageId },
    selection: present,
    outline: undefined
  }
}
