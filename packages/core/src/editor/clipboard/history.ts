import type { SceneGraph } from '@kalka/scene-graph'

import { restoreSubtree, snapshotSubtree, type LayerCopies } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'

/** How undo takes away what a paste made, and redo makes it again. */
export interface CreatedLayers {
  /** Reads what was made, once it is in its place. */
  capture: () => void
  undo: () => void
  redo: () => void
}

/** Layers made one by one, which redo makes again with the ids they had. */
export function createdLayers({ graph, state }: EditorContext, ids: readonly string[]) {
  const pageId = state.currentPageId
  let copies: LayerCopies = new Map()
  return {
    capture: () => {
      copies = snapshotSubtree(graph, ...ids)
    },
    undo: () => {
      for (const id of ids.toReversed()) graph.deleteNode(id)
    },
    redo: () => {
      for (const id of ids) restoreSubtree(graph, copies, id, copies.get(id)?.parentId ?? pageId)
    }
  } satisfies CreatedLayers
}

/** A layer a command takes away, with all it needs to come back. */
export interface RemovedLayer {
  id: string
  parentId: string
  index: number
  copies: LayerCopies
}

/** Takes layers out of the document; `bringBack` undoes it. */
export function removeLayers(graph: SceneGraph, layers: readonly Pick<RemovedLayer, 'id'>[]) {
  for (const { id } of layers) graph.deleteNode(id)
}

/** Puts removed layers back, lowest first, so each finds the ones that were below it. */
export function bringBack(graph: SceneGraph, removed: readonly RemovedLayer[]) {
  for (const { id, parentId, index, copies } of removed.toSorted((a, b) => a.index - b.index)) {
    restoreSubtree(graph, copies, id, parentId)
    graph.reorderChild(id, parentId, index)
  }
}

interface PasteRecord {
  label: string
  created: readonly string[]
  selectedBefore: ReadonlySet<string>
  /** By default the layers are made one by one. */
  layers?: CreatedLayers
  /** Takes the layers this paste replaces away again, and brings them back. */
  replaced?: { remove: () => void; restore: () => void }
}

/** Records layers that have been put in the document, and are selected, as one undo step. */
export function recordPaste(ctx: EditorContext, record: PasteRecord) {
  const { label, created, selectedBefore, replaced } = record
  const pageId = ctx.state.currentPageId
  const layers = record.layers ?? createdLayers(ctx, created)
  const settle = (selected: Iterable<string>) => {
    computeAllLayouts(ctx.graph, pageId)
    ctx.setSelectedIds(new Set(selected))
  }
  layers.capture()
  ctx.undo.push({
    label,
    forward: () => {
      if (!replaced) layers.redo()
      else
        ctx.graph.withBufferedEvents(() => {
          // First: when the new layers cannot be made, those they replace must still be there.
          layers.redo()
          replaced.remove()
        })
      settle(created)
    },
    inverse: () => {
      layers.undo()
      replaced?.restore()
      settle(selectedBefore)
    }
  })
}
