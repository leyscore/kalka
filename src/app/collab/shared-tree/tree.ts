import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { siblingOrderKeys } from '@kalka/scene-graph/order-keys'

import { LayerTree, type TreeMove } from '@/app/collab/tree/layer-tree'

import type { LocalEdit } from './edit'
import {
  claimRoot,
  ensureParentEntries,
  markTreeFormat,
  randomKeySuffix,
  readClock,
  readOrderKey,
  readPage,
  readParentEntries,
  readRoot,
  writeClock,
  writeOrderKey,
  writePage,
  writeParentEntry,
  type SharedDocument
} from './fields'

const isPage = (node: SceneNode | undefined) => node?.type === 'CANVAS'

/**
 * Where a room's layers sit, kept between its shared document and this tab's graph. Local edits
 * go through `writePlacement` and peers' changes through `apply`; nothing else writes or reads
 * the tree's fields. The write methods belong in a Yjs transaction of the caller's.
 */
export class SharedTree {
  private rootId: string | null = null
  /** A Lamport clock: the last counter this peer gave a move, or saw another give. */
  private clock = 0
  private readonly tree = new LayerTree({ orphanParentOf: (id) => this.pageForOrphan(id) })

  constructor(
    private readonly document: SharedDocument,
    /** Read each time: a tab can replace its graph while it is in the room. */
    private readonly graphOf: () => SceneGraph
  ) {}

  /** Records the whole graph's tree, as Share does, and makes its root the room's. */
  writeAll(): void {
    const graph = this.graphOf()
    const { nodes, meta } = this.document
    for (const node of graph.getAllNodes()) {
      const layer = nodes.get(node.id)
      if (!layer) continue
      if (node.parentId === null) ensureParentEntries(layer)
      const pageId = this.pageOf(node.id)
      if (pageId !== undefined) writePage(layer, pageId)
      const children = node.childIds.filter((id) => graph.getNode(id)?.parentId === node.id)
      const orderKeys = siblingOrderKeys(children.map(() => undefined))
      for (const [index, childId] of children.entries()) {
        const child = nodes.get(childId)
        if (!child) continue
        writeParentEntry(child, node.id, 0)
        writeOrderKey(child, orderKeys[index])
      }
    }
    claimRoot(meta, graph.rootId)
    markTreeFormat(meta)
  }

  /** Takes every layer as the document has it, once `writeAll` is committed. */
  readAll(): void {
    this.document.nodes.forEach((layer, id) => {
      const entries = readParentEntries(layer)
      if (entries) this.tree.setLayer(id, entries, readOrderKey(layer))
    })
    this.rootId = readRoot(this.document.meta) ?? this.rootId
    this.tree.resolve()
  }

  delete(layerId: string): void {
    this.tree.deleteLayer(layerId)
  }

  /**
   * Leaves out of an edit the layers that are not under the room's root. Someone who joined keeps
   * the document their tab had, which undo can bring back; it stays theirs.
   */
  dropUnshared(edit: LocalEdit): void {
    const graph = this.graphOf()
    const { rootId } = this
    for (const ids of [edit.changed, edit.placed, edit.reordered, edit.previousParents]) {
      for (const id of ids) {
        if (rootId === null || !graph.closest(id, (node) => node.id === rootId)) ids.delete(id)
      }
    }
  }

  /**
   * Writes where an edit left its layers: a parent entry for those under a new parent, their page
   * and that of the layers inside them, and order keys that fit between their neighbours'.
   */
  writePlacement(edit: LocalEdit): void {
    const graph = this.graphOf()
    const listed = [...edit.reordered].flatMap((id) => graph.getNode(id)?.childIds ?? [])
    const moved = new Set<string>()
    const paths: (string | null | undefined)[] = [...edit.previousParents]
    for (const id of new Set([...edit.placed, ...edit.changed, ...listed])) {
      const parentId = graph.getNode(id)?.parentId
      const sharedParent = this.tree.parentOf(id)
      if (!parentId || parentId === sharedParent || !this.document.nodes.has(id)) continue
      moved.add(id)
      paths.push(sharedParent, parentId)
    }
    this.writeMoves(moved, paths)
    for (const id of moved) this.writePageUnder(id)

    const rekeyed = new Set([...edit.placed, ...moved])
    const parents = new Set(edit.reordered)
    for (const id of rekeyed) {
      const parentId = graph.getNode(id)?.parentId
      if (parentId) parents.add(parentId)
    }
    for (const parentId of parents) this.writeOrder(parentId, rekeyed)
  }

  /**
   * Brings the graph to what the document says once the given layers changed or went. Layers move
   * through `insertChildAt`, so the graph sends the events any move does.
   */
  apply(changed: Iterable<string>, gone: Iterable<string>): void {
    const graph = this.graphOf()
    const unsorted = new Set<string>()
    const replaced: string[] = []
    for (const id of changed) {
      const layer = this.document.nodes.get(id)
      const entries = layer && readParentEntries(layer)
      if (!entries || !graph.getNode(id)) continue
      const orderKey = readOrderKey(layer)
      // Most changes are to a layer's own fields, and leave it and its siblings where they are.
      const stays =
        this.tree.orderKeyOf(id) === orderKey && isEqual(this.tree.entriesOf(id), entries)
      if (stays) continue
      const previousParent = this.tree.parentOf(id)
      if (previousParent) unsorted.add(previousParent)
      this.tree.setLayer(id, entries, orderKey)
      replaced.push(id)
    }
    for (const id of gone) this.tree.deleteLayer(id)
    this.adoptRoot()

    // Twice: a layer whose page is itself placed by the first pass finds it in the second.
    const moves = [...this.tree.resolve(), ...this.tree.resolve()]
    for (const parentId of moveLayers(graph, moves)) unsorted.add(parentId)
    for (const id of replaced) {
      const parentId = this.tree.parentOf(id)
      if (parentId) unsorted.add(parentId)
    }
    for (const parentId of unsorted) this.sortChildren(parentId)
  }

