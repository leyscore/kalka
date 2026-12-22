import { svgPathProperties } from 'svg-path-properties'

import type { TextPathData } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

/** The curve a text runs along, in its layer's coordinates, with points sampled at even steps. */
export interface SampledPath {
  properties: InstanceType<typeof svgPathProperties>
  xs: Float64Array
  ys: Float64Array
  length: number
  /** Whether the curve ends where it starts, so that a text may run past its end. */
  closed: boolean
}

/** A point of a curve, `s` along it, with the unit vector the curve goes in there. */
export interface PathPoint {
  x: number
  y: number
  tx: number
  ty: number
  s: number
}

/** The curve as SVG path data, its network stretched from its own size into `box`. */
function pathData({ network, normalizedSize }: TextPathData, box: Rect): string | null {
  if (!(normalizedSize.x > 0 && normalizedSize.y > 0)) return null
  const scaleX = box.width / normalizedSize.x
  const scaleY = box.height / normalizedSize.y
  const at = (x: number, y: number) => `${box.x + x * scaleX} ${box.y + y * scaleY}`

  const commands: string[] = []
  let pen: number | undefined
  for (const { start, end, tangentStart, tangentEnd } of network.segments) {
    const from = network.vertices.at(start)
    const to = network.vertices.at(end)
    if (!from || !to) return null
    if (pen !== start) commands.push(`M${at(from.x, from.y)}`)
    const leaving = at(from.x + tangentStart.x, from.y + tangentStart.y)
    const arriving = at(to.x + tangentEnd.x, to.y + tangentEnd.y)
    commands.push(`C${leaving} ${arriving} ${at(to.x, to.y)}`)
    pen = end
  }
  return commands.length > 0 ? commands.join(' ') : null
}

/** How many steps to sample a curve in: two for each unit of its length, within bounds. */
function sampleSteps(length: number): number {
  return Math.min(Math.max(Math.ceil(length * 2), 64), 2048)
}

/** The curve of `data` in `box`, or null when it has no length to set a text on. */
export function sampleTextPath(data: TextPathData, box: Rect): SampledPath | null {
  const commands = pathData(data, box)
  if (commands === null) return null
  const properties = new svgPathProperties(commands)
  const length = properties.getTotalLength()
  if (!(length > 0 && Number.isFinite(length))) return null

  const steps = sampleSteps(length)
  const xs = new Float64Array(steps + 1)
  const ys = new Float64Array(steps + 1)
  for (let step = 0; step <= steps; step++) {
    const { x, y } = properties.getPointAtLength((length * step) / steps)
    xs[step] = x
    ys[step] = y
  }
  const gap = Math.hypot(xs[steps] - xs[0], ys[steps] - ys[0])
  return { properties, xs, ys, length, closed: gap < length / 1024 + 1e-6 }
}

/** The point `distance` along a curve: round again on a closed one, at an end past an open one. */
export function pointAtArc(
  { properties, length, closed }: SampledPath,
  distance: number
): PathPoint {
  const s = closed
    ? ((distance % length) + length) % length
    : Math.min(Math.max(distance, 0), length)
  const { x, y, tangentX, tangentY } = properties.getPropertiesAtLength(s)
  return { x, y, tx: tangentX, ty: tangentY, s }
}

/** The point of a curve nearest to (`x`, `y`): the nearest sample, moved along its tangent. */
export function nearestArcPoint(path: SampledPath, x: number, y: number): PathPoint {
  const { xs, ys, length } = path
  let nearest = 0
  let least = Infinity
  for (let index = 0; index < xs.length; index++) {
    const squared = (xs[index] - x) ** 2 + (ys[index] - y) ** 2
    if (squared >= least) continue
    least = squared
    nearest = index
  }
  const sample = pointAtArc(path, (length * nearest) / (xs.length - 1))
  return pointAtArc(path, sample.s + (x - sample.x) * sample.tx + (y - sample.y) * sample.ty)
}
