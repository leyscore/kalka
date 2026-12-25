import { SpatialIndex } from '@kalka/engine'

import type { SceneGraph, SceneNode } from './'
import {
  getAxisAlignedBoundsThrough,
  getNodeLocalMatrix,
  getWorldMatrix,
  type LayerReader
} from './coordinate'
import { drawnLayers } from './drawn-shifts'
import Matrix, { type Mat3 } from './matrix'
import type { NodeFields } from './packed/layer'

/**
 * Below this many layers in the document, walking the layers under a point is as fast as asking
 * the index, and the index is not built.
 */
export const SPATIAL_INDEX_MIN_LAYERS = 4000

/**
 * Layers a lookup writes at most while the index of a page is being built, so the first lookups
 * on a large page do not stall a frame; hit tests walk the page until the index is complete.
 */
const BUILD_STEP = 1500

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

type IndexedGraph = Pick<
  SceneGraph,
  'getNode' | 'readNodeFields' | 'closest' | 'rootId' | 'nodeCount'
>

/** What a layer's box comes from. */
const BOX_FIELDS = [
  'type',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'flipX',
  'flipY',
  'childIds'
] as const
type BoxLayer = NodeFields<(typeof BOX_FIELDS)[number]>

/** How many layers `writeTrees` reads at once: far fewer reads, and few past its budget. */
const READ_AT_ONCE = 200

/** What a hit test needs to look at around a point. */
export interface LayersAround {
  /** The layers whose boxes may hold the point, with their ancestors. */
  layers: ReadonlySet<string>
  /**
   * Layers still moving, whose boxes inside wait until they settle: a hit test looks at
   * everything inside them. Each is in `layers` too, with its ancestors.
   */
  moving: ReadonlySet<string>
}

/** A layer whose box is still to write, with its parent's world matrix. */
interface Pending {
  id: string
  parentWorld: Mat3
}

/** A page's index being built over several lookups. */
interface PageBuild {
  pageId: string
  pending: Pending[]
}

/**
 * Where the layers of a document sit on the canvas, kept in the engine's R-tree, so a click
 * finds the few layers under it instead of walking the document. Each layer's box is the
 * axis-aligned box of its rotated and flipped bounds on the canvas, the shape hit testing
 * checks.
 *
 * A page is indexed by {@link LayerIndex.prepare} while nothing else goes on, or from the first
 * time a point on it is looked up, a step per lookup on a large page. The graph reports what moves, and boxes are brought up to date on the next lookup. A
 * container that moves again between lookups, as one dragged across the canvas does, is looked
 * into whole instead, and its boxes are written once it stays put, so a drag does not rewrite
 * thousands of boxes a frame.
 */
export class LayerIndex {
  /** The engine's tree; undefined before the first lookup, null where the engine is off. */
  private tree: SpatialIndex | null | undefined
  private readonly slots = new Map<string, number>()
  private ids: (string | undefined)[] = []
  private free: number[] = []
  /** Pages whose layers are all in the tree. */
  private readonly pages = new Set<string>()
  private building: PageBuild | null = null
  /** Layers whose box, and every box inside them, may have changed since the last lookup. */
  private readonly changed = new Set<string>()
  /** Layers whose own box changed size, while the boxes inside them stay. */
  private readonly resizedOnly = new Set<string>()
  /** Containers that moved, whose boxes inside wait until a lookup finds them still. */
  private readonly moving = new Set<string>()
  private stale = false
  /** The document size from which lookups use the index; tests lower it. */
  minLayers = SPATIAL_INDEX_MIN_LAYERS
  /** Layers a lookup writes at most while a page is being indexed; tests lower it. */
  buildStep = BUILD_STEP

  private readonly watchers = new Set<(id: string | null) => void>()

  constructor(private readonly graph: IndexedGraph) {}

  /**
   * Tells `watcher` of each layer whose place or size changes, whether the page is indexed or
   * not, and null when any may have; returns how to stop. For what keeps the boxes of a few
   * layers across frames.
   */
  watch(watcher: (id: string | null) => void): () => void {
    this.watchers.add(watcher)
    return () => this.watchers.delete(watcher)
  }

