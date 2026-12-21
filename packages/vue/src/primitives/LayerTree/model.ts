import { pick } from 'es-toolkit/object'

import { readIcon, slotPropertyId } from '@kalka/scene-graph'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { LayerNode, LayerRow, LayerSelectionMode } from '#vue/primitives/LayerTree/types'

function layerLook(layer: SceneNode): Required<Omit<LayerNode, 'children'>> {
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
 * They are kept by top-level layer, an artboard as a rule, and only those an edit touched are
 * listed again: adding one screen to a page of a hundred thousand layers lists that screen.
 */
export interface LayerTreeIndex {
  /** Every layer listed, at any depth. */
  readonly byId: Map<string, LayerNode>
  /** The page's own layers, once what was touched, added or removed is listed again. */
  items(): LayerNode[]
  /** Marks the top-level layer that holds `id`, or is it, as changed. */
  touch(id: string | null | undefined): void
}

export function createLayerTreeIndex(graph: SceneGraph, pageId: string): LayerTreeIndex {
  const byId = new Map<string, LayerNode>()
  /** The layers listed under each top-level layer, itself first. */
  const branches = new Map<string, LayerNode[]>()
  const touched = new Set<string>()

  /** The children shown of a layer, front to back. */
  function shownChildren(layer: SceneNode): SceneNode[] {
    const shown: SceneNode[] = []
    for (let at = layer.childIds.length - 1; at >= 0; at--) {
      const child = graph.getNode(layer.childIds[at])
      if (child && !child.internalOnly) shown.push(child)
    }
    return shown
  }

  function listInto(branch: LayerNode[], layer: SceneNode): LayerNode {
    const row: LayerNode = layerLook(layer)
    byId.set(row.id, row)
    branch.push(row)
    if (layer.childIds.length > 0) {
      row.children = shownChildren(layer).map((child) => listInto(branch, child))
    }
    return row
  }

  function rowOf(top: SceneNode): LayerNode {
    const listed = branches.get(top.id)?.at(0)
    if (listed) return listed
    const branch: LayerNode[] = []
    branches.set(top.id, branch)
    return listInto(branch, top)
  }

  return {
    byId,
    items() {
      const page = graph.getNode(pageId)
      const tops = page ? shownChildren(page) : []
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
    touch(id) {
      let layer = id ? graph.getNode(id) : undefined
      // No longer a walk than there are layers, so parents in a loop in bad data cannot hang it.
      let stepsLeft = graph.nodeCount
      while (layer?.parentId && layer.parentId !== pageId && stepsLeft-- > 0) {
        layer = graph.getNode(layer.parentId)
      }
      if (layer?.parentId === pageId) touched.add(layer.id)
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
  return { items: index.items(), byId: index.byId }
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
