import { GraphStore } from '@kalka/engine'

import type { InstanceOverrideState } from '../instance-overrides'
import { lockNode } from '../node-lock'
import type { NodeType, SceneNode } from '../types'
import type { PackedLayers } from './batch'
import {
  type NodeFields,
  overridesToKeep,
  packLayer,
  type ReadableField,
  type SearchField,
  holdsText,
  setsField,
  unpackFields,
  unpackLayer
} from './layer'

/** A layer kept in the engine's memory, with its object for as long as something uses it. */
class PackedLayer {
  /** Its `source.id`, once `sourceIds` has read it: a packed layer does not change. */
  sourceId: string | null | undefined

  constructor(
    readonly slot: number,
    public object: WeakRef<SceneNode> | undefined,
    readonly overrides: InstanceOverrideState | undefined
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
  /** Layers left alone that have to stay objects, as `packLayer` refused them. */
  private readonly refused = new Set<string>()

  /** The copies that read this map's slots, and the slots to free once there are none. */
  private copies = 0
  private readonly unused: number[] = []

  private constructor(
    private readonly store: GraphStore,
    /** Whether the slots are another map's, to read only. */
    private readonly borrows = false
  ) {
    super()
  }

  /** A map with the layers of `nodes`, in order; undefined where the engine cannot run. */
  static create(nodes: Iterable<[string, SceneNode]> = []): PackedNodeMap | undefined {
    const store = GraphStore.create()
    if (!store) return undefined
    const map = new PackedNodeMap(store)
    for (const [id, node] of nodes) map.set(id, node)
    return map
  }

  /**
   * A copy to change apart from this map, for as long as `use` runs. It has the layers as they
   * are now, and only makes objects of the packed ones that it reads.
   */
  async lendCopy<T>(use: (copy: PackedNodeMap) => Promise<T>): Promise<T> {
    const copy = new PackedNodeMap(this.store, true)
    for (const [id, layer] of this.layers)
      if (layer instanceof PackedLayer) {
        const lent = new PackedLayer(layer.slot, undefined, layer.overrides)
        lent.sourceId = layer.sourceId
        copy.layers.set(id, lent)
      } else {
        const object = { ...layer, childIds: [...layer.childIds] }
        lockNode(object, this.size)
        copy.set(id, object)
      }
    this.copies++
    try {
      return await use(copy)
    } finally {
      this.copies--
      if (this.copies === 0) for (const slot of this.unused.splice(0)) this.store.delete(slot)
    }
  }

  /** Frees a slot, once no copy reads it any more. */
  private free(slot: number): void {
    if (this.borrows) return
    if (this.copies > 0) this.unused.push(slot)
    else this.store.delete(slot)
  }

  /** Says that a layer is about to be written: it stays an object until left alone again. */
  wake(id: string): void {
    const layer = this.layers.get(id)
    if (!layer) return
    if (layer instanceof PackedLayer) {
      // Whoever is about to write holds the layer's object, so this is that very object.
      this.layers.set(id, this.read(id, layer))
      this.free(layer.slot)
    }
    this.idle.delete(id)
    this.refused.delete(id)
    this.recent.add(id)
  }

  /**
   * Packs up to `limit` of the layers no one wrote for a round, for a host to call when it is
   * idle. Returns whether the round has more to pack. The call after a round starts the next
   * and packs nothing, so how far apart rounds are is how long a layer is left alone first.
   */
  settle(limit: number): boolean {
    // A layer cannot be packed anew while a copy still reads the slot it had.
    if (this.borrows || this.copies > 0) return false
    if (this.idle.size === 0) {
      this.idle = this.recent
      this.recent = new Set()
      return false
    }
    let count = 0
    for (const id of this.idle) {
      if (count++ >= limit) return true
      this.idle.delete(id)
      const node = this.layers.get(id)
      if (!node || node instanceof PackedLayer) continue
      const slot = packLayer(this.store, id, node)
      if (slot !== undefined)
        this.layers.set(id, new PackedLayer(slot, new WeakRef(node), overridesToKeep(node)))
      else this.refused.add(id)
    }
    return false
  }

  /**
   * Adds layers another thread packed, after those here, without making their objects. Throws,
   * and adds none, when one of them is here already.
   */
  load({ ids, batch, overrides, objects }: PackedLayers): void {
    if (ids.some((id) => this.layers.has(id))) throw new Error('A loaded layer is here already')
    const slots = this.store.loadBatch(batch)
    let next = 0
    for (const [index, id] of ids.entries()) {
      const object = objects.get(index)
      if (object) this.set(id, object)
      else this.layers.set(id, new PackedLayer(slots[next++], undefined, overrides.get(index)))
    }
  }

  /** The layers of one of `types`, in order, found without reading the others. */
  ofType(types: readonly NodeType[]): SceneNode[] {
    return this.search(this.store.slotsEqual('type', types), (node) => types.includes(node.type))
  }

  /** The layers `setsField` holds for, in order, found without reading the others. */
  setting(fields: readonly SearchField[]): SceneNode[] {
    return this.search(this.store.slotsSetting(fields), (node) => setsField(node, fields))
  }

  /** The layers whose name starts with `prefix`, in order, found without reading the others. */
  named(prefix: string): SceneNode[] {
    return this.search(this.store.slotsStarting('name', prefix), (node) =>
      node.name.startsWith(prefix)
    )
  }

  /**
   * The ids of the layers with the text `text` somewhere in `field`, at any depth, in order. A
   * few more may be among them.
   */
  holding(field: SearchField, text: string): string[] {
    const found = new Set(this.store.slotsHolding(field, text))
    const ids: string[] = []
    if (found.size === 0 && !this.someObject((node) => holdsText(node[field], text))) return ids
    for (const [id, layer] of this.layers)
      if (layer instanceof PackedLayer ? found.has(layer.slot) : holdsText(layer[field], text))
        ids.push(id)
    return ids
  }

  /** `fields` of the layers in `ids`, in order, leaving out ids not here; makes no objects. */
  readFields<Field extends ReadableField>(
    ids: Iterable<string>,
    fields: readonly Field[]
  ): NodeFields<Field>[] {
    const found: Array<NodeFields<Field> | undefined> = []
    const packedIds: string[] = []
    const slots: number[] = []
    for (const id of ids) {
      const layer = this.layers.get(id)
      if (!layer) continue
      const object = layer instanceof PackedLayer ? layer.object?.deref() : layer
      found.push(object)
      if (object || !(layer instanceof PackedLayer)) continue
      packedIds.push(id)
      slots.push(layer.slot)
    }
    const packed = unpackFields(this.store, packedIds, slots, fields)[Symbol.iterator]()
    return found.flatMap((node) => node ?? packed.next().value ?? [])
  }

  /**
   * The id of every layer with its `source.id`, in order. A layer's source takes long to read
   * for that alone, so each packed layer's is read once.
   */
  sourceIds(): Array<[id: string, sourceId: string | null]> {
    const unread = new Map<string, PackedLayer>()
    for (const [id, layer] of this.layers)
      if (layer instanceof PackedLayer && layer.sourceId === undefined) unread.set(id, layer)
    for (const { id, source } of this.readFields(unread.keys(), ['source'])) {
      const layer = unread.get(id)
      if (layer) layer.sourceId = source.id
    }
    return Array.from(this.layers, ([id, layer]) => {
      return [id, (layer instanceof PackedLayer ? layer.sourceId : layer.source.id) ?? null]
    })
  }

  /**
   * The ids of the layers of one of `types` among `ids`, in the order of `ids`; makes no objects.
   */
  idsOfType(types: readonly NodeType[], ids: readonly string[]): string[] {
    const found = new Set(this.store.slotsEqual('type', types))
    return ids.filter((id) => {
      const layer = this.layers.get(id)
      if (layer instanceof PackedLayer) return found.has(layer.slot)
      return !!layer && types.includes(layer.type)
    })
  }

  /** Whether a layer held as an object passes `matches`; a search that finds none ends there. */
  private someObject(matches: (node: SceneNode) => boolean): boolean {
    for (const ids of [this.recent, this.idle, this.refused])
      for (const id of ids) {
        const layer = this.layers.get(id)
        if (layer && !(layer instanceof PackedLayer) && matches(layer)) return true
      }
    return false
  }

  /** The packed layers in `slots` and the others that pass `matches`, in the map's order. */
  private search(slots: readonly number[], matches: (node: SceneNode) => boolean): SceneNode[] {
    const found = new Set(slots)
    const nodes: SceneNode[] = []
    if (found.size === 0 && !this.someObject(matches)) return nodes
    for (const [id, layer] of this.layers)
      if (layer instanceof PackedLayer ? found.has(layer.slot) : matches(layer))
        nodes.push(this.read(id, layer))
    return nodes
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
    const node = unpackLayer(this.store, id, layer.slot, layer.overrides)
    lockNode(node, this.size)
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
    if (layer instanceof PackedLayer) this.free(layer.slot)
    this.layers.set(id, node)
    this.idle.delete(id)
    this.refused.delete(id)
    this.recent.add(id)
    return this
  }

  override delete(id: string): boolean {
    const layer = this.layers.get(id)
    if (layer instanceof PackedLayer) this.free(layer.slot)
    this.idle.delete(id)
    this.refused.delete(id)
    this.recent.delete(id)
    return this.layers.delete(id)
  }

  override clear(): void {
    for (const layer of this.layers.values())
      if (layer instanceof PackedLayer) this.free(layer.slot)
    this.layers.clear()
    this.idle.clear()
    this.refused.clear()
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