  /** A layer appeared, moved, was resized or left: its box and those inside it change. */
  moved(id: string): void {
    for (const watcher of this.watchers) watcher(id)
    if (this.stale || (this.pages.size === 0 && !this.building)) return
    this.changed.add(id)
    // Many scattered changes cost more one by one than indexing the page again.
    if (this.changed.size > Math.max(1000, this.slots.size / 8)) this.startOver()
  }

  /** A layer changed size without moving what is inside it: only its own box changes. */
  resized(id: string): void {
    for (const watcher of this.watchers) watcher(id)
    if (this.stale || (this.pages.size === 0 && !this.building)) return
    this.resizedOnly.add(id)
    if (this.resizedOnly.size > Math.max(1000, this.slots.size / 8)) this.startOver()
  }

  /** Layers changed without telling which, as a snapshot restore does: start over. */
  reset(): void {
    for (const watcher of this.watchers) watcher(null)
    this.startOver()
  }

  private startOver(): void {
    if (this.pages.size > 0 || this.building) this.stale = true
    this.changed.clear()
    this.resizedOnly.clear()
    this.moving.clear()
  }

  /** Whether looking up a point on the page has no indexing to do first, as on a small document. */
  isReady(pageId: string): boolean {
    if (this.tree === null || this.graph.nodeCount < this.minLayers) return true
    return !this.stale && this.pages.has(pageId)
  }

  /**
   * Indexes the next layers of the page. A drag looks up a point at each move, so a page that is
   * not indexed before it starts is indexed in the frames of the drag.
   */
  prepare(pageId: string): void {
    if (this.isReady(pageId)) return
    const page = this.pageOf(pageId)
    const tree = this.ensureTree()
    if (page && tree) this.isIndexed(tree, page)
  }

  /** Whether the page is in the tree, after indexing its next layers where it was not. */
  private isIndexed(tree: SpatialIndex, page: SceneNode): boolean {
    if (this.stale) this.clear(tree)
    return this.pages.has(page.id) || this.indexStep(tree, page)
  }

  /**
   * The layers inside `scopeId` whose boxes may hold the point grown by `pad` on every side,
   * with all their ancestors: a hit test then only needs to look into these, and into whatever
   * is inside the containers still moving. Undefined when the document is small, the engine is
   * off or the page's index is not complete yet: the hit test should then look everywhere.
   */
  around(scopeId: string, x: number, y: number, pad: number): LayersAround | undefined {
    if (this.graph.nodeCount < this.minLayers) return undefined
    const page = this.pageOf(scopeId)
    if (!page) return undefined
    const tree = this.ensureTree()
    if (!tree || !this.isIndexed(tree, page)) return undefined
    this.refresh(tree)

    const layers = new Set<string>()
    // Stops at an ancestor already in the set, whose own ancestors are there too.
    const addUnlessKnown = (node: SceneNode): boolean => {
      if (layers.has(node.id)) return true
      layers.add(node.id)
      return false
    }
    for (const slot of tree.query(x - pad, y - pad, x + pad, y + pad)) {
      const id = this.ids[slot]
      if (id !== undefined) this.graph.closest(id, addUnlessKnown)
    }
    for (const id of this.moving) this.graph.closest(id, addUnlessKnown)
    return { layers, moving: this.moving }
  }

