import { closedBoxes, type SceneGraph } from '@kalka/scene-graph'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'
import { hasPendingReaderPages } from '#core/kiwi/fig/session/document-state'
import { applyMeasuredLayout } from '#core/layout/engine'

/**
 * The document with its pages as they start. While someone works in a closed answer the canvas
 * shows it open, which moves what is under it: a file must not keep that. The document itself
 * when nothing is shown open, else a copy. `shown` is the document on the canvas, when `graph` is
 * already a copy of it.
 */
export function withPagesClosed(graph: SceneGraph, shown = graph): SceneGraph {
  const boxes = closedBoxes(shown)
  // A copy has no way to the pages still in the file they come from.
  if (boxes.size === 0 || hasPendingReaderPages(graph)) return graph
  const copy = cloneSceneGraphForFigExport(graph)
  applyMeasuredLayout(copy, boxes)
  return copy
}
