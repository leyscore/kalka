import type { Canvas } from 'canvaskit-wasm'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from './renderer'

/** Neighbouring masks and the layers above them, up to the next mask, which they show parts of. */
interface MaskedRun {
  masks: SceneNode[]
  layers: SceneNode[]
}

/** Splits siblings, bottom first, wherever masks begin; the first run may have none. */
function maskedRuns(graph: SceneGraph, ids: readonly string[]): MaskedRun[] {
  const runs: MaskedRun[] = [{ masks: [], layers: [] }]
  for (const id of ids) {
    const node = graph.getNode(id)
    if (!node) continue
    const isMask = node.visible && node.isMask
    let run = runs[runs.length - 1]
    if (isMask && run.layers.length > 0) runs.push((run = { masks: [], layers: [] }))
    ;(isMask ? run.masks : run.layers).push(node)
  }
  return runs
}

/** The box around every layer of a run, in their parent's coordinates. */
function runBounds(r: SkiaRenderer, { masks, layers }: MaskedRun): Float32Array {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y, width, height } of [...masks, ...layers]) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + width)
    bottom = Math.max(bottom, y + height)
  }
  return r.ck.LTRBRect(left, top, right, bottom)
}

/**
 * Draws siblings with their masks: the layers over a mask go on a canvas layer that is then cut
 * to what the masks under them cover, or to how bright a luminance mask is.
 */
export function drawMasked(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  ids: readonly string[],
  drawLayer: (node: SceneNode) => void,
  drawMask: (node: SceneNode) => void
): void {
  const { ck, brushes } = r
  for (const run of maskedRuns(graph, ids)) {
    if (run.masks.length === 0) {
      run.layers.forEach(drawLayer)
      continue
    }
    if (run.layers.length === 0) continue
    const bounds = runBounds(r, run)
    canvas.saveLayer(brushes.layerWith(), bounds)
    run.layers.forEach(drawLayer)
    canvas.saveLayer(brushes.layerWith({ blend: ck.BlendMode.DstIn }), bounds)
    for (const mask of run.masks) {
      if (mask.maskType !== 'LUMINANCE') {
        drawMask(mask)
        continue
      }
      const brightness = ck.ColorFilter.MakeLuma()
      canvas.saveLayer(brushes.layerWith({ tint: brightness }), bounds)
      drawMask(mask)
      canvas.restore()
      brightness.delete()
    }
    canvas.restore()
    canvas.restore()
  }
}
