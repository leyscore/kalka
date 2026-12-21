import type { CanvasKit, Path, PathBuilder } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'

/** A layer's corner radii clockwise from the top left. */
export type CornerRadii = [number, number, number, number]

export function cornerRadii(node: SceneNode): CornerRadii {
  if (!node.independentCorners) {
    const all = node.cornerRadius
    return [all, all, all, all]
  }
  return [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]
}

/** Whether a layer's corners round at all; a radius set for all of them counts even when unused. */
export function nodeHasRadius(node: SceneNode): boolean {
  return node.cornerRadius > 0 || cornerRadii(node).some((radius) => radius > 0)
}

export function nodeHasSmoothCorners(node: SceneNode): boolean {
  return node.cornerSmoothing > 0 && cornerRadii(node).some((radius) => radius > 0)
}

interface Corner {
  radius: number
  /** How far along each of its edges the corner may reach. */
  reach: number
}

/**
 * Shares the edges out between the corners at their ends, the biggest corner first: two corners
 * that have not been served yet split their edge by radius, a later one takes what is left.
 */
function fitCorners(radii: CornerRadii, width: number, height: number): Corner[] {
  const fitted: (Corner | undefined)[] = [undefined, undefined, undefined, undefined]
  // Edge `n` runs from corner `n` to the next: top, right, bottom, left.
  const share = (corner: number, neighbour: number, edge: number): number => {
    const length = edge % 2 === 0 ? width : height
    const served = fitted[neighbour]
    const total = radii[corner] + radii[neighbour]
    if (served) return total === 0 ? 0 : length - served.reach
    return total === 0 ? 0 : (radii[corner] / total) * length
  }
  const biggestFirst = [0, 1, 2, 3].sort((a, b) => radii[b] - radii[a])
  for (const corner of biggestFirst) {
    const before = (corner + 3) % 4
    const reach = Math.min(share(corner, (corner + 1) % 4, corner), share(corner, before, before))
    fitted[corner] = { radius: Math.min(radii[corner], reach), reach }
  }
  return fitted.map((corner) => corner ?? { radius: 0, reach: 0 })
}

/** The lengths a smooth corner is drawn from, measured along its first edge and into the second. */
interface CornerCurve {
  radius: number
  /** Where the corner starts on its first edge and ends on its second. */
  length: number
  /** The curve's first and second control points, then where it meets the arc, and how deep. */
  pull: number
  hold: number
  meet: number
  depth: number
}

const radians = (degrees: number) => (degrees * Math.PI) / 180

/** Figma's corner smoothing: a circle's arc eased into its edges by a cubic at either end. */
function cornerCurve({ radius, reach }: Corner, smoothing: number): CornerCurve {
  if (radius === 0) return { radius, length: 0, pull: 0, hold: 0, meet: 0, depth: 0 }
  const ease = Math.min(smoothing, reach / radius - 1)
  const length = Math.min((1 + smoothing) * radius, reach)
  const sweep = 90 * (1 - ease)
  const arc = Math.sin(radians(sweep / 2)) * radius * Math.sqrt(2)
  const run = radius * Math.tan(radians((90 - sweep) / 2 / 2)) * Math.cos(radians(45 * ease))
  const depth = run * Math.tan(radians(45 * ease))
  const third = (length - arc - run - depth) / 3
  const pull = 2 * third
  return { radius, length, pull, hold: pull + third, meet: pull + third + run, depth }
}

/** Each corner clockwise from the top left: which edges meet there and which way the outline runs. */
const TURNS = [
  { right: false, bottom: false, along: [0, -1], into: [1, 0] },
  { right: true, bottom: false, along: [1, 0], into: [0, 1] },
  { right: true, bottom: true, along: [0, 1], into: [-1, 0] },
  { right: false, bottom: true, along: [-1, 0], into: [0, -1] }
] as const

function addCorner(
  path: PathBuilder,
  curve: CornerCurve,
  at: (along: number, into: number) => [number, number]
): void {
  const { radius, length, pull, hold, meet, depth } = curve
  if (radius === 0) {
    path.lineTo(...at(length, 0))
    return
  }
  path.cubicTo(...at(pull, 0), ...at(hold, 0), ...at(meet, depth))
  path.arcToRotated(radius, radius, 0, true, false, ...at(length - depth, length - meet))
  path.cubicTo(...at(length, length - hold), ...at(length, length - pull), ...at(length, length))
}

/** The outline of a box whose corners are smoothed, its radii already grown with the box. */
export function smoothBoxPath(
  ck: CanvasKit,
  [left, top, right, bottom]: readonly number[],
  radii: CornerRadii,
  smoothing: number
): Path {
  const path = new ck.PathBuilder()
  if (right <= left || bottom <= top || radii.every((radius) => radius === 0)) {
    path.addRect(ck.LTRBRect(left, top, Math.max(left, right), Math.max(top, bottom)))
    return path.detachAndDelete()
  }
  const corners = fitCorners(radii, right - left, bottom - top)
  // The outline starts on the top edge, where the top right corner does.
  for (const index of [1, 2, 3, 0]) {
    const { right: onRight, bottom: onBottom, along, into } = TURNS[index]
    const curve = cornerCurve(corners[index], Math.min(smoothing, 1))
    const x = (onRight ? right : left) - along[0] * curve.length
    const y = (onBottom ? bottom : top) - along[1] * curve.length
    if (index === 1) path.moveTo(x, y)
    else path.lineTo(x, y)
    addCorner(path, curve, (a, b) => [
      x + along[0] * a + into[0] * b,
      y + along[1] * a + into[1] * b
    ])
  }
  path.close()
  return path.detachAndDelete()
}
