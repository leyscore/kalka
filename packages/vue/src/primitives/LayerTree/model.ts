import { pick } from 'es-toolkit/object'

import { readIcon, slotPropertyId } from '@kalka/scene-graph'
import type { NodeFields, SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { LayerNode, LayerRow, LayerSelectionMode } from '#vue/primitives/LayerTree/types'

/** What a row shows of its layer and where it sits, read without the layer's other fields. */
const ROW_FIELDS = [
  'name',
  'type',
  'layoutMode',
  'visible',
  'locked',
  'isMask',
  'internalOnly',
  'componentPropertyReferences',
  'pluginData',
  'childIds'
] as const

type RowLayer = NodeFields<(typeof ROW_FIELDS)[number]>

function layerLook(layer: RowLayer): Required<Omit<LayerNode, 'children'>> {
  return {
    id: layer.id,
    name: layer.name,
    type: layer.type,
    layoutMode: layer.layoutMode,
    visible: layer.visible,
    locked: layer.locked,
    slot: Boolean(slotPropertyId(layer)),
    icon: Boolean(readIcon(layer)),
    mask: layer.isMask
  }
}

/** What an edit of a layer brings up to date in its row; a mask waits for the next listing. */
const PATCHED = ['name', 'type', 'layoutMode', 'visible', 'locked', 'slot', 'icon'] as const

/** Brings a row up to date with its layer, and tells whether it showed anything else before. */
export function patchLayerNode(target: LayerNode, source: SceneNode): boolean {
  const look = layerLook(source)
  const changed = PATCHED.filter((name) => target[name] !== look[name])
  Object.assign(target, pick(look, changed))
  return changed.length > 0
}

/**
 * A page's layers as the panel lists them, as Figma does: front to back, the layer drawn over
 * the others first. A parent keeps its children the other way round, in paint and HTML order.
 *
 * A layer's children are listed when they are first read, so a page of a hundred thousand layers
 * costs the rows that show. Rows are kept by top-level layer, an artboard as a rule, and only
 * those an edit touched are listed again.
 */
export interface LayerTreeIndex {
  /** The rows listed so far, at any depth. */
  readonly byId: ReadonlyMap<string, LayerNode>
  /** The page's own layers, once what was touched, added or removed is listed again. */
  items(): LayerNode[]
  /** Whether a layer is in the page's tree, listed yet or not. */
  holds(id: string): boolean
  /** Marks the top-level layer that holds `id`, or is it, as changed. */
  touch(id: string | null | undefined): void
}

export function createLayerTreeIndex(graph: SceneGraph, pageId: string): LayerTreeIndex {
  const byId = new Map<string, LayerNode>()
  /** The rows listed under each top-level layer, itself first. */
  const branches = new Map<string, LayerNode[]>()
  const touched = new Set<string>()

  function childIdsOf(id: string): readonly string[] {
    return graph.readNodeFields([id], ['childIds']).at(0)?.childIds ?? []
  }

  /** The layers of a list of children that show, front to back. */
  function shownChildren(childIds: readonly string[]): RowLayer[] {
    return graph
      .readNodeFields(childIds.toReversed(), ROW_FIELDS)
      .filter(({ internalOnly }) => !internalOnly)
  }

  function listInto(branch: LayerNode[], topId: string, layer: RowLayer): LayerNode {
    const row: LayerNode = layerLook(layer)
    // A row still held after its branch was listed again must not come back into the index.
    if (branches.get(topId) === branch) {
      byId.set(row.id, row)
      branch.push(row)
    }
    if (layer.childIds.length > 0) {
      let children: LayerNode[] | undefined
      Object.defineProperty(row, 'children', {
        enumerable: true,
        get: () =>
          (children ??= shownChildren(childIdsOf(row.id)).map((child) =>
            listInto(branch, topId, child)
          ))
      })
    }
    return row
  }

  function rowOf(top: RowLayer): LayerNode {
    const listed = branches.get(top.id)?.at(0)
    if (listed) return listed
    const branch: LayerNode[] = []
    branches.set(top.id, branch)
    return listInto(branch, top.id, top)
  }

  /** The layers from `id` up to the page's own, that one last; none when it is not in the page. */
  function pathTo(id: string | null | undefined): SceneNode[] {
    const path: SceneNode[] = []
    let layer = id ? graph.getNode(id) : undefined
    // No longer a climb than there are layers, so parents in a loop in bad data cannot hang it.
    while (layer && path.length < graph.nodeCount) {
      path.push(layer)
      if (layer.parentId === pageId) return path
      layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
    }
    return []
  }

  return {
    byId,
    items() {
      const tops = shownChildren(childIdsOf(pageId))
      const present = new Set(tops.map((top) => top.id))
      // All that is out of date goes before anything is listed again: a layer moved between two
      // artboards is in the old rows of one and the new rows of the other.
      for (const [topId, branch] of branches) {
        if (present.has(topId) && !touched.has(topId)) continue
        for (const row of branch) byId.delete(row.id)
        branches.delete(topId)
      }
      touched.clear()
      return tops.map(rowOf)
    },
    holds(id) {
      const path = pathTo(id)
      return path.length > 0 && !path.some((layer) => layer.internalOnly)
    },
    touch(id) {
      const top = pathTo(id).at(-1)
      if (top) touched.add(top.id)
    }
  }
}

export interface LayerTreeModel {
  items: LayerNode[]
  byId: Map<string, LayerNode>
}

/** The rows under a page or a layer, for a tree that is listed once. */
export function buildLayerTreeModel(graph: SceneGraph, parentId: string): LayerTreeModel {
  const index = createLayerTreeIndex(graph, parentId)
  const items = index.items()
  return { items, byId: indexLayerNodes(items) }
}

export function indexLayerNodes(items: readonly LayerNode[]): Map<string, LayerNode> {
  const byId = new Map<string, LayerNode>()
  const add = (rows: readonly LayerNode[]) => {
    for (const row of rows) {
      byId.set(row.id, row)
      add(row.children ?? [])
    }
  }
  add(items)
  return byId
}

/** The rows in the open part of the tree, top to bottom. */
export function visibleLayerRows(
  items: readonly LayerNode[],
  expandedIds: ReadonlySet<string>
): LayerRow[] {
  const rows: LayerRow[] = []
  const show = (nodes: readonly LayerNode[], level: number) => {
    for (const node of nodes) {
      const children = node.children ?? []
      const hasChildren = children.length > 0
      rows.push({ node, level, hasChildren })
      if (hasChildren && expandedIds.has(node.id)) show(children, level + 1)
    }
  }
  show(items, 1)
  return rows
}

/** What is selected after a click on `targetId`, `anchorId` being the row a range starts from. */
export function layerSelectionForTarget(
  visibleIds: readonly string[],
  currentIds: ReadonlySet<string>,
  anchorId: string | null,
  targetId: string,
  { additive, range }: LayerSelectionMode
): Set<string> {
  if (range && anchorId) {
    const [from, to] = [visibleIds.indexOf(anchorId), visibleIds.indexOf(targetId)].sort(
      (a, b) => a - b
    )
    // -1: one of the two is folded away or gone.
    if (from < 0) return new Set([targetId])
    return new Set([...(additive ? currentIds : []), ...visibleIds.slice(from, to + 1)])
  }
  if (!additive) return new Set([targetId])
  const toggled = new Set(currentIds)
  if (!toggled.delete(targetId)) toggled.add(targetId)
  return toggled
}
