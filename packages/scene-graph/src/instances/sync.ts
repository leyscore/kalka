import { groupBy } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '../'
import { hasInstanceOverride, setInstanceOverride, sourceLayerId } from '../instance-overrides'
import { ownsSlotContent, slotPropertyId } from '../slots/frames'
import { isInstance } from '../tree'
import { assignedFields, assignedProps, assignToNewCopies } from './assignments'
import { keepOwnContentSize, remeasureChangedText } from './content-size'
import {
  createInstanceSyncContext,
  hasUnplacedCopiesBelow,
  removeLeftoverCopies,
  restoreRemovedCopy,
  unplacedCopy,
  wasEmptied,
  type CopyRemovals,
  type InstanceSyncContext
} from './copies'
import { INSTANCE_SYNC_FIELDS, INSTANCE_SYNC_PROPS } from './fields'
import { changedFromOutside, KeptFields } from './kept-fields'
import { copyLayer, copyLayersInto, copyScale, layerAtScale, wouldNest } from './layer-copies'
import { placedByConstraints } from './placement'
import { followedFields, updateChanged } from './synced-fields'
import { followVectorGeometry } from './vector-geometry'

/**
 * Has an instance follow its component again: its own fields, then its layers, parent by parent,
 * but for what the instance changed. The copy of a layer that was moved in the component moves
 * with it, and what the instance has of its own stays.
 */
export class InstanceSync {
  private readonly context: InstanceSyncContext

  constructor(
    private readonly graph: SceneGraph,
    private readonly instance: SceneNode
  ) {
    this.context = createInstanceSyncContext(instance.id, instance.instanceOverrides)
  }

  run(component: SceneNode, removals: CopyRemovals): void {
    const { graph, instance } = this
    const source = layerAtScale(component, instance.componentScale)
    const kept = new KeptFields([
      ...changedFromOutside(graph, instance),
      instance.instanceOverrides.self.keys()
    ])
    const updates = followedFields(instance, source, INSTANCE_SYNC_PROPS, kept)
    keepOwnContentSize(graph, updates, instance, source)
    updateChanged(graph, instance, updates)
    this.syncLayersIn(component, instance)
    removeLeftoverCopies(graph, this.context, removals)
  }

  private syncLayersIn(parent: SceneNode, parentCopy: SceneNode): void {
    if (wouldNest(this.graph, parent, parentCopy)) return
    const copies = this.findCopies(parent, parentCopy)
    const layers = this.graph.getChildren(parent.id)
    for (const layer of layers) {
      if (!copies.has(layer.id)) copies.set(layer.id, this.bringCopy(layer, parent, parentCopy))
    }
    const layerIds = new Set<string | null>(parent.childIds)
    for (const child of this.graph.getChildren(parentCopy.id)) {
      const isCopy = this.context.matched.has(child.id) || layerIds.has(this.copiedId(child))
      if (!isCopy) this.context.leftovers.add(child.id)
    }

    for (const layer of layers) {
      const copy = copies.get(layer.id)
      if (!copy) continue
      this.syncLayer(layer, copy, parent, parentCopy)
      if (this.goesInto(layer, copy)) this.syncLayersIn(layer, copy)
    }
    this.sortCopies(parent, parentCopy)
  }

  /** The layer of the component that a layer in the instance copies, by its id. */
  private copiedId(copy: SceneNode): string | null {
    return sourceLayerId(this.instance, copy)
  }

  /** The copies that are in their place already, by the id of the layer they copy. */
  private findCopies(parent: SceneNode, parentCopy: SceneNode): Map<string, SceneNode> {
    const copies = new Map<string, SceneNode>()
    const layerIds = new Set(parent.childIds)
    const unknown: SceneNode[] = []
    for (const copy of this.graph.getChildren(parentCopy.id)) {
      const copiedId = this.copiedId(copy)
      if (copiedId && layerIds.has(copiedId)) copies.set(copiedId, copy)
      else unknown.push(copy)
    }
    const missing = this.graph.getChildren(parent.id).filter(({ id }) => !copies.has(id))
    for (const [layer, copy] of pairByName(missing, unknown)) {
      this.linkCopy(copy, layer.id)
      copies.set(layer.id, copy)
    }
    for (const { id } of copies.values()) this.context.matched.add(id)
    return copies
  }

  private linkCopy(copy: SceneNode, layerId: string): void {
    const { instance, graph } = this
    // An instance already points at its own component.
    if (isInstance(copy))
      setInstanceOverride(
        instance.instanceOverrides,
        instance.id,
        copy.id,
        'sourceComponentId',
        layerId
      )
    else graph.setNodeFieldsRaw(copy.id, { componentId: layerId })
  }

