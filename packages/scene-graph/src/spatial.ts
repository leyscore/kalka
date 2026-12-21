import { SpatialIndex } from '@kalka/engine'

import type { SceneGraph, SceneNode } from './'
import { getAxisAlignedBoundsThrough, getNodeLocalMatrix, getWorldMatrix } from './coordinate'
import Matrix, { type Mat3 } from './matrix'

/**
 * Below this many layers in the document, walking the layers under a point is as fast as asking
 * the index, and the index is not built.
 */
export const SPATIAL_INDEX_MIN_LAYERS = 4000

/** Boxes grow by this much, so a point on an edge the walk counts is never left out. */
const EDGE = 1e-6

function isTranslation(m: Mat3): boolean {
  return m[0] === 1 && m[1] === 0 && m[3] === 0 && m[4] === 1
}

/** Records for the engine, in a typed array that grows as they come. */
class Batch {
  private numbers = new Float64Array(1024)
  private length = 0

  push(slot: number, minX: number, minY: number, maxX: number, maxY: number): void {
    if (this.length + 5 > this.numbers.length) {
      const grown = new Float64Array(this.numbers.length * 2)
      grown.set(this.numbers)
      this.numbers = grown
    }
    const at = this.length
    this.numbers[at] = slot
    this.numbers[at + 1] = minX
    this.numbers[at + 2] = minY
    this.numbers[at + 3] = maxX
    this.numbers[at + 4] = maxY
    this.length = at + 5
  }

  get empty(): boolean {
    return this.length === 0
  }

  records(): Float64Array {
    return this.numbers.subarray(0, this.length)
  }
}

type IndexedGraph = Pick<SceneGraph, 'getNode' | 'closest' | 'rootId' | 'nodeCount'>

/**
 * Where the layers of a document sit on the canvas, kept in the engine's R-tree, so a click
 * finds the few layers under it instead of walking the document. Each layer's box is the
 * axis-aligned box of its rotated and flipped bounds on the canvas, the shape hit testing
 * checks. A page is indexed the first time a point on it is looked up; the graph reports what
 * moves, and the boxes are brought up to date on the next lookup.
 */
export class LayerIndex {
  /** The engine's tree; undefined before the first lookup, null where the engine is off. */
  private tree: SpatialIndex | null | undefined
  private readonly slots = new Map<string, number>()
  private ids: (string | undefined)[] = []
  private free: number[] = []
  private readonly pages = new Set<string>()
  /** Layers whose box, and every box inside them, may have changed since the last lookup. */
  private readonly changed = new Set<string>()
  private stale = false
  /** The document size from which lookups use the index; tests lower it. */
  minLayers = SPATIAL_INDEX_MIN_LAYERS

  constructor(private readonly graph: IndexedGraph) {}

  /** A layer appeared, moved, was resized or left: its box and those inside it change. */
  moved(id: string): void {
    if (this.pages.size > 0 && !this.stale) this.changed.add(id)
  }

  /** Layers changed without telling which, as a snapshot restore does: start over. */
  reset(): void {
    if (this.pages.size > 0) this.stale = true
    this.changed.clear()
  }

  /**
   * The layers inside `scopeId` whose boxes may hold the point grown by `pad` on every side,
   * with all their ancestors: a hit test then only needs to look into these. Undefined when the
   * document is small or the engine is off, and the hit test should look everywhere.
   */
  around(scopeId: string, x: number, y: number, pad: number): ReadonlySet<string> | undefined {
    if (this.graph.nodeCount < this.minLayers) return undefined
    const page = this.pageOf(scopeId)
    if (!page) return undefined
    const tree = this.ensureTree()
    if (!tree) return undefined
    this.refresh(tree, page)

    const under = new Set<string>()
    // Stops at an ancestor already in the set, whose own ancestors are there too.
    const addUnlessKnown = (node: SceneNode): boolean => {
      if (under.has(node.id)) return true
      under.add(node.id)
      return false
    }
    for (const slot of tree.query(x - pad, y - pad, x + pad, y + pad)) {
      const id = this.ids[slot]
      if (id !== undefined) this.graph.closest(id, addUnlessKnown)
    }
    return under
  }

  private ensureTree(): SpatialIndex | null {
    if (this.tree === undefined) this.tree = SpatialIndex.create() ?? null
    return this.tree
  }

