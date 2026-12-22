import { omit, partition } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '../'
import { diffLayers, isInternalPage, type LayerChange } from './layers'
import { placeAfterNearest } from './order'

/**
 * Bringing one state's layer changes into another, as a branch merge or an update from main
 * does in Figma: each change is taken or left on its own. A change is taken as the layer is in
 * the incoming state, as a whole; one that cannot be placed, such as a layer added inside a
 * frame the target removed, is skipped and reported.
 */

export interface LayerMerge {
  /** What the incoming state changed since the base. */
  changes: LayerChange[]
  /** IDs of changed layers the target also changed since the base: taking one replaces that. */
  conflicts: Set<string>
}

/** The IDs both lists of changes name, in `incoming`'s order. */
export function changedOnBothSides(
  incoming: readonly { id: string }[],
  own: readonly { id: string }[]
): string[] {
  const ownIds = new Set(own.map(({ id }) => id))
  return incoming.flatMap(({ id }) => (ownIds.has(id) ? [id] : []))
}

/**
 * The changes `incoming` made since `base`, and which of them meet changes `target` made since
 * then. Without a base, as from a server older than branch bases, the target is the base and
 * every difference is the incoming one's.
 */
export function layerMerge(
  base: SceneGraph | null,
  target: SceneGraph,
  incoming: SceneGraph
): LayerMerge {
  const changes = diffLayers(base ?? target, incoming)
  const own = base ? diffLayers(base, target) : []
  return { changes, conflicts: new Set(changedOnBothSides(changes, own)) }
}

/** One edit of `target` that takes layers as `from` has them. */
class LayerTransfer {
  constructor(
    private readonly target: SceneGraph,
    private readonly from: SceneGraph
  ) {}

  /** Makes one change; false when the target has no place for it. */
  take(change: LayerChange): boolean {
    if (change.kind === 'removed') {
      this.target.deleteNode(change.id)
      return true
    }
    const layer = this.from.getNode(change.id)
    // A layer the target already has cannot be added, nor one it lacks changed.
    if (!layer || this.target.hasNode(layer.id) === (change.kind === 'added')) return false
    if (change.fields.length > 0) this.takeFields(layer, change.fields)
    if (change.kind === 'changed' && !change.moved) return true
    const parent = this.parentFor(layer)
    if (!parent) return false
    if (change.kind === 'added') this.copy(layer, parent.id)
    this.place(layer, parent)
    return true
  }

  private takeFields(layer: SceneNode, fields: readonly (keyof SceneNode)[]): void {
    const [present, absent] = partition(fields, (field) => field in layer)
    const values = Object.fromEntries(present.map((field) => [field, layer[field]]))
    const changes = structuredClone({ ...values, source: layer.source })
    this.target.restoreNodeProperties(layer.id, changes, absent)
  }

  /**
   * The target's counterpart of the layer's parent; roots differ. A style taken into a document
   * without the page that holds styles brings that page.
   */
  private parentFor({ parentId }: SceneNode): SceneNode | undefined {
    const { target, from } = this
    if (!parentId) return undefined
    const counterpart = target.getNode(parentId === from.rootId ? target.rootId : parentId)
    if (counterpart) return counterpart
    const page = from.getNode(parentId)
    return page && isInternalPage(from, page) ? this.copyAlone(page, target.rootId) : undefined
  }

  private copyAlone(layer: SceneNode, parentId: string): SceneNode {
    const fields = structuredClone(omit(layer, ['id', 'parentId', 'childIds']))
    return this.target.createNodeWithId(layer.id, layer.type, parentId, fields)
  }

  private copy(layer: SceneNode, parentId: string): void {
    this.copyAlone(layer, parentId)
    for (const child of this.from.getChildren(layer.id)) this.copy(child, layer.id)
  }

  private place(layer: SceneNode, parent: SceneNode): void {
    const order = this.from.getNode(layer.parentId ?? '')?.childIds ?? []
    const others = parent.childIds.filter((id) => id !== layer.id)
    const index = placeAfterNearest(order, layer.id, others)
    const inPlace = parent.childIds[index] === layer.id
    if (inPlace && this.target.getNode(layer.id)?.parentId === parent.id) return
    this.target.insertChildAt(layer.id, parent.id, index)
  }
}

/**
 * Applies the chosen changes of `from` to `target` as one edit, with the images they use.
 * Returns the IDs of the changes that could not be placed.
 */
export function applyLayerChanges(
  target: SceneGraph,
  from: SceneGraph,
  changes: readonly LayerChange[]
): string[] {
  for (const [hash, image] of from.images)
    if (!target.images.has(hash)) target.images.set(hash, image)
  // Removals last, so a layer moved out of a removed frame is placed before the frame goes.
  const [removals, others] = partition(changes, (change) => change.kind === 'removed')
  const transfer = new LayerTransfer(target, from)
  const skipped: string[] = []
  target.withBufferedEvents(() => {
    for (const change of [...others, ...removals])
      if (!transfer.take(change)) skipped.push(change.id)
  })
  return skipped
}
