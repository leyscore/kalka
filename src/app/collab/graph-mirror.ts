import * as Y from 'yjs'

import type { SceneNode } from '@kalka/scene-graph'

import { decodeNodeFromYjs, syncEncodedNodeToYMap } from '@/app/collab/node-codec'
import { collectLocalEdits, touchedLayers, type LocalEdit } from '@/app/collab/shared-tree/edit'
import type { SharedDocument, YLayer } from '@/app/collab/shared-tree/fields'
import { migrateLegacyLayers } from '@/app/collab/shared-tree/migration'
import { SharedTree } from '@/app/collab/shared-tree/tree'
import type { EditorStore } from '@/app/editor/active-store'

export interface GraphMirrorOptions {
  store: EditorStore
  document: SharedDocument
  /** Runs after a peer's change, or the saved copy's, is in the graph. */
  onReceived?: () => void
}

/** A tab's graph and its room's document, each kept up to date with the other. */
export interface GraphMirror {
  /** Writes the whole graph into the room, with its root as the room's. */
  share(): void
  /** Writes one local edit into the room, as a single update. */
  send(edit: LocalEdit): void
  /**
   * Undoes a local edit in the graph, from what the room has: for people who may not change the
   * room's document, such as a server's viewers.
   */
  revert(edit: LocalEdit): void
  /** Hands over each edit made in this tab. Returns a stop that hands over the last one. */
  followEdits(handOver: (edit: LocalEdit) => void): () => void
  /** Runs a write to the graph that is not this person's edit, so it is not handed over. */
  quietly(write: () => void): void
  /** Ends the mirror; the graph and the document stay as they are. */
  stop(): void
}

function attempt(what: string, run: () => void): void {
  try {
    run()
  } catch (error) {
    console.error(`[Collab] ${what}:`, error)
  }
}

export function mirrorDocument({ store, document, onReceived }: GraphMirrorOptions): GraphMirror {
  const { ydoc, nodes, images } = document
  const tree = new SharedTree(document, () => store.graph)
  const keepCurrentPage = pageKeeper(store)
  let quiet = false
  let stopped = false

  function quietly(write: () => void) {
    const wasQuiet = quiet
    quiet = true
    try {
      write()
    } finally {
      quiet = wasQuiet
    }
  }

  /** Writes a layer's own fields, and the images its fills show. */
  function writeLayer(node: SceneNode) {
    let layer = nodes.get(node.id)
    if (!layer) {
      layer = new Y.Map()
      nodes.set(node.id, layer)
    }
    syncEncodedNodeToYMap(node, layer)
    for (const { imageHash } of node.fills) {
      if (!imageHash || images.has(imageHash)) continue
      const bytes = store.graph.images.get(imageHash)
      if (bytes) images.set(imageHash, bytes)
    }
  }

  function readLayer(id: string, layer: YLayer) {
    const fields = decodeNodeFromYjs(layer)
    if (store.graph.getNode(id)) store.graph.updateNode(id, fields)
    // `SharedTree` gives a new layer its parent.
    else if (fields.type) {
      store.graph.createNodeWithId(id, fields.type, null, { ...fields, childIds: [] })
    }
  }

  /** Makes the graph's copy of these layers what the room has: changed, placed, or gone. */
  function takeFromRoom(ids: Iterable<string>) {
    const kept: string[] = []
    const gone: string[] = []
    for (const id of ids) {
      const layer = nodes.get(id)
      if (layer) readLayer(id, layer)
      ;(layer ? kept : gone).push(id)
    }
    // Moves come before deletions, so a layer moved out of a deleted parent is not lost with it.
    tree.apply(kept, gone)
    for (const id of gone) store.graph.deleteNode(id)
    keepCurrentPage()
  }

  // What this peer writes is already in its graph; only what comes from elsewhere is applied.
  function onNodes(events: Y.YEvent<Y.Map<unknown>>[], transaction: Y.Transaction) {
    if (transaction.local) return
    attempt('Failed to apply remote graph changes', () => {
      quietly(() => {
        const changed = changedLayers(events)
        migrateLegacyLayers(document, changed)
        takeFromRoom(changed)
      })
      // Not quietly: a server's comments that waited for the document are an edit to send on.
      onReceived?.()
      store.requestRender()
    })
  }

  function onImages(event: Y.YMapEvent<Uint8Array>, transaction: Y.Transaction) {
    if (transaction.local) return
    attempt('Failed to apply remote image changes', () => {
      for (const hash of event.changes.keys.keys()) {
        const bytes = images.get(hash)
        if (bytes) store.graph.images.set(hash, new Uint8Array(bytes))
        else store.graph.images.delete(hash)
      }
      store.requestRender()
    })
  }

  nodes.observeDeep(onNodes)
  images.observe(onImages)

  return {
    share() {
      if (stopped) return
      attempt('Failed to sync document', () => {
        ydoc.transact(() => {
          for (const node of store.graph.getAllNodes()) writeLayer(node)
          tree.writeAll()
        })
        tree.readAll()
      })
    },
    send(edit) {
      if (stopped) return
      attempt('Failed to sync local edit', () =>
        ydoc.transact(() => {
          for (const id of edit.deleted) {
            if (store.graph.getNode(id)) {
              // Deleted, then restored within the same edit, as an undo can.
              edit.changed.add(id)
              edit.placed.add(id)
            } else {
              nodes.delete(id)
              tree.delete(id)
            }
          }
          tree.dropUnshared(edit)
          const written = new Set(edit.changed)
          for (const id of edit.placed) if (!nodes.has(id)) written.add(id)
          for (const id of written) {
            const node = store.graph.getNode(id)
            if (node) writeLayer(node)
          }
          tree.writePlacement(edit)
        })
      )
    },
    revert(edit) {
      if (!stopped) quietly(() => takeFromRoom(touchedLayers(edit)))
    },
    followEdits: (handOver) => collectLocalEdits(store, () => quiet || stopped, handOver),
    quietly,
    stop() {
      stopped = true
      nodes.unobserveDeep(onNodes)
      images.unobserve(onImages)
    }
  }
}

/** The layers a batch of events is about, added, changed or removed. */
function changedLayers(events: Y.YEvent<Y.Map<unknown>>[]): Set<string> {
  const ids = new Set<string>()
  for (const event of events) {
    // An event on the nodes map itself has no path. Any other starts with a layer's id, whether
    // the layer's own field changed or an entry of its parents map did.
    const layerId = event.path.at(0)
    if (layerId !== undefined) ids.add(String(layerId))
    else for (const id of event.changes.keys.keys()) ids.add(id)
  }
  return ids
}

/** Shows the first page once the page on screen is gone, asking for each switch only once. */
function pageKeeper(store: EditorStore): () => void {
  let switchingTo: string | null = null
  return () => {
    const pages = store.graph.getPages()
    const first = pages.at(0)
    if (!first || pages.some(({ id }) => id === store.state.currentPageId)) return
    if (switchingTo === first.id) return
    switchingTo = first.id
    void store
      .switchPage(first.id)
      .catch((error: unknown) => {
        const superseded = error instanceof Error && error.name === 'AbortError'
        if (!superseded) console.error('[Collab] Failed to switch to a synced page:', error)
      })
      .finally(() => {
        if (switchingTo === first.id) switchingTo = null
      })
  }
}
