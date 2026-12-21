import { GraphStore } from '@kalka/engine'

import type { SceneNode } from '../types'
import { packLayer, unpackLayer } from './layer'

/** A layer kept in the engine's memory, with its object for as long as something uses it. */
class PackedLayer {
  constructor(
    readonly slot: number,
    public object: WeakRef<SceneNode> | undefined
  ) {}
}

/**
 * A document's layers by id. Layers left alone move into the engine's memory, about a quarter of
 * what their objects take, and come back as objects when read. Until its object is collected, a
 * layer reads as the very same object, so code may hold on to one and compare it by identity.
 *
 * Before a layer is written, `wake` has to hear of it: what is written into a packed layer's
 * object without that is lost.
 */
export class PackedNodeMap extends Map<string, SceneNode> {
  private readonly layers = new Map<string, SceneNode | PackedLayer>()
  /** Layers held as objects: those added or written since the last full round, and before it. */
  private recent = new Set<string>()
  private idle = new Set<string>()

  private constructor(private readonly store: GraphStore) {
    super()
  }

  /** Undefined where the engine cannot run. */
  static create(): PackedNodeMap | undefined {
    const store = GraphStore.create()
    return store ? new PackedNodeMap(store) : undefined
  }

  /** Says that a layer is about to be written: it stays an object until left alone again. */
  wake(node: SceneNode): void {
    const layer = this.layers.get(node.id)
    if (!layer) return
    if (layer instanceof PackedLayer) {
      // A copy that was never in the map, or no longer is, does not replace the layer.
      if (layer.object?.deref() !== node) return
      this.store.delete(layer.slot)
      this.layers.set(node.id, node)
    } else if (layer !== node) return
    this.idle.delete(node.id)
    this.recent.add(node.id)
  }

  /**
   * Packs up to `limit` layers that no one wrote since the last round, for a host to call when it
   * is idle. Returns whether more are left; a layer just written waits one more round.
   */
  settle(limit: number): boolean {
    if (this.idle.size === 0) {
      this.idle = this.recent
      this.recent = new Set()
      return this.idle.size > 0
    }
    let count = 0
    for (const id of this.idle) {
      if (count++ >= limit) return true
      this.idle.delete(id)
      const node = this.layers.get(id)
      if (!node || node instanceof PackedLayer) continue
      const slot = packLayer(this.store, id, node)
      if (slot !== undefined) this.layers.set(id, new PackedLayer(slot, new WeakRef(node)))
    }
    return this.recent.size > 0
  }

  /** How many layers are in the engine's memory. */
  get packedCount(): number {
    return this.store.size
  }

  /** Bytes the packed layers take in the engine's memory. */
  get packedBytes(): number {
    return this.store.byteSize
  }

  private read(id: string, layer: SceneNode | PackedLayer): SceneNode {
    if (!(layer instanceof PackedLayer)) return layer
    const object = layer.object?.deref()
    if (object) return object
    const node = unpackLayer(this.store, id, layer.slot)
    layer.object = new WeakRef(node)
    return node
  }

  override get(id: string): SceneNode | undefined {
    const layer = this.layers.get(id)
    return layer && this.read(id, layer)
  }

  override has(id: string): boolean {
    return this.layers.has(id)
  }

  override get size(): number {
    return this.layers.size
  }

  override set(id: string, node: SceneNode): this {
    const layer = this.layers.get(id)
    if (layer instanceof PackedLayer) this.store.delete(layer.slot)
    this.layers.set(id, node)
    this.idle.delete(id)
    this.recent.add(id)
    return this
  }

  override delete(id: string): boolean {
    const layer = this.layers.get(id)
    if (layer instanceof PackedLayer) this.store.delete(layer.slot)
    this.idle.delete(id)
    this.recent.delete(id)
    return this.layers.delete(id)
  }

  override clear(): void {
    for (const layer of this.layers.values())
      if (layer instanceof PackedLayer) this.store.delete(layer.slot)
    this.layers.clear()
    this.idle.clear()
    this.recent.clear()
  }

  override keys(): MapIterator<string> {
    return this.layers.keys()
  }

  override *entries(): MapIterator<[string, SceneNode]> {
    for (const [id, layer] of this.layers) yield [id, this.read(id, layer)]
  }

  override *values(): MapIterator<SceneNode> {
    for (const [id, layer] of this.layers) yield this.read(id, layer)
  }

  override [Symbol.iterator](): MapIterator<[string, SceneNode]> {
    return this.entries()
  }

  override forEach(
    fn: (node: SceneNode, id: string, map: Map<string, SceneNode>) => void,
    self?: unknown
  ): void {
    for (const [id, node] of this.entries()) fn.call(self, node, id, this)
  }
}
