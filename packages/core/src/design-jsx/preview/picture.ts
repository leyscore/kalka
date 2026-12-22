import type { CanvasKit, SkPicture } from 'canvaskit-wasm'

import { computeDescendantVisualBounds, type VisualBounds } from '@kalka/scene-graph/geometry'

import { SkiaRenderer } from '#core/canvas/renderer'
import { recordWorldPicture } from '#core/canvas/renderer/picture'

import type { StagedJSXPreview } from './stage'

/** The longest side a preview is drawn at. */
const MAX_SIDE = 8192

const isDrawable = (length: number): boolean => length > 0 && length <= MAX_SIDE

function isDrawableArea({ minX, minY, maxX, maxY }: VisualBounds): boolean {
  return isDrawable(maxX - minX) && isDrawable(maxY - minY)
}

/** Draws the staged layers and what they need to be drawn, unless the request is aborted. */
async function drawStaged(
  renderer: SkiaRenderer,
  { graph, nodeIds, pageId }: StagedJSXPreview,
  signal: AbortSignal
): Promise<SkPicture | null> {
  renderer.pageId = pageId
  const needs = [
    () => renderer.loadFonts(),
    () => renderer.prepareForExport(graph, pageId, nodeIds)
  ]
  for (const load of needs) {
    await load()
    signal.throwIfAborted()
  }
  const area = computeDescendantVisualBounds(
    nodeIds,
    (id) => graph.getNode(id),
    (id) => graph.getAbsolutePosition(id)
  )
  if (!area || !isDrawableArea(area)) return null
  return recordWorldPicture(renderer, area, (canvas) => {
    nodeIds.forEach((id) => renderer.renderNode(canvas, graph, id, {}))
  })
}

/**
 * Records a staged preview as a picture. It is drawn by a renderer of its own, so nothing of it
 * ends up in the caches of the canvas. The picture is the caller's to delete, also when it comes
 * too late to be shown. Null when there is nothing to see, or too much.
 */
export async function recordJSXPreview(
  ck: CanvasKit,
  staged: StagedJSXPreview,
  signal: AbortSignal
): Promise<SkPicture | null> {
  signal.throwIfAborted()
  // A picture needs no pixels, but a renderer needs a surface.
  const surface = ck.MakeSurface(1, 1)
  if (!surface) return null
  const renderer = new SkiaRenderer(ck, surface)
  try {
    return await drawStaged(renderer, staged, signal)
  } finally {
    renderer.destroy()
  }
}
