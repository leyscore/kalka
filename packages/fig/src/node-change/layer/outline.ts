import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  type ArcData,
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT,
  KALKA_PLUGIN_DATA,
  type SceneNode,
  type StrokeCap,
  type StrokeJoin
} from '@kalka/scene-graph'

import { convertStrokeAlign, convertStrokes } from '../paint'
import { readNodeChangePluginData } from '../plugin-data'
import { importStrokeWidthProfile } from '../stroke-width'
import {
  alignGeometryWindingRules,
  resolveGeometryPaths,
  resolveVectorNetwork,
  resolveVectorStyleOverrideFills
} from '../vector/geometry'

function arc(saved: Partial<ArcData> | undefined): ArcData | null {
  if (!saved) return null
  const { startingAngle = 0, endingAngle = 2 * Math.PI, innerRadius = 0 } = saved
  return { startingAngle, endingAngle, innerRadius }
}

/** The weight of each side, which counts when the sides are set apart. */
function sideWeightFields(nc: NodeChange) {
  const weight = (side: 'Top' | 'Right' | 'Bottom' | 'Left') =>
    (nc[`border${side}Weight`] ?? 0) as number
  return {
    independentStrokeWeights: nc.borderStrokeWeightsIndependent === true,
    borderTopWeight: weight('Top'),
    borderRightWeight: weight('Right'),
    borderBottomWeight: weight('Bottom'),
    borderLeftWeight: weight('Left')
  } satisfies Partial<SceneNode>
}

/**
 * A layer's shape and the strokes along it. A join set on the points of a network only is the
 * layer's; a cap is not, or an arrow with one head would get one at both ends.
 */
export function outlineFields(nc: NodeChange, blobs: Uint8Array[]) {
  const vectorNetwork = resolveVectorNetwork(nc, blobs)
  const cap = (nc.strokeCap ?? 'NONE') as StrokeCap
  const pointJoin = vectorNetwork?.vertices.find((vertex) => vertex.strokeJoin)?.strokeJoin
  const join = (nc.strokeJoin ?? pointJoin ?? 'MITER') as StrokeJoin
  const dashes = nc.dashPattern ?? []
  const filled = resolveGeometryPaths(nc.fillGeometry, blobs, resolveVectorStyleOverrideFills(nc))
  return {
    vectorNetwork,
    fillGeometry: alignGeometryWindingRules(filled, vectorNetwork),
    strokeGeometry: resolveGeometryPaths(nc.strokeGeometry, blobs),
    arcData: arc(nc.arcData as Partial<ArcData> | undefined),
    strokes: convertStrokes(nc.strokePaints, nc.strokeWeight, nc.strokeAlign, cap, join, dashes),
    strokeWeight: nc.strokeWeight ?? DEFAULT_STROKE_WEIGHT,
    strokeAlign: convertStrokeAlign(nc.strokeAlign),
    strokeCap: cap,
    strokeJoin: join,
    strokeMiterLimit: (nc.miterLimit ?? DEFAULT_STROKE_MITER_LIMIT) as number,
    dashPattern: dashes,
    ...sideWeightFields(nc),
    strokeWidthProfile: importStrokeWidthProfile(nc),
    // Figma's own brushes are its assets; what they draw comes in as stroke geometry.
    strokeBrush: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.strokeBrush) ?? null
  } satisfies Partial<SceneNode>
}
