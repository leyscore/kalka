import type { CanvasKit, Path } from 'canvaskit-wasm'

import { drawSmoothBox, type CornerRadii } from '@kalka/scene-graph/geometry'

/** The outline of a box whose corners are smoothed, its radii already grown with the box. */
export function smoothBoxPath(
  ck: CanvasKit,
  box: readonly number[],
  radii: CornerRadii,
  smoothing: number
): Path {
  const [left, top, right, bottom] = box
  const path = new ck.PathBuilder()
  if (right <= left || bottom <= top || radii.every((radius) => radius === 0)) {
    path.addRect(ck.LTRBRect(left, top, Math.max(left, right), Math.max(top, bottom)))
    return path.detachAndDelete()
  }
  const pen = {
    moveTo: (x: number, y: number) => path.moveTo(x, y),
    lineTo: (x: number, y: number) => path.lineTo(x, y),
    cubicTo: (...points: [number, number, number, number, number, number]) =>
      path.cubicTo(...points),
    arcTo: (radius: number, x: number, y: number) =>
      path.arcToRotated(radius, radius, 0, true, false, x, y)
  }
  drawSmoothBox(pen, box, radii, smoothing)
  path.close()
  return path.detachAndDelete()
}