  /**
   * Gives moved layers an entry with one new counter. The displaced layers on the paths the move
   * touches get one too, for the parent they are under: this move must not send them back to the
   * parent they were kept out of.
   */
  private writeMoves(
    moved: ReadonlySet<string>,
    paths: Iterable<string | null | undefined>
  ): void {
    const graph = this.graphOf()
    const { nodes, meta } = this.document
    const kept = this.tree.displacedAncestors(paths).filter((id) => !moved.has(id))
    if (moved.size === 0 && kept.length === 0) return
    this.clock = Math.max(this.clock, this.tree.maxCounter, readClock(meta)) + 1
    writeClock(meta, this.clock)
    const place = (id: string, parentId: string | null | undefined) => {
      const layer = nodes.get(id)
      if (!parentId || !layer) return
      writeParentEntry(layer, parentId, this.clock)
      this.tree.placeLocally(id, parentId, this.clock)
    }
    for (const id of kept) place(id, this.tree.parentOf(id))
    for (const id of moved) place(id, graph.getNode(id)?.parentId)
    markTreeFormat(meta)
  }

  /** Records a moved layer's page, on it and on the layers inside that had another. */
  private writePageUnder(movedId: string): void {
    const pageId = this.pageOf(movedId)
    if (pageId === undefined) return
    const graph = this.graphOf()
    const pending = [movedId]
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      const layer = this.document.nodes.get(id)
      if (!layer || readPage(layer) === pageId) continue
      writePage(layer, pageId)
      pending.push(...(graph.getNode(id)?.childIds ?? []))
    }
  }

  /** Writes the order keys a parent's children need to keep the order they have in this tab. */
  private writeOrder(parentId: string, rekeyed: ReadonlySet<string>): void {
    const { nodes } = this.document
    const children = (this.graphOf().getNode(parentId)?.childIds ?? []).filter(
      (id) => this.tree.parentOf(id) === parentId && nodes.has(id)
    )
    const current = children.map((id) => (rekeyed.has(id) ? undefined : this.tree.orderKeyOf(id)))
    const orderKeys = siblingOrderKeys(current, { suffix: randomKeySuffix })
    for (const [index, id] of children.entries()) {
      const layer = nodes.get(id)
      const orderKey = orderKeys[index]
      if (!layer || this.tree.orderKeyOf(id) === orderKey) continue
      writeOrderKey(layer, orderKey)
      this.tree.setOrderKey(id, orderKey)
    }
  }

  /** The page a layer is on; undefined for the root and for pages. */
  private pageOf(layerId: string): string | undefined {
    const page = this.graphOf().closest(layerId, isPage)
    return page?.id === layerId ? undefined : page?.id
  }

  /**
   * Where a layer goes when it has no parent left: the page it was last put on, or the first page
   * in the shared order, which is the same for every peer.
   */
  private pageForOrphan(layerId: string): string | null {
    const { rootId } = this
    if (rootId === null || layerId === rootId) return null
    const graph = this.graphOf()
    if (isPage(graph.getNode(layerId))) return rootId
    const isSharedPage = (id: string) =>
      this.tree.parentOf(id) === rootId && isPage(graph.getNode(id))
    const layer = this.document.nodes.get(layerId)
    const recorded = layer && readPage(layer)
    if (recorded !== undefined && isSharedPage(recorded)) return recorded
    return this.tree.childrenOf(rootId).find(isSharedPage) ?? rootId
  }

  /**
   * Shows the room's root in this tab. What the tab had under another root, such as the document
   * it had before joining, stays in the graph without being one of its pages.
   */
  private adoptRoot(): void {
    const rootId = readRoot(this.document.meta)
    if (rootId === undefined || rootId === this.rootId || !this.tree.has(rootId)) return
    this.rootId = rootId
    this.graphOf().rootId = rootId
  }

  /** Puts a parent's children in the shared order; those only this tab has come last. */
  private sortChildren(parentId: string): void {
    const graph = this.graphOf()
    const parent = graph.getNode(parentId)
    if (!parent) return
    const ordered = new Set(
      this.tree.childrenOf(parentId).filter((id) => graph.getNode(id)?.parentId === parentId)
    )
    for (const id of parent.childIds) ordered.add(id)
    for (const [index, id] of [...ordered].entries()) {
      if (parent.childIds[index] !== id) graph.insertChildAt(id, parentId, index)
    }
  }
}

/**
 * Makes the moves in the graph and returns the parents that lost or received a layer. The end
 * result has no loop, but getting there can take one move before another: a move into the layer's
 * own subtree waits for the next round.
 */
function moveLayers(graph: SceneGraph, moves: readonly TreeMove[]): Set<string> {
  const touched = new Set<string>()
  const destinations = new Map<string, string>()
  for (const { layerId, to } of moves) {
    if (to === null) destinations.delete(layerId)
    else destinations.set(layerId, to)
  }
  let movedAny = true
  while (movedAny && destinations.size > 0) {
    movedAny = false
    for (const [id, parentId] of destinations) {
      const from = graph.getNode(id)?.parentId
      const parent = graph.getNode(parentId)
      const exists = from !== undefined && parent !== undefined
      if (exists && from !== parentId && graph.isDescendant(parentId, id)) continue
      destinations.delete(id)
      if (!exists) continue
      touched.add(parentId)
      if (from === parentId) continue
      if (from) touched.add(from)
      graph.insertChildAt(id, parentId, parent.childIds.length)
      movedAny = true
    }
  }
  return touched
}