  /**
   * Gets a copy for a layer that has none in its place: the one from where the layer was before,
   * the one that went when the layer was deleted, or a new one.
   */
  private bringCopy(layer: SceneNode, parent: SceneNode, parentCopy: SceneNode): SceneNode {
    const { graph, context } = this
    let copy =
      unplacedCopy(graph, context, layer.id, parentCopy.id) ??
      restoreRemovedCopy(graph, context, layer.id, parentCopy.id)
    if (copy) graph.insertChildAt(copy.id, parentCopy.id, parentCopy.childIds.length)
    else {
      copy = copyLayer(graph, layer, parent, parentCopy)
      // Copies that belong in this one come when it is synced in turn, and new ones with them.
      if (!hasUnplacedCopiesBelow(graph, context, layer.id))
        copyLayersInto(graph, layer.id, copy.id)
      assignToNewCopies(graph, copy)
    }
    context.matched.add(copy.id)
    return copy
  }

  private syncLayer(
    layer: SceneNode,
    copy: SceneNode,
    parent: SceneNode,
    parentCopy: SceneNode
  ): void {
    const { graph } = this
    const componentScale = copyScale(layer, parent, parentCopy)
    const source = layerAtScale(layer, componentScale)
    const assigned = assignedFields(graph, copy, layer)
    // What the copy of a nested instance changes of itself, but for what its component's has too.
    const { self: inherited } = layer.instanceOverrides
    const ownChanges = [...copy.instanceOverrides.self.keys()].filter(
      (field) => !inherited.has(field)
    )
    const kept = new KeptFields([...changedFromOutside(graph, copy), ownChanges])

    // In auto layout, where a copy is depends on the others, and is worked out after this.
    const isInFlow = parentCopy.layoutMode !== 'NONE' && layer.layoutPositioning !== 'ABSOLUTE'
    const placed = isInFlow
      ? source
      : placedByConstraints(source, parent, parentCopy, componentScale / layer.componentScale)
    const isSetElsewhere = (field: string) =>
      field in assigned || (isInFlow && (field === 'x' || field === 'y'))

    const updates = followedFields(copy, placed, INSTANCE_SYNC_FIELDS, kept, isSetElsewhere)
    followVectorGeometry(updates, copy, source)
    remeasureChangedText(updates, copy)
    Object.assign(updates, assignedProps(copy, assigned), {
      componentScale,
      componentPropertyReferences: structuredClone(layer.componentPropertyReferences)
    })
    if (hasSwitchedType(copy, layer)) updates.type = layer.type
    keepOwnContentSize(graph, updates, copy, source)
    updateChanged(graph, copy, updates)
  }

  /** Whether the layers in a copy follow the component too. */
  private goesInto(layer: SceneNode, copy: SceneNode): boolean {
    // Without layers in the component, those of the copy have to go. An instance may only have
    // none because its own component isn't loaded yet.
    const isEmptied =
      copy.childIds.length > 0 && (!isInstance(layer) || wasEmptied(this.graph, layer))
    if (layer.childIds.length === 0 && !isEmptied) return false
    const { id, instanceOverrides } = this.instance
    if (hasInstanceOverride(instanceOverrides, id, copy.id, 'componentId')) return false
    return !ownsSlotContent(this.graph, copy, slotPropertyId(layer))
  }

  /** Puts the copies in the order of the layers they copy, before the rest. */
  private sortCopies({ childIds }: SceneNode, parentCopy: SceneNode): void {
    const order = new Map(childIds.map((id, index) => [id, index]))
    const ranks = new Map<string, number>()
    for (const copy of this.graph.getChildren(parentCopy.id))
      ranks.set(copy.id, order.get(this.copiedId(copy) ?? '') ?? childIds.length)
    const rank = (id: string) => ranks.get(id) ?? childIds.length
    const sorted = parentCopy.childIds.toSorted((a, b) => rank(a) - rank(b))
    // Each move is one that others in the document hear of, so none is made for nothing.
    sorted.forEach((id, index) => {
      if (parentCopy.childIds[index] !== id) this.graph.insertChildAt(id, parentCopy.id, index)
    })
  }
}

/** Whether the component's layer went from a frame to a group, or back, since it was copied. */
function hasSwitchedType(copy: SceneNode, layer: SceneNode): boolean {
  const isPlain = ({ type }: SceneNode) => type === 'FRAME' || type === 'GROUP'
  return copy.type !== layer.type && isPlain(copy) && isPlain(layer)
}

/**
 * Pairs layers with copies that don't say what they copy, as in some files, by type and name. A
 * type is left alone when it has more copies than layers, as some must be of layers that went.
 */
function pairByName(
  layers: readonly SceneNode[],
  copies: readonly SceneNode[]
): Array<[layer: SceneNode, copy: SceneNode]> {
  const layersByType = groupBy(layers, ({ type }) => type)
  const copiesByType = groupBy(copies, ({ type }) => type)
  return Object.values(layersByType).flatMap((ofType) => {
    const candidates = copiesByType[ofType[0].type] ?? []
    if (candidates.length > ofType.length) return []
    const waiting = new Map<string, SceneNode[]>()
    for (const copy of candidates) {
      const sameName = waiting.get(copy.name)
      if (sameName) sameName.push(copy)
      else waiting.set(copy.name, [copy])
    }
    return ofType.flatMap((layer): Array<[SceneNode, SceneNode]> => {
      const copy = waiting.get(layer.name)?.shift()
      return copy ? [[layer, copy]] : []
    })
  })
}
