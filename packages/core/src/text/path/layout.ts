import type { DerivedTextGlyph, TextPathData } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { nearestArcPoint, pointAtArc, sampleTextPath, type PathPoint } from './sampling'

/** Where the glyphs of a text sit on its curve, so they keep their places on a stretched one. */
export interface PathTextLayout {
  /** How far along the curve the first glyph is, as a fraction of its length. */
  anchor: number
  /** How far along the curve each glyph is from the first. */
  deltas: number[]
  /** How far each glyph is off the curve, on the left of the way it goes. */
  offsets: number[]
  /** How much more each glyph turns than the curve does under it, in radians. */
  phases: number[]
}

const FULL_TURN = Math.PI * 2

/** The same angle within half a turn of none. */
function shortestTurn(angle: number): number {
  const turn = angle % FULL_TURN
  if (turn > Math.PI) return turn - FULL_TURN
  return turn < -Math.PI ? turn + FULL_TURN : turn
}

/** The rotation of a glyph standing on the curve, counterclockwise as glyph rotations are. */
function curveRotation({ tx, ty }: PathPoint, forward: boolean): number {
  return -(forward ? Math.atan2(ty, tx) : Math.atan2(-ty, -tx))
}

function offCurve({ x, y, tx, ty }: PathPoint, offset: number): Vector {
  return { x: x - ty * offset, y: y + tx * offset }
}

/** Measures where glyphs sit on their curve. Null with no glyphs or no curve. */
export function calibratePathTextLayout(
  glyphs: DerivedTextGlyph[],
  data: TextPathData,
  box: Rect
): PathTextLayout | null {
  const path = glyphs.length > 0 ? sampleTextPath(data, box) : null
  if (!path) return null
  const { closed, length } = path
  const points = glyphs.map((glyph) => nearestArcPoint(path, glyph.x, glyph.y))
  const start = points[0].s

  /** A text past the end of a closed curve goes on from its start, not back to it. */
  const travelled = (s: number) => {
    const distance = s - start
    if (!closed || Math.abs(distance) <= length / 2 || distance > 0 === data.forward) {
      return distance
    }
    return data.forward ? distance + length : distance - length
  }
  return {
    anchor: start / length,
    deltas: points.map(({ s }) => travelled(s)),
    offsets: points.map((point, index) => {
      const { x, y } = glyphs[index]
      return (y - point.y) * point.tx - (x - point.x) * point.ty
    }),
    phases: points.map((point, index) =>
      shortestTurn((glyphs[index].rotation ?? 0) - curveRotation(point, data.forward))
    )
  }
}

/** Glyphs of the same size in the places `layout` gives them on the curve in `box`. */
export function reflowPathTextGlyphs(
  glyphs: DerivedTextGlyph[],
  data: TextPathData,
  { anchor, deltas, offsets, phases }: PathTextLayout,
  box: Rect
): DerivedTextGlyph[] | null {
  const path = glyphs.length === deltas.length ? sampleTextPath(data, box) : null
  if (!path) return null
  const start = anchor * path.length
  return glyphs.map((glyph, index) => {
    const point = pointAtArc(path, start + deltas[index])
    return {
      ...glyph,
      commandsBlob: glyph.commandsBlob.slice(),
      ...offCurve(point, offsets[index]),
      rotation: shortestTurn(curveRotation(point, data.forward) + phases[index]),
      // The glyphs keep their size: what stretched them before no longer does.
      scaleX: undefined,
      scaleY: undefined
    }
  })
}

/**
 * New glyphs set one after another along the curve, the first at `anchor` (a fraction of its
 * length) and all `offset` off it. An `advance` is in ems.
 */
export function layoutPathTextFromAdvances(
  data: TextPathData,
  box: Rect,
  { anchor, offset }: { anchor: number; offset: number },
  glyphs: Array<Pick<DerivedTextGlyph, 'commandsBlob' | 'fontSize'> & { advance: number }>
): DerivedTextGlyph[] | null {
  const path = sampleTextPath(data, box)
  if (!path) return null
  const direction = data.forward ? 1 : -1
  let distance = anchor * path.length
  return glyphs.map(({ commandsBlob, fontSize, advance }) => {
    const point = pointAtArc(path, distance)
    distance += direction * advance * fontSize
    return {
      commandsBlob,
      ...offCurve(point, offset),
      fontSize,
      rotation: shortestTurn(curveRotation(point, data.forward))
    }
  })
}
