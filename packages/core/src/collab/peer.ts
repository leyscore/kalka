import * as Y from 'yjs'

import { SceneGraph } from '@kalka/scene-graph'

import { bindCollabGraphEvents, createYjsGraphSync, registerYjsObservers } from './graph-sync'
import type { YNodes } from './shared-tree/fields'
import { bindVariableSync, type YRecords } from './variables'

/** Marks updates a peer applies from its room, so they are not sent back. */
const ROOM_ORIGIN = Symbol('collab-room')

export interface GraphPeer {
  readonly graph: SceneGraph
  readonly ydoc: Y.Doc
  /**
   * Applies a Yjs update (format V2, as rooms store and relay them) from the room: its saved
   * state on joining, then peers' edits.
   */
  receive(update: Uint8Array): void
  /** Makes this peer's graph the room's document, as Share does; for a room that has none. */
  share(): void
  /**
   * Writes the graph edits made since the last call into the Y.Doc and returns them as one Yjs
   * V2 update for the room, or null when nothing changed. Edits are collected per microtask, so
   * this waits for one first.
   */
  flush(): Promise<Uint8Array | null>
  dispose(): void
}

/**
 * A room member without an editor: a SceneGraph kept in step with the room's Y.Doc through the
 * same code as the app, for a server that edits a document for an agent. The graph starts empty
 * and takes the room's root, pages and layers from the first update it receives.
 */
export function createGraphPeer(): GraphPeer {
  const graph = new SceneGraph()
  const ydoc = new Y.Doc()
  const ynodes: YNodes = ydoc.getMap('nodes')
  const yimages = ydoc.getMap<Uint8Array>('images')
  const yvariables: YRecords = ydoc.getMap('variables')
  const ycollections: YRecords = ydoc.getMap('collections')
  let suppressYjsEvents = false
  let suppressGraphSync = false
  const outgoing: Uint8Array[] = []

  const sync = createYjsGraphSync({
    getGraph: () => graph,
    getYdoc: () => ydoc,
    getYnodes: () => ynodes,
    getYimages: () => yimages,
    setSuppressYjsEvents: (value) => {
      suppressYjsEvents = value
    }
  })
  const unobserve = registerYjsObservers({
    getGraph: () => graph,
    ynodes,
    yimages,
    getSuppressYjsEvents: () => suppressYjsEvents,
    setSuppressGraphSync: (value) => {
      suppressGraphSync = value
    },
    applyYjsToGraph: sync.applyYjsToGraph
  })
  const variables = bindVariableSync({ getGraph: () => graph, ydoc, yvariables, ycollections })
  const unbindGraph = bindCollabGraphEvents({
    onNodeEvents: (handlers) => graph.onNodeEvents(handlers),
    getYdoc: () => ydoc,
    getYnodes: () => ynodes,
    getSuppressGraphSync: () => suppressGraphSync,
    syncLocalEdit: sync.syncLocalEdit
  })
  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin !== ROOM_ORIGIN) outgoing.push(update)
  }
  ydoc.on('updateV2', onUpdate)

  return {
    graph,
    ydoc,
    receive(update) {
      Y.applyUpdateV2(ydoc, update, ROOM_ORIGIN)
    },
    share() {
      sync.syncAllNodesToYjs()
      variables.share()
    },
    async flush() {
      await Promise.resolve()
      variables.send()
      if (outgoing.length === 0) return null
      const update = outgoing.length === 1 ? outgoing[0] : Y.mergeUpdatesV2(outgoing)
      outgoing.length = 0
      return update
    },
    dispose() {
      unbindGraph()
      variables.dispose()
      unobserve()
      ydoc.off('updateV2', onUpdate)
      ydoc.destroy()
    }
  }
}
