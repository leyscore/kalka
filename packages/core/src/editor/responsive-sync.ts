import {
  copiesIn,
  followsComponent,
  leaveBreakpoint,
  propagateInstanceOverrides,
  propagateResponsiveChange,
  propagateSlotClaims,
  placeLayer,
  readyToRestructure,
  reconcileBreakpoints,
  responsiveArtboards,
  responsivePrimaryOf,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

type ComputeLayouts = (graph: SceneGraph, scopeId?: string) => void

interface ResponsiveSyncOptions {
  getGraph: () => SceneGraph
  requestRender: () => void
  computeLayouts?: ComputeLayouts
}

/**
 * Whether a layer is being deleted: it, or a parent above it, has already left its own parent.
 * `deleteNode` takes a layer out of its parent before deleting its children.
 */
function isDetached(graph: SceneGraph, nodeId: string): boolean {
  let node = graph.getNode(nodeId)
  const seen = new Set<string>()
  while (node?.parentId && !seen.has(node.id)) {
    seen.add(node.id)
    const parent = graph.getNode(node.parentId)
    if (!parent?.childIds.includes(node.id)) return true
    node = parent
  }
  return node === undefined
}

/**
 * Keeps breakpoint artboards in step with their primary. A field change passes at once to the
 * copy one breakpoint narrower that still followed it, so it lands in the same undo step. A
 * structural edit in a breakpoint is made in the primary instead, and after any structural
 * change the group's structure is brought back in line, once, after the current task.
 */
export function createResponsiveSync(options: ResponsiveSyncOptions) {
  const computeLayouts = options.computeLayouts ?? computeAllLayouts
  let reconciling = false
  let pending: Set<string> | null = null
  /** The layers made since the last time the groups were brought in line. */
  const made = new Set<string>()
  /** The primary layers taken out of auto layout, which get the position of the copy moved. */
  const unplaced = new Map<string, string>()
  /** Which primary layer each breakpoint copy mirrors, to read after a copy is deleted. */
  const sourceOf = new Map<string, string>()

  const graph = () => options.getGraph()
  const quiet = () => {
    const current = graph()
    return reconciling || current.isApplyingLayout || current.isApplyingImportedState
  }

  function indexGroup(primary: SceneNode): void {
    const current = graph()
    for (const artboard of responsiveArtboards(current, primary.id).slice(1))
      for (const [source, copy] of copiesIn(current, artboard)) sourceOf.set(copy.id, source)
  }

  /** A layer that redo makes again may name a source that undo deleted: it is new once more. */
  function unlinkStrays(current: SceneGraph): void {
    for (const id of made) {
      const source = current.getNode(id)?.responsiveSource
      if (source && !current.getNode(source)) current.updateNode(id, { responsiveSource: null })
    }
    made.clear()
  }

  function flush(): void {
    const ids = pending
    pending = null
    if (!ids) return
    const current = graph()
    reconciling = true
    const pages = new Set<string>()
    try {
      unlinkStrays(current)
      for (const [id, copyId] of unplaced) {
        const copy = current.getNode(copyId)
        if (copy) current.updateNode(id, { x: copy.x, y: copy.y })
      }
      unplaced.clear()
      for (const id of ids) {
        const primary = current.getNode(id)
        if (!primary || responsiveArtboards(current, id).length < 2) continue
        reconcileBreakpoints(current, id)
        indexGroup(primary)
        if (primary.parentId) pages.add(primary.parentId)
      }
    } finally {
      reconciling = false
    }
    for (const page of pages) computeLayouts(current, page)
    if (pages.size > 0) options.requestRender()
  }

  function schedule(node: SceneNode | undefined): void {
    const primary = node && responsivePrimaryOf(graph(), node)
    if (!primary || responsiveArtboards(graph(), primary.id).length < 2) return
    if (!pending) {
      pending = new Set()
      queueMicrotask(flush)
    }
    pending.add(primary.id)
  }

  function onUpdated(id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>) {
    if (quiet()) return
    const current = graph()
    propagateResponsiveChange(current, id, changes, previous)
    const node = current.getNode(id)
    if (node && 'instanceOverrides' in changes) propagateInstanceOverrides(current, node)
    if (node && 'componentPropertyAssignments' in changes) propagateSlotClaims(current, node)
    // A new or removed link reshapes a group.
    if ('responsiveSource' in changes) schedule(node)
  }

  function onCreated(node: SceneNode) {
    if (quiet()) return
    schedule(node)
    if (node.responsiveSource && pending) made.add(node.id)
  }

  /**
   * Deleting a copy deletes the layer everywhere: the structure is shared. Deleting a breakpoint
   * artboard removes that breakpoint alone; the primary and the other breakpoints stay.
   */
  function onDeleted(id: string, parentId: string | null) {
    if (quiet()) return
    const current = graph()
    const source = sourceOf.get(id)
    sourceOf.delete(id)
    const breakpoint = parentId !== null && current.getNode(parentId)?.type === 'CANVAS'
    // A layer deleted with its parent goes with that parent's deletion, which accounts for it:
    // the children of a deleted breakpoint artboard leave the primary alone.
    const withParent = parentId !== null && isDetached(current, parentId)
    const original = source ? current.getNode(source) : undefined
    // One the component no longer has goes from every instance of it on its own.
    const byComponent = parentId !== null && followsComponent(current, parentId)
    const isShared = !breakpoint && !withParent && !byComponent
    if (isShared && original?.parentId && readyToRestructure(current, [original.parentId]))
      current.deleteNode(original.id)
    schedule(parentId ? current.getNode(parentId) : undefined)
  }

  /** Moving a copy moves its primary layer to the matching place. */
  function onMoved(nodeId: string, from: string | null, parentId: string, index: number | null) {
    if (quiet()) return
    const current = graph()
    const node = current.getNode(nodeId)
    const parent = current.getNode(parentId)
    // Layers put in order after the component are put so in every instance of it.
    const byComponent = followsComponent(current, parentId)
    if (node?.responsiveSource && parent && !byComponent) {
      const sourceParentId = parent.responsiveSource
      const source = current.getNode(node.responsiveSource)
      reconciling = true
      try {
        const hasLeft = leaveBreakpoint(current, node, from)
        // Its other copies are gone from around it, so it is put back at the place asked for.
        if (hasLeft && index !== null) current.insertChildAt(nodeId, parentId, index)
        if (!hasLeft && source && sourceParentId && current.getNode(sourceParentId)) {
          const place = index ?? parent.childIds.indexOf(nodeId)
          if (placeLayer(current, source, sourceParentId, place)) unplaced.set(source.id, nodeId)
        }
      } finally {
        reconciling = false
      }
    }
    schedule(node)
    // The group it was in may have other copies of it.
    if (from && from !== parentId) schedule(current.getNode(from))
  }

  /** Indexes the groups of a newly opened document, so deletions find their sources. */
  function indexDocument(): void {
    sourceOf.clear()
    const current = graph()
    for (const page of current.getPages(true))
      for (const artboard of current.getChildren(page.id))
        if (!artboard.responsiveSource && responsiveArtboards(current, artboard.id).length > 1)
          indexGroup(artboard)
  }

  return {
    onUpdated,
    onCreated,
    onDeleted,
    onReparented: (nodeId: string, from: string | null, parentId: string) =>
      onMoved(nodeId, from, parentId, null),
    onReordered: (nodeId: string, parentId: string, index: number, from: string | null) =>
      onMoved(nodeId, from, parentId, index),
    indexDocument,
    flush
  }
}

export type ResponsiveSync = ReturnType<typeof createResponsiveSync>
