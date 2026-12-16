import { readIcon, slotPropertyId } from '@kalka/scene-graph'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { LayerNode, LayerRow, LayerSelectionMode } from '#vue/primitives/LayerTree/context'

function nodeToLayerNode(node: SceneNode): LayerNode {
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    layoutMode: node.layoutMode,
    slot: !!slotPropertyId(node),
    icon: !!readIcon(node),
    mask: node.isMask,
    visible: node.visible,
    locked: node.locked
  }
}

export interface LayerTreeModel {
  items: LayerNode[]
  byId: Map<string, LayerNode>
}

/**
 * The layers of a page as the panel lists them, as Figma does: front to back, so the layer drawn
 * over the others is at the top. A parent's children are kept back to front, in paint and HTML
 * order, so the list reads them in reverse.
 *
 * The list is kept per top-level layer, an artboard as a rule, and only the ones an edit touched
 * are listed again: adding one screen to a page of a hundred thousand layers lists that screen.
 */
export interface LayerTreeIndex {
  readonly byId: Map<string, LayerNode>
  /** Marks the top-level layer that holds `id`, or is it, as changed. */
  touch(id: string | null | undefined): void
  /** The page's layers, listing again what was touched, added or removed since the last call. */
  items(): LayerNode[]
}

interface ListedRoot {
  node: LayerNode
  /** The root and every layer under it, as `byId` holds them. */
  ids: string[]
}

export function createLayerTreeIndex(graph: SceneGraph, pageId: string): LayerTreeIndex {
  const byId = new Map<string, LayerNode>()
  const roots = new Map<string, ListedRoot>()
  const stale = new Set<string>()

  const list = (sceneNode: SceneNode, ids: string[]): LayerNode => {
    const node = nodeToLayerNode(sceneNode)
    byId.set(node.id, node)
    ids.push(node.id)
    if (sceneNode.childIds.length > 0) {
      const children: LayerNode[] = []
      for (const childId of sceneNode.childIds.toReversed()) {
        const child = graph.getNode(childId)
        if (child && !child.internalOnly) children.push(list(child, ids))
      }
      node.children = children
    }
    return node
  }

  const forget = (id: string) => {
    for (const listed of roots.get(id)?.ids ?? []) byId.delete(listed)
    roots.delete(id)
  }

  return {
    byId,
    touch(id) {
      let node = id ? graph.getNode(id) : undefined
      // At most as many steps as there are layers, so a parent cycle in bad data cannot hang it.
      for (let steps = 0; node && steps < graph.nodes.size; steps++) {
        if (node.parentId === pageId) {
          stale.add(node.id)
          return
        }
        node = node.parentId ? graph.getNode(node.parentId) : undefined
      }
    },
    items() {
      const top = (graph.getNode(pageId)?.childIds ?? [])
        .toReversed()
        .flatMap((id) => graph.getNode(id) ?? [])
        .filter((node) => !node.internalOnly)
      const kept = new Set(top.map((node) => node.id))
      // Everything stale goes before anything is listed again: a layer moved between two
      // artboards is in the old list of one and the new list of the other.
      for (const id of roots.keys()) if (stale.has(id) || !kept.has(id)) forget(id)
      stale.clear()
      return top.map((sceneNode) => {
        let root = roots.get(sceneNode.id)
        if (!root) {
          const ids: string[] = []
          root = { node: list(sceneNode, ids), ids }
          roots.set(sceneNode.id, root)
        }
        return root.node
      })
    }
  }
}

export function buildLayerTreeModel(graph: SceneGraph, parentId: string): LayerTreeModel {
  const index = createLayerTreeIndex(graph, parentId)
  return { items: index.items(), byId: index.byId }
}

export function indexLayerNodes(items: readonly LayerNode[]): Map<string, LayerNode> {
  const byId = new Map<string, LayerNode>()
  const visit = (nodes: readonly LayerNode[]) => {
    for (const node of nodes) {
      byId.set(node.id, node)
      if (node.children) visit(node.children)
    }
  }
  visit(items)
  return byId
}

export function patchLayerNode(target: LayerNode, source: SceneNode): boolean {
  const changed =
    target.name !== source.name ||
    target.type !== source.type ||
    target.layoutMode !== source.layoutMode ||
    target.slot !== !!slotPropertyId(source) ||
    target.icon !== !!readIcon(source) ||
    target.visible !== source.visible ||
    target.locked !== source.locked
  if (!changed) return false
  target.name = source.name
  target.type = source.type
  target.layoutMode = source.layoutMode
  target.slot = !!slotPropertyId(source)
  target.icon = !!readIcon(source)
  target.visible = source.visible
  target.locked = source.locked
  return true
}

export function visibleLayerRows(
  items: readonly LayerNode[],
  expandedIds: ReadonlySet<string>
): LayerRow[] {
  const rows: LayerRow[] = []
  const append = (nodes: readonly LayerNode[], level: number) => {
    for (const node of nodes) {
      const hasChildren = (node.children?.length ?? 0) > 0
      rows.push({ node, level, hasChildren })
      if (hasChildren && expandedIds.has(node.id)) append(node.children ?? [], level + 1)
    }
  }
  append(items, 1)
  return rows
}

export function layerSelectionForTarget(
  visibleIds: readonly string[],
  currentIds: ReadonlySet<string>,
  anchorId: string | null,
  targetId: string,
  mode: LayerSelectionMode
): Set<string> {
  if (!mode.range || !anchorId) {
    if (!mode.additive) return new Set([targetId])
    const next = new Set(currentIds)
    if (next.has(targetId)) next.delete(targetId)
    else next.add(targetId)
    return next
  }

  const anchorIndex = visibleIds.indexOf(anchorId)
  const targetIndex = visibleIds.indexOf(targetId)
  if (anchorIndex === -1 || targetIndex === -1) return new Set([targetId])
  const start = Math.min(anchorIndex, targetIndex)
  const end = Math.max(anchorIndex, targetIndex)
  const next = mode.additive ? new Set(currentIds) : new Set<string>()
  for (let index = start; index <= end; index++) {
    const id = visibleIds[index]
    if (id) next.add(id)
  }
  return next
}
