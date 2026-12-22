import {
  getWorldMatrix,
  TransformMatrix,
  type Fill,
  type Mat3,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { hasUnsupportedTransform, type PPTXGeometryContext } from './geometry'
import { hardShadow, hasUnevenCorners, isShadow, visibleFills } from './style'

/**
 * Which layers PowerPoint can draw with elements of its own. Each function says why it cannot,
 * in the words the export's statistics count by; null when it can.
 */

type LayerType = SceneNode['type']

/** Layers that become one PowerPoint shape. */
const SHAPES: ReadonlySet<LayerType> = new Set([
  'FRAME',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'LINE'
])

/** Layers whose own layers become elements of the slide. */
const CONTAINERS: ReadonlySet<LayerType> = new Set(['FRAME', 'GROUP', 'SECTION'])

export const isShape = ({ type }: SceneNode) => SHAPES.has(type)
export const isContainer = ({ type }: SceneNode) => CONTAINERS.has(type)

/** How far, in pixels, a layer can stick out of a frame before being cut off shows. */
const CLIP_SLACK = 0.5

function children(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return node.childIds.flatMap((id) => graph.getNode(id) ?? [])
}

function shadowReason(node: SceneNode): string | null {
  const shadows = node.effects.filter((effect) => effect.visible && isShadow(effect))
  if (shadows.length > 1) return 'multiple shadows'
  const shadow = shadows.at(0)
  // A hard shadow is drawn as a shape, which can be any size.
  return shadow?.spread && hardShadow(node) !== shadow ? 'shadow spread' : null
}

/** What rules out the paint of any layer, apart from its fills. */
function paintReason(node: SceneNode): string | null {
  if (node.blendMode !== 'NORMAL' && node.blendMode !== 'PASS_THROUGH') return 'blend mode'
  if (node.effects.some((effect) => effect.visible && !isShadow(effect))) return 'blur effect'
  const shadow = shadowReason(node)
  if (shadow) return shadow
  if (hasUnevenCorners(node)) return 'asymmetric corners'
  const strokes = node.strokes.filter(({ visible }) => visible)
  return strokes.length > 1 ? 'multiple strokes' : null
}

/** Whether a layer in `parent`, at any depth, sticks out of a box in the space of `toBox`. */
function sticksOut(graph: SceneGraph, parent: SceneNode, box: SceneNode, toBox: Mat3): boolean {
  const beyond = (at: number, side: number) => at < -CLIP_SLACK || at > side + CLIP_SLACK
  return children(graph, parent).some((child) => {
    if (!child.visible) return false
    const matrix = TransformMatrix.multiply(toBox, getWorldMatrix(child, graph))
    const { width, height } = child
    const corners = [0, 0, width, 0, width, height, 0, height]
    const isOut = TransformMatrix.mapPoints(matrix, corners).some((at, index) =>
      beyond(at, index % 2 === 0 ? box.width : box.height)
    )
    return isOut || sticksOut(graph, child, box, toBox)
  })
}

/** Whether a layer cuts something off, which PowerPoint's elements cannot. */
function cutsContent(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.clipsContent || !isContainer(node)) return false
  const toNode = TransformMatrix.invert(getWorldMatrix(node, graph))
  return toNode !== null && sticksOut(graph, node, node, toNode)
}

/** Whether a container only holds paths, such as an icon, best kept as one picture. */
function holdsOnlyVectors(graph: SceneGraph, node: SceneNode): boolean {
  if (!isContainer(node)) return false
  const shown = children(graph, node).filter(({ visible }) => visible)
  return shown.length > 0 && shown.every(({ type }) => type === 'VECTOR')
}

/** Whether a fill is anything but a single color. */
const isMixed = ({ type }: Fill) => type !== 'SOLID'

function textReason(node: SceneNode): string | null {
  const fills = visibleFills(node)
  if (fills.length > 1) return 'multiple text fills'
  if (fills.some(isMixed)) return 'non-solid text fill'
  if (node.strokes.some(({ visible }) => visible)) return 'text stroke'
  const hasOddRun = node.styleRuns.some(({ style }) => {
    const own = visibleFills(style)
    return own.length > 1 || own.some(isMixed)
  })
  return hasOddRun ? 'unsupported text run fill' : null
}

function boxReason(node: SceneNode): string | null {
  const fills = visibleFills(node)
  if (fills.some(({ type }) => type.startsWith('GRADIENT'))) return 'gradient fill'
  if (fills.length > 1) return 'multiple fills'
  // An image on its own is a picture already; one behind layers has to stay aligned with them.
  const isBackdrop = node.childIds.length > 0 && fills.at(0)?.type === 'IMAGE'
  return isBackdrop ? 'image background container' : null
}

/** Why a layer has to be drawn as a picture. */
export function layerReason(ctx: PPTXGeometryContext, node: SceneNode): string | null {
  const { graph } = ctx
  if (hasUnsupportedTransform(ctx, node)) return 'unsupported transform'
  const paint = paintReason(node)
  if (paint) return paint
  if (children(graph, node).some(({ isMask }) => isMask)) return 'contains mask'
  if (cutsContent(graph, node)) return 'clipped content'
  if (holdsOnlyVectors(graph, node)) return 'vector graphics'
  if (node.type === 'TEXT') return textReason(node)
  return isShape(node) || isContainer(node) ? boxReason(node) : `node type ${node.type}`
}

/** Why everything on a slide has to be drawn as one picture. */
export function slideReason(graph: SceneGraph, root: SceneNode): string | null {
  if (root.type !== 'FRAME') return `root node type ${root.type}`
  const isMasked = children(graph, root).some(({ visible, isMask }) => visible && isMask)
  if (isMasked) return 'contains mask'
  return cutsContent(graph, root) ? 'clipped content' : null
}

/** Why a slide's own background has to be drawn as a picture under its elements. */
export function backgroundReason(root: SceneNode): string | null {
  const paint = paintReason(root)
  if (paint) return paint
  const fills = visibleFills(root)
  if (fills.length > 1) return 'multiple fills'
  return fills.some(isMixed) ? 'non-solid frame background' : null
}
