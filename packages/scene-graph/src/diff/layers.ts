import type { NodeType, SceneGraph, SceneNode } from '../'
import { differingKeys } from './compare'
import { layerFieldGroup, layerPropertyGroups, type LayerPropertyGroup } from './groups'
import { sharedPredecessors } from './order'

/**
 * What changed between two states of one document, layer by layer, as Figma's Compare changes
 * shows it: the layers added, removed, or changed, with the properties that differ. Layers match
 * by ID, which versions, branches and Git revisions of a file share. A layer added or removed
 * with its parent is counted in that parent's change instead of listed on its own.
 */

export type LayerChangeKind = 'added' | 'removed' | 'changed'

/**
 * What a layer is to a review, which lists components and styles apart from other layers, as
 * Figma's branch review does: a component or a component set, a style's definition, or a layer.
 */
export type LayerAsset = 'component' | 'style' | null

export interface LayerChange {
  id: string
  kind: LayerChangeKind
  name: string
  type: NodeType
  asset: LayerAsset
  /** The page it is on: in the later state, or in the earlier one for a removed layer. */
  pageId: string | null
  /** The fields that differ on a changed layer; empty for one added or removed. */
  fields: (keyof SceneNode)[]
  groups: LayerPropertyGroup[]
  /** Whether a changed layer moved to another parent or another place among its siblings. */
  moved: boolean
  /** Layers inside an added or removed one, added or removed with it. */
  descendants: number
}

/**
 * Fields not compared as properties: the tree placement, compared as a move, and the record of
 * which fields were edited, which follows the fields themselves.
 */
const PLACEMENT_AND_RECORD = new Set<string>(['id', 'parentId', 'childIds', 'source'])

/** The fields of a layer that differ between two states, tree placement aside. */
export function changedLayerFields(before: SceneNode, after: SceneNode): (keyof SceneNode)[] {
  return differingKeys(before, after, PLACEMENT_AND_RECORD)
}

/**
 * A changed layer's change kept to some of its families, as a review takes some properties of a
 * layer and leaves the others; null when none of its families is kept.
 */
export function narrowLayerChange(
  change: LayerChange,
  groups: ReadonlySet<LayerPropertyGroup>
): LayerChange | null {
  if (change.kind !== 'changed') return change
  const left = new Set(change.groups.filter((family) => !groups.has(family)))
  if (left.size === change.groups.length) return null
  // A field of a family the change does not list, as CSS beside named properties, goes with it.
  const fields = change.fields.filter((field) => !left.has(layerFieldGroup(field)))
  const moved = change.moved && groups.has('order')
  return { ...change, fields, moved, groups: layerPropertyGroups(fields, moved) }
}

/** What a layer is to a review: a component, a style's definition, or another layer. */
export function layerAsset({ type, sharedStyleType }: SceneNode): LayerAsset {
  if (sharedStyleType) return 'style'
  return type === 'COMPONENT' || type === 'COMPONENT_SET' ? 'component' : null
}

/** Whether a node is a page the document keeps for itself, such as the one holding styles. */
export function isInternalPage(graph: SceneGraph, node: SceneNode): boolean {
  return node.internalOnly && node.type === 'CANVAS' && node.parentId === graph.rootId
}

function layersInside(graph: SceneGraph, layer: SceneNode): number {
  return graph
    .getChildren(layer.id)
    .reduce((total, child) => total + 1 + layersInside(graph, child), 0)
}

function describe(graph: SceneGraph, layer: SceneNode, kind: LayerChangeKind): LayerChange {
  return {
    id: layer.id,
    kind,
    name: layer.name,
    type: layer.type,
    asset: layerAsset(layer),
    pageId: graph.closest(layer.id, (ancestor) => ancestor.type === 'CANVAS')?.id ?? null,
    fields: [],
    groups: [],
    moved: false,
    descendants: kind === 'changed' ? 0 : layersInside(graph, layer)
  }
}

/** One state's sibling orders, as the other state sees them: each parent's is read once. */
class SharedOrders {
  private readonly byParent = new Map<string, Map<string, string | null>>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly other: SceneGraph
  ) {}

  predecessor({ id, parentId }: SceneNode): string | null {
    const parent = parentId ? this.graph.getNode(parentId) : undefined
    if (!parent) return null
    let order = this.byParent.get(parent.id)
    if (!order) {
      order = sharedPredecessors(parent.childIds, (childId) => this.other.hasNode(childId))
      this.byParent.set(parent.id, order)
    }
    return order.get(id) ?? null
  }

  /** The layer's parent, or null under the root, whose ID differs between graphs. */
  parent({ parentId }: SceneNode): string | null {
    return parentId === this.graph.rootId ? null : parentId
  }
}

/** Visits layers from the pages down, going inside one only when `enter` says so. */
function visitLayers(graph: SceneGraph, enter: (layer: SceneNode) => boolean): void {
  const visitInside = (parentId: string) => {
    for (const layer of graph.getChildren(parentId)) if (enter(layer)) visitInside(layer.id)
  }
  visitInside(graph.rootId)
}

/**
 * The layers that differ between `before` and `after`, in the later state's tree order, then
 * the removed ones in the earlier state's.
 */
export function diffLayers(before: SceneGraph, after: SceneGraph): LayerChange[] {
  const changes: LayerChange[] = []
  const orders = { before: new SharedOrders(before, after), after: new SharedOrders(after, before) }

  visitLayers(after, (layer) => {
    const earlier = layer.id === before.rootId ? undefined : before.getNode(layer.id)
    if (!earlier) {
      // The page that holds style definitions is no page to a review: its styles are listed.
      if (!before.hasNode(layer.id) && isInternalPage(after, layer)) return true
      changes.push(describe(after, layer, 'added'))
      return false
    }
    const fields = changedLayerFields(earlier, layer)
    const moved =
      orders.before.parent(earlier) !== orders.after.parent(layer) ||
      orders.before.predecessor(earlier) !== orders.after.predecessor(layer)
    if (moved || fields.length > 0) {
      const groups = layerPropertyGroups(fields, moved)
      changes.push({ ...describe(after, layer, 'changed'), fields, groups, moved })
    }
    return true
  })

  visitLayers(before, (layer) => {
    if (after.hasNode(layer.id) || isInternalPage(before, layer)) return true
    changes.push(describe(before, layer, 'removed'))
    return false
  })
  return changes
}
