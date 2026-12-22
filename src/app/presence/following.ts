import { shallowRef, type ShallowRef } from 'vue'

import type { Vector } from '@kalka/scene-graph/primitives'

import type { RemotePeer } from '@/app/collab/types'
import type { EditorStore } from '@/app/editor/active-store'
import { appPreferences } from '@/app/settings/preferences/store'

import { canAnimate, glideViewTo, stopViewGlide } from './cursor-motion'
import { figureOf, findMember, findOwnAgent, isAtWork } from './room'
import type { DocumentRoom, Figure, RoomMember } from './room'
import type { FollowTarget } from './types'

/** The share of the view, on each side, that a followed agent's work has to reach to move it. */
const COMFORT_MARGIN = 0.2

/** Whom a view follows, as the frame around it says. */
export interface Followed extends Figure {
  /** Who runs the agent, when a collaborator does. */
  owner?: string
  /** Follow agents chose it, so nothing announces it. */
  auto: boolean
}

/** Keeps one document's view on a person or an agent, for as long as the person lets it. */
export interface Follower {
  readonly target: Readonly<ShallowRef<FollowTarget | null>>
  /** The page following last put on screen. */
  readonly page: string | null
  /** The person's own choice; null when they stop. */
  choose(target: FollowTarget | null): void
  /** Lets Follow agents pick or drop an agent, then takes the view to whoever is followed. */
  update(): void
  /** Runs a view change of ours, which must not read as the person moving away. */
  moveView(move: () => void): void
  pageChanged(): void
  viewportChanged(zoomed: boolean): void
  followed(): Followed | null
}

type Whereabouts = NonNullable<RemotePeer['cursor']>

/** Where the followed one is; null while they show no place, which keeps following in wait. */
function whereabouts(member: RoomMember): Whereabouts | null {
  if (member.kind === 'person') return member.person.cursor ?? null
  return (isAtWork(member.agent) && member.agent.cursor) || null
}

/** How far `value` lies outside the span of `reach` around `middle`. */
function overshoot(value: number, middle: number, reach: number): number {
  const offset = value - middle
  return Math.sign(offset) * Math.max(0, Math.abs(offset) - reach)
}

/**
 * The view center that brings `point` just inside the comfortable middle of the view, so the view
 * drifts with an agent's work rather than recentering at every step.
 */
function comfortableCenter(store: EditorStore, point: Vector): Vector {
  const { panX, panY, zoom } = store.state
  const half = store.viewportCanvasCenter()
  const center = { x: (half.x - panX) / zoom, y: (half.y - panY) / zoom }
  const reach = (1 - 2 * COMFORT_MARGIN) / zoom
  return {
    x: center.x + overshoot(point.x, center.x, half.x * reach),
    y: center.y + overshoot(point.y, center.y, half.y * reach)
  }
}

export function createFollower(store: EditorStore, room: DocumentRoom): Follower {
  const target = shallowRef<FollowTarget | null>(null)
  /** Follow agents made the current choice, and ends it when the agent rests. */
  let auto = false
  /** The page following expects on screen; any other one is where the person went. */
  let page: string | null = null
  /** The page a switch of ours is still loading. */
  let loadingPage: string | null = null
  let movingView = false
  /** Agents of ours the person stopped following during their run, left alone until it ends. */
  const dismissed = new Set<string>()

  function set(next: FollowTarget | null, byFollowAgents = false): void {
    target.value = next
    auto = next !== null && byFollowAgents
    if (next) page = store.state.currentPageId
  }

  function dismissFollowed(): void {
    if (target.value?.kind !== 'agent') return
    const agent = findOwnAgent(room, target.value.agentId)
    if (agent && isAtWork(agent)) dismissed.add(agent.id)
  }

  function stop(): void {
    set(null)
    stopViewGlide(store)
    if (loadingPage === null) return
    // Asking for the page on screen overtakes the switch, which would otherwise still land.
    loadingPage = null
    void store.switchPage(store.state.currentPageId)
  }

  function forgetRestedDismissals(): void {
    for (const agentId of dismissed) {
      const agent = findOwnAgent(room, agentId)
      if (!agent || !isAtWork(agent)) dismissed.delete(agentId)
    }
  }

  /**
   * Follow agents: the first of ours to start is followed from the beginning of its run, before it
   * has a cursor, and hands over to the next one at work when it rests. People, and agents that
   * collaborators run, are only ever followed by choice, so they are never taken over.
   */
  function chooseAutomatically(): void {
    forgetRestedDismissals()
    if (!appPreferences.value.chat.followAgents) return
    const followed = target.value
    if (followed) {
      if (followed.kind === 'person') return
      const own = findOwnAgent(room, followed.agentId)
      if (!own || isAtWork(own)) return
    }
    const next = room.agents.value.find((agent) => isAtWork(agent) && !dismissed.has(agent.id))
    if (next) set({ kind: 'agent', agentId: next.id }, true)
    else if (auto) stop()
  }

  function moveView(move: () => void): void {
    movingView = true
    try {
      move()
    } finally {
      movingView = false
    }
  }

  function goToPage(pageId: string): void {
    // A switch cancels the one before it, so a stream of cursor updates must not restart it.
    if (loadingPage === pageId) return
    loadingPage = pageId
    void store.switchPage(pageId).finally(() => {
      if (loadingPage === pageId) loadingPage = null
      // They may have moved on while the page loaded.
      if (store.state.currentPageId === pageId) track()
    })
  }

  /** Takes the view to whoever is followed. */
  function track(): void {
    const followed = target.value
    if (!followed) return
    const member = findMember(room, followed)
    if (!member) {
      set(null)
      return
    }
    const at = whereabouts(member)
    if (!at) return
    // A collaborator can be on a page that has not reached this document yet.
    if (store.graph.getNode(at.pageId)?.type !== 'CANVAS') return
    page = at.pageId
    if (at.pageId !== store.state.currentPageId) {
      goToPage(at.pageId)
      return
    }
    const zoom = at.zoom ?? store.state.zoom
    // Without animations the view jumps, and a jump is easier to read when it centers.
    const drifts = followed.kind === 'agent' && canAnimate() && zoom === store.state.zoom
    glideViewTo(store, drifts ? comfortableCenter(store, at) : at, zoom, (x, y, stepZoom) => {
      if (target.value) moveView(() => store.centerOn(x, y, stepZoom))
    })
  }

  return {
    target,
    get page() {
      return page
    },
    choose(next) {
      if (next) {
        set(next)
        track()
        return
      }
      dismissFollowed()
      stop()
    },
    update() {
      chooseAutomatically()
      track()
    },
    moveView,
    pageChanged() {
      if (!target.value || store.state.currentPageId === page) return
      dismissFollowed()
      set(null)
    },
    viewportChanged(zoomed) {
      if (!target.value || movingView) return
      // Looking closer at what an agent draws is not leaving it. A person's zoom is part of what
      // is followed, and a page still loading must not take the view back later.
      if (zoomed && target.value.kind === 'agent' && loadingPage === null) return
      dismissFollowed()
      stop()
    },
    followed() {
      const member = target.value && findMember(room, target.value)
      if (!member) return null
      const owner = member.kind === 'agent' ? member.owner?.name : undefined
      return { ...figureOf(room, member), ...(owner && { owner }), auto }
    }
  }
}
