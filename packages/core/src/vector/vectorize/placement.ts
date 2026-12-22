import type { SceneGraph, SceneNode, VectorNetwork } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { pathStrokeLineStyle } from '#core/icons/path-style'
import { computeAccurateBounds } from '#core/vector/segment'

import type { SVGVectorizeResult, VectorizedPath } from './svg/to-vectors'

/** Where the frame that replaces an image goes, and how far into the image it starts. */
export interface VectorFramePlacement {
  x: number
  y: number
  width: number
  height: number
  offsetX: number
  offsetY: number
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
    return { x, y, width, height, offsetX: 0, offsetY: 0 }
  }
  return {
    x: x + content.x,
    y: y + content.y,
    width: content.width,
    height: content.height,
    offsetX: content.x,
    offsetY: content.y
  }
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

/** A vector of this geometry, in its parent's coordinates and sized to it. */
export function createPlacedVector(
  graph: SceneGraph,
  parentId: string,
  network: VectorNetwork,
  props: Partial<SceneNode>
): SceneNode | null {
  if (network.vertices.length === 0) return null
  const box = computeAccurateBounds(network)
  const vectorNetwork = drawnFrom(network, box)
  return graph.createNode('VECTOR', parentId, { ...box, vectorNetwork, ...props })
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
  { offsetX, offsetY }: VectorFramePlacement
): void {
  for (const [index, path] of paths.entries()) {
    const network = drawnFrom(path.vectorNetwork, { x: offsetX, y: offsetY })
    createPlacedVector(graph, frameId, network, {
      name: `path ${index + 1}`,
      ...vectorizedPathPaints(path)
    })
  }
}
