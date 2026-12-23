import type { Editor } from '@kalka/core/editor'
import { drawnLayers, isShownOnCanvas } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { Rect } from '@kalka/scene-graph/primitives'

import { startsDrag } from '#vue/shared/input/press'
import type { DragMarquee } from '#vue/shared/input/types'

function overlaps(a: Rect, b: Rect): boolean {
  const apart =
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
  return !apart
}

function encloses(outer: Rect, inner: Rect): boolean {
  if (inner.x < outer.x || inner.y < outer.y) return false
  return (
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

/**
 * The layers a marquee takes, by their boxes on the canvas, so rotated layers match what is drawn.
 * As in Figma, on the page a frame or section that holds layers has to be enclosed whole.
 */
function layersIn(marquee: Rect, scopeId: string | null | undefined, editor: Editor): string[] {
  const { graph, state } = editor
  const drawn = drawnLayers(graph)
  const taken: string[] = []
  for (const node of graph.getChildren(scopeId ?? state.currentPageId)) {
    if (!isShownOnCanvas(graph, node) || node.locked) continue
    const takes = !scopeId && graph.isOpenContainer(node.id) ? encloses : overlaps
    if (takes(marquee, getAxisAlignedWorldBounds(node, drawn))) taken.push(node.id)
  }
  return taken
}

export function handleMarqueeMove(editor: Editor, d: DragMarquee, cx: number, cy: number) {
  const marquee = {
    x: Math.min(d.start.x, cx),
    y: Math.min(d.start.y, cy),
    width: Math.abs(cx - d.start.x),
    height: Math.abs(cy - d.start.y)
  }
  const taken = layersIn(marquee, d.containerId ?? editor.state.enteredContainerId, editor)
  // Selecting the same layers again would update every panel that shows the selection.
  const { selectedIds } = editor.state
  if (taken.length !== selectedIds.size || taken.some((id) => !selectedIds.has(id)))
    editor.select(taken)
  editor.setMarquee(marquee)
}

/** Ends a marquee; a click on a section's empty area, without a drag, selects it, as in Figma. */
export function finishMarquee(editor: Editor, d: DragMarquee) {
  const { marquee, zoom } = editor.state
  editor.setMarquee(null)
  if (marquee && startsDrag(marquee.width * zoom, marquee.height * zoom)) return
  const container = editor.graph.getNode(d.containerId ?? '')
  const clicked = d.selectOnClick ?? (container?.type === 'SECTION' ? container.id : null)
  if (clicked) editor.select([clicked])
}
