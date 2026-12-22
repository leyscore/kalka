import type { SceneGraph, SceneNode, VectorNetwork } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { pathStrokeLineStyle } from '#core/icons/path-style'
import { computeAccurateBounds } from '#core/vector/segment'

import type { SVGVectorizeResult, VectorizedPath } from './svg/to-vectors'

/** Where the frame that replaces an image goes, and how far into the image it starts. */
export interface VectorFramePlacement {
  frame: Rect
  inset: Vector
}

/** Less room than this around a drawing, in pixels, is not worth cutting. */
const SPARE_ROOM = 0.5

/** The frame around what was drawn from an image: tight, unless the image is turned or full. */
export function resolveVectorFramePlacement(
  image: Pick<SceneNode, keyof Rect | 'rotation'>,
  content: Rect
): VectorFramePlacement {
  const { x, y, width, height } = image
  const isEmpty = content.width <= 0 || content.height <= 0
  const hasRoom =
    content.x > 0 ||
    content.y > 0 ||
    content.width < width - SPARE_ROOM ||
    content.height < height - SPARE_ROOM
  if (image.rotation !== 0 || isEmpty || !hasRoom) {
    return { frame: { x, y, width, height }, inset: { x: 0, y: 0 } }
  }
  const inset = { x: content.x, y: content.y }
  return { frame: { ...content, x: x + inset.x, y: y + inset.y }, inset }
}

/** The same drawing with `origin` as its new origin. */
function drawnFrom(network: VectorNetwork, origin: Vector): VectorNetwork {
  const vertices = network.vertices.map((vertex) => ({
    ...vertex,
    x: vertex.x - origin.x,
    y: vertex.y - origin.y
  }))
  return { ...network, vertices }
}

/** What a vector layer drawing this path has: a box as tight as it goes, and the path in it. */
export function placedVector(network: VectorNetwork): Partial<SceneNode> {
  const box = computeAccurateBounds(network)
  return { ...box, vectorNetwork: drawnFrom(network, box) }
}

/** The paints and stroke line style a vectorized SVG path draws with. */
export function vectorizedPathPaints({
  fills,
  strokes
}: VectorizedPath): Pick<SceneNode, 'fillGeometry' | 'fills' | 'strokes'> &
  Partial<Pick<SceneNode, 'strokeCap' | 'strokeJoin'>> {
  const lineStyle = strokes.length > 0 ? pathStrokeLineStyle(strokes[0]) : {}
  return { fillGeometry: [], fills, strokes, ...lineStyle }
}

/** Puts each path of a drawing in the frame placed for it. */
export function createVectorFrameChildren(
  graph: SceneGraph,
  frameId: string,
  { paths }: SVGVectorizeResult,
  { inset }: VectorFramePlacement
): void {
  for (const [index, path] of paths.entries()) {
    const network = drawnFrom(path.vectorNetwork, inset)
    if (network.vertices.length === 0) continue
    const name = `path ${index + 1}`
    const paints = vectorizedPathPaints(path)
    graph.createNode('VECTOR', frameId, { ...placedVector(network), name, ...paints })
  }
}
