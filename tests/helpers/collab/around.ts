import type { RemotePeer } from '@/app/collab/types'
import { createEditorStore } from '@/app/editor/session/create'
import {
  addAgent,
  follow,
  followedLabel,
  presenceOf,
  setPeers,
  type AgentHandle
} from '@/app/presence/registry'
import type { AgentPresence } from '@/app/presence/types'

export const RED = { r: 1, g: 0, b: 0, a: 1 }

const open: { dispose(): void }[] = []
/** For a test file's `afterEach`. */
export function closeDocuments(): void {
  for (const store of open.splice(0)) store.dispose()
}

/** A document of two pages, the first on screen, with whoever a test brings around it. */
export function openDocument() {
  const store = createEditorStore()
  open.push(store)
  // Nothing draws here, so say each page is on screen as soon as it is asked for.
  store.preparationController.acknowledgePresentation(Number.MAX_SAFE_INTEGER)
  const here = store.state.currentPageId
  const there = store.graph.addPage('Second').id

  /** One of our agents, at work at a point of the page on screen unless told otherwise. */
  function agent(at: { x?: number; y?: number; pageId?: string } = {}) {
    const handle = addAgent(store, 'chat')
    goTo(handle, at)
    return handle
  }
  function goTo(handle: AgentHandle, { x = 10, y = 10, pageId = here } = {}) {
    handle.update({ status: 'editing', cursor: { x, y, pageId } })
  }

  return {
    store,
    here,
    there,
    agent,
    goTo,
    rest: (handle: AgentHandle) => handle.update({ status: 'idle', cursor: undefined }),
    /** Puts other people around, replacing those there were. */
    people: (...people: (Partial<RemotePeer> & { clientId: number })[]) =>
      setPeers(
        store,
        people.map((person) => ({
          name: 'Ana',
          color: RED,
          agents: [],
          hasFile: true,
          ...person
        }))
      ),
    followAgent: ({ id }: Pick<AgentPresence, 'id'>) =>
      follow(store, { kind: 'agent', agentId: id }),
    followPerson: (clientId: number) => follow(store, { kind: 'person', clientId }),
    stopFollowing: () => follow(store, null),
    /** Who the view follows: an agent's ID, or a person's number. */
    followed() {
      const target = presenceOf(store).following.value
      if (!target) return null
      return target.kind === 'agent' ? target.agentId : target.clientId
    },
    label: () => followedLabel(store),
    /** The point in the middle of the view, which is 1920 × 1080 in tests. */
    center() {
      const { panX, panY, zoom } = store.state
      return { x: (960 - panX) / zoom, y: (540 - panY) / zoom }
    },
    /** The next page to come on screen, or the one that has to. */
    arrival: (pageId?: string) =>
      new Promise<string>((resolve) => {
        const stop = store.onEditorEvent('page:changed', (id) => {
          if (pageId && id !== pageId) return
          stop()
          resolve(id)
        })
      })
  }
}
