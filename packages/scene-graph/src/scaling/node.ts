import {
  copyEffect,
  copyFill,
  copyLayoutGrids,
  copyStroke,
  copyStyleRun,
  scaleGeometryPaths
} from '../copy'
import type { Vector } from '../primitives'
import type { GridTrack, SceneNode, VectorNetwork } from '../types'
import { LENGTH_FIELDS } from '../variables/fields'
import { cloneVectorNetwork } from '../vector-network'

const NODE_LENGTHS = [
  ...LENGTH_FIELDS,
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'textDecorationThickness',
  'textUnderlineOffset'
] as const satisfies readonly (keyof SceneNode)[]

const RUN_LENGTHS = [
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'textDecorationThickness',
  'textUnderlineOffset'
] as const

type Length = Vector | number | null | undefined
type WithLengths<F extends string> = { [K in F]?: Length }

/** These fields of a value, scaled. One that is null or missing is no length, and stays so. */
function scaledLengths<F extends string, T extends WithLengths<F>>(
  value: T,
  fields: readonly F[],
  scale: number
): Pick<T, F> {
  const scaled: WithLengths<F> = {}
  for (const field of fields) {
    const length: Length = value[field]
    if (length === undefined) continue
    if (length === null) scaled[field] = null
    else if (typeof length === 'number') scaled[field] = length * scale
    else scaled[field] = { x: length.x * scale, y: length.y * scale }
  }
  return scaled as Pick<T, F>
}

function scaledTracks(tracks: readonly GridTrack[], scale: number): GridTrack[] {
  return tracks.map((track) =>
    track.sizing === 'FIXED' ? { ...track, value: track.value * scale } : { ...track }
  )
}

function scaledNetwork(source: VectorNetwork, scale: number): VectorNetwork {
  const network = cloneVectorNetwork(source)
  const tangents = network.segments.flatMap(({ tangentStart, tangentEnd }) => [
    tangentStart,
    tangentEnd
  ])
  for (const point of [...network.vertices, ...tangents]) {
    point.x *= scale
    point.y *= scale
  }
  return network
}

/**
 * What to change for a layer to be `scale` times as big, as Figma's Scale tool does: its text,
 * its strokes and its effects grow with it. `scalePosition` moves it away from its parent's
 * corner as much, as for the layers inside the one that is scaled.
 */
export function scaleNodeChanges(
  node: SceneNode,
  scale: number,
  scalePosition: boolean
): Partial<SceneNode> {
  return {
    ...scaledLengths(node, ['x', 'y'], scalePosition ? scale : 1),
    ...scaledLengths(node, NODE_LENGTHS, scale),
    dashPattern: node.dashPattern.map((length) => length * scale),
    fills: node.fills.map((fill) => ({
      ...copyFill(fill),
      ...scaledLengths(fill, ['scale', 'spacing', 'patternSpacing', 'noiseSize'], scale)
    })),
    strokes: node.strokes.map((stroke) => {
      const scaled = copyStroke(stroke)
      scaled.weight *= scale
      if (scaled.dashPattern) scaled.dashPattern = scaled.dashPattern.map((dash) => dash * scale)
      return scaled
    }),
    effects: node.effects.map((effect) => ({
      ...copyEffect(effect),
      ...scaledLengths(effect, ['offset', 'radius', 'spread'], scale)
    })),
    styleRuns: node.styleRuns.map(copyStyleRun).map((run) => ({
      ...run,
      style: { ...run.style, ...scaledLengths(run.style, RUN_LENGTHS, scale) }
    })),
    gridTemplateColumns: scaledTracks(node.gridTemplateColumns, scale),
    gridTemplateRows: scaledTracks(node.gridTemplateRows, scale),
    layoutGrids: copyLayoutGrids(node.layoutGrids).map((grid) => ({
      ...grid,
      ...scaledLengths(grid, ['offset', 'sectionSize', 'gutterSize'], scale)
    })),
    vectorNetwork: node.vectorNetwork && scaledNetwork(node.vectorNetwork, scale),
    fillGeometry: scaleGeometryPaths(node.fillGeometry, scale, scale),
    strokeGeometry: scaleGeometryPaths(node.strokeGeometry, scale, scale)
  }
}
