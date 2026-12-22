import { HTMLSource } from '@kalka/engine'
import {
  WRITTEN_ELEMENT_ATTR,
  writtenArtboard,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { drawingBefore, writeDrawing } from './index'

/**
 * The code an SVG of a page will have once a gesture on its layers ends, each element with its
 * number in the attribute `WRITTEN_ELEMENT_ATTR`; null when it cannot be read. `coded` gives a
 * layer as the code still has it, and `patched` runs a read with what the gesture does in place.
 */
export function previewDrawing(
  graph: SceneGraph,
  root: SceneNode,
  coded: (node: SceneNode) => SceneNode,
  patched: (write: () => void) => void
): string | null {
  const { written } = writtenArtboard(graph, root) ?? {}
  const svg = root.writtenElement
  const source = written && svg !== null && HTMLSource.create(written.html, written.ids)
  if (!source) return null
  try {
    const before = drawingBefore(graph, root, written, coded)
    patched(() => writeDrawing(graph, root, before, new Map(), { source, svg }))
    return source.marked(svg, WRITTEN_ELEMENT_ATTR) ?? null
  } finally {
    source.dispose()
  }
}