  /** The page a layer is on: the ancestor whose parent is the document root. */
  private pageOf(id: string): SceneNode | undefined {
    const { rootId } = this.graph
    return this.graph.closest(id, (node) => node.parentId === rootId)
  }

  private refresh(tree: SpatialIndex, page: SceneNode): void {
    const fresh = !this.pages.has(page.id)
    this.pages.add(page.id)
    // Many scattered changes cost more one by one than a bulk load of every box.
    if (this.changed.size > Math.max(1000, this.slots.size / 8)) this.stale = true
    if (this.stale) {
      this.rebuild(tree)
      return
    }
    const batch = new Batch()
    if (fresh) this.writePage(page, batch)
    const seen = new Set<string>()
    for (const id of this.changed) this.writeChanged(id, batch, seen)
    this.changed.clear()
    if (!batch.empty) tree.update(batch.records())
  }

  private rebuild(tree: SpatialIndex): void {
    this.slots.clear()
    this.ids = []
    this.free = []
    this.changed.clear()
    this.stale = false
    const batch = new Batch()
    for (const pageId of this.pages) {
      const page = this.graph.getNode(pageId)
      if (page?.parentId === this.graph.rootId) this.writePage(page, batch)
      else this.pages.delete(pageId)
    }
    tree.load(batch.records())
  }

  private writePage(page: SceneNode, batch: Batch): void {
    const world = getWorldMatrix(page, this.graph)
    for (const childId of page.childIds) {
      const child = this.graph.getNode(childId)
      if (child) this.writeTree(child, world, batch, null)
    }
  }

  private writeChanged(id: string, batch: Batch, seen: Set<string>): void {
    if (seen.has(id)) return
    const node = this.graph.getNode(id)
    const page = node ? this.pageOf(id) : undefined
    if (!node || !page || node.id === page.id) {
      this.remove(id, batch)
      return
    }
    if (!this.pages.has(page.id)) {
      // It moved to a page that is not indexed: it and its layers leave the tree.
      this.removeTree(node, batch, seen)
      return
    }
    const parent = node.parentId ? this.graph.getNode(node.parentId) : undefined
    const world = parent ? getWorldMatrix(parent, this.graph) : Matrix.identity()
    this.writeTree(node, world, batch, seen)
  }

  /** Writes the box of `node` and of every layer inside it, from its parent's world matrix. */
  private writeTree(
    node: SceneNode,
    parentWorld: Mat3,
    batch: Batch,
    seen: Set<string> | null
  ): void {
    if (seen) {
      if (seen.has(node.id)) return
      seen.add(node.id)
    }
    const slot = this.slotOf(node.id)
    let world: Mat3 | null = null
    if (!node.rotation && !node.flipX && !node.flipY && isTranslation(parentWorld)) {
      // Most layers: a translation of their parent, so the box needs no matrix of its own.
      const x = parentWorld[2] + node.x
      const y = parentWorld[5] + node.y
      batch.push(slot, x - EDGE, y - EDGE, x + node.width + EDGE, y + node.height + EDGE)
      if (node.childIds.length > 0) world = Matrix.translated(x, y)
    } else {
      world = Matrix.multiply(parentWorld, getNodeLocalMatrix(node))
      const box = getAxisAlignedBoundsThrough(world, node)
      batch.push(
        slot,
        box.x - EDGE,
        box.y - EDGE,
        box.x + box.width + EDGE,
        box.y + box.height + EDGE
      )
    }
    if (!world) return
    for (const childId of node.childIds) {
      const child = this.graph.getNode(childId)
      if (child) this.writeTree(child, world, batch, seen)
    }
  }

  private removeTree(node: SceneNode, batch: Batch, seen: Set<string>): void {
    if (seen.has(node.id)) return
    seen.add(node.id)
    this.remove(node.id, batch)
    for (const childId of node.childIds) {
      const child = this.graph.getNode(childId)
      if (child) this.removeTree(child, batch, seen)
    }
  }

  private slotOf(id: string): number {
    const known = this.slots.get(id)
    if (known !== undefined) return known
    const slot = this.free.pop() ?? this.ids.length
    this.slots.set(id, slot)
    this.ids[slot] = id
    return slot
  }

  private remove(id: string, batch: Batch): void {
    const slot = this.slots.get(id)
    if (slot === undefined) return
    this.slots.delete(id)
    this.ids[slot] = undefined
    this.free.push(slot)
    // A NaN left edge removes the slot.
    batch.push(slot, Number.NaN, 0, 0, 0)
  }
}