  private get drawn(): LayerReader {
    return drawnLayers(this.graph)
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

  private clear(tree: SpatialIndex): void {
    this.slots.clear()
    this.ids = []
    this.free = []
    this.pages.clear()
    this.building = null
    this.changed.clear()
    this.resizedOnly.clear()
    this.moving.clear()
    this.stale = false
    tree.load(new Float64Array())
  }

  /** Writes the next layers of the page's index; true once the page is in the tree. */
  private indexStep(tree: SpatialIndex, page: SceneNode): boolean {
    if (this.building?.pageId !== page.id) {
      // Another page's build starts over when it is looked at again.
      const world = getWorldMatrix(page, this.drawn)
      const pending = page.childIds.map((id) => ({ id, parentWorld: world })).reverse()
      this.building = { pageId: page.id, pending }
    }
    const build = this.building
    const batch = new Batch()
    this.writeTrees(build.pending, batch, null, this.buildStep)
    tree.update(batch.records())
    if (build.pending.length > 0) return false
    this.pages.add(page.id)
    this.building = null
    return true
  }

  private refresh(tree: SpatialIndex): void {
    const batch = new Batch()
    const seen = new Set<string>()
    for (const id of this.moving) {
      if (this.changed.has(id)) continue
      this.moving.delete(id)
      this.writeChanged(id, batch, seen)
    }
    for (const id of this.changed) {
      if (this.graph.getNode(id)?.childIds.length) this.moving.add(id)
      else this.writeChanged(id, batch, seen)
    }
    // After the moves: a layer that also moved has its box written already.
    for (const id of this.resizedOnly) {
      if (!this.changed.has(id) && !seen.has(id)) this.writeOwnBox(id, batch, seen)
    }
    this.changed.clear()
    this.resizedOnly.clear()
    if (!batch.empty) tree.update(batch.records())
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
    const parentWorld = parent ? getWorldMatrix(parent, this.drawn) : Matrix.identity()
    this.writeTrees([{ id, parentWorld }], batch, seen, Number.POSITIVE_INFINITY)
  }

  /** Writes the box of a layer whose size changed, leaving the boxes inside it. */
  private writeOwnBox(id: string, batch: Batch, seen: Set<string>): void {
    const node = this.graph.getNode(id)
    const page = node ? this.pageOf(id) : undefined
    if (!node || !page || !this.pages.has(page.id) || node.id === page.id) {
      this.writeChanged(id, batch, seen)
      return
    }
    seen.add(id)
    const parent = node.parentId ? this.graph.getNode(node.parentId) : undefined
    this.writeBox(node, parent ? getWorldMatrix(parent, this.drawn) : Matrix.identity(), batch)
  }

  /**
   * Writes the boxes of the pending layers and of every layer inside them, until `budget` boxes
   * or a few more are written; what is left stays in `pending`. A large document's layers are
   * read in groups, as making an object of each one takes several times longer.
   */
  private writeTrees(
    pending: Pending[],
    batch: Batch,
    seen: Set<string> | null,
    budget: number
  ): void {
    const { drawn } = this
    for (let written = 0; written < budget && pending.length > 0;) {
      const parents = new Map<string, Mat3>()
      for (const { id, parentWorld } of pending.splice(-READ_AT_ONCE))
        if (!seen?.has(id)) parents.set(id, parentWorld)
      for (const layer of this.graph.readNodeFields(parents.keys(), BOX_FIELDS)) {
        const parentWorld = parents.get(layer.id)
        if (!parentWorld) continue
        seen?.add(layer.id)
        written++
        const world = this.writeBox(layer, parentWorld, batch, drawn)
        for (const id of layer.childIds) pending.push({ id, parentWorld: world })
      }
    }
  }

  /** Writes the node's box; returns its world matrix. */
  private writeBox(
    node: BoxLayer,
    parentWorld: Mat3,
    batch: Batch,
    { shiftOf }: LayerReader = this.drawn
  ): Mat3 {
    const slot = this.slotOf(node.id)
    const shift = shiftOf?.(node.id)
    const place = shift ? { x: node.x + shift.x, y: node.y + shift.y } : node
    if (!node.rotation && !node.flipX && !node.flipY && isTranslation(parentWorld)) {
      // Most layers: a translation of their parent, so the box needs no matrix of its own.
      const x = parentWorld[2] + place.x
      const y = parentWorld[5] + place.y
      batch.push(slot, x - EDGE, y - EDGE, x + node.width + EDGE, y + node.height + EDGE)
      return node.childIds.length > 0 ? Matrix.translated(x, y) : parentWorld
    }
    const world = Matrix.multiply(parentWorld, getNodeLocalMatrix(node, place))
    const box = getAxisAlignedBoundsThrough(world, node)
    batch.push(
      slot,
      box.x - EDGE,
      box.y - EDGE,
      box.x + box.width + EDGE,
      box.y + box.height + EDGE
    )
    return world
  }

  private removeTree(node: SceneNode, batch: Batch, seen: Set<string>): void {
    const pending = [node.id]
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      if (seen.has(id)) continue
      seen.add(id)
      this.remove(id, batch)
      pending.push(...(this.graph.getNode(id)?.childIds ?? []))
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
