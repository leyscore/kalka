import {
  getWorldMatrix,
  type Effect,
  type NodeType,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import {
  geometryBlobBounds,
  intersectVisualBounds,
  strokeOverflow,
  strokeTipBounds,
  unionVisualBounds,
  type VisualBounds
} from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'

/** Containers Figma gives rendered bounds even when they paint nothing. */
const ALWAYS_RENDERED: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SECTION'
])

const CLIPPING: ReadonlySet<NodeType> = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])

/** The upright box on the canvas around a box in a layer's own axes. */
function onCanvas(toCanvas: Mat3, { x, y, width, height }: Rect): VisualBounds {
  const [right, bottom] = [x + width, y + height]
  const corners = Matrix.mapPoints(toCanvas, [x, y, right, y, right, bottom, x, bottom])
  const across = corners.filter((_value, at) => at % 2 === 0)
  const down = corners.filter((_value, at) => at % 2 === 1)
  return {
    minX: Math.min(...across),
    minY: Math.min(...down),
    maxX: Math.max(...across),
    maxY: Math.max(...down)
  }
}

const grown = ({ minX, minY, maxX, maxY }: VisualBounds, by: number): VisualBounds => ({
  minX: minX - by,
  minY: minY - by,
  maxX: maxX + by,
  maxY: maxY + by
})

/** Bounds together with more, which may have none. */
const joined = (bounds: VisualBounds, more: VisualBounds | null): VisualBounds =>
  unionVisualBounds(bounds, more) ?? bounds

function drawsSomething(node: SceneNode): boolean {
  if (ALWAYS_RENDERED.has(node.type)) return true
  const isFilled = node.fills.some(({ visible }) => visible)
  if (node.type === 'TEXT') return isFilled && node.text !== ''
  const hasOutline = node.fillGeometry.length + node.strokeGeometry.length > 0
  if (hasOutline) return true
  // A vector without a path draws nothing, whatever its paints.
  if (node.type === 'VECTOR' && !node.vectorNetwork?.vertices.length) return false
  return isFilled || node.strokes.some(({ visible }) => visible)
}

/** What a layer paints itself: its box, strokes and outlines, then what its effects add. */
function paintedBounds(node: SceneNode, scene: SceneGraph): VisualBounds | null {
  if (!drawsSomething(node)) return null
  const toCanvas = getWorldMatrix(node, scene)
  const { width, height } = node
  const box = onCanvas(toCanvas, { x: 0, y: 0, width, height })

  const past = strokeOverflow(node.strokes, node.strokeCap, node.vectorNetwork)
  const stroked = { x: -past, y: -past, width: width + past * 2, height: height + past * 2 }
  const outline = geometryBlobBounds([...node.fillGeometry, ...node.strokeGeometry])
  const tips = strokeTipBounds(node)
  const drawn = [outline, tips].reduce(
    (bounds, more) => joined(bounds, more && onCanvas(toCanvas, more)),
    onCanvas(toCanvas, stroked)
  )
  return node.effects.reduce((bounds, effect) => withEffect(bounds, effect, box), drawn)
}

/** A shadow falls from the layer's box; a blur spreads all that is drawn so far. */
function withEffect(bounds: VisualBounds, effect: Effect, box: VisualBounds): VisualBounds {
  const { type, visible, radius, spread, offset } = effect
  if (!visible) return bounds
  if (type === 'LAYER_BLUR' || type === 'FOREGROUND_BLUR') return grown(bounds, radius + spread)
  if (type !== 'DROP_SHADOW') return bounds
  const fallen = {
    minX: box.minX + offset.x,
    minY: box.minY + offset.y,
    maxX: box.maxX + offset.x,
    maxY: box.maxY + offset.y
  }
  return joined(bounds, grown(fallen, radius * 3 + spread))
}

/** All that the layers of a group paint; a group paints nothing itself. */
function groupBounds(group: SceneNode, scene: SceneGraph): VisualBounds | null {
  return scene
    .getChildren(group.id)
    .map((child) => renderedBounds(scene, child))
    .reduce(unionVisualBounds, null)
}

/** What a layer paints that nothing around it hides or clips away. */
function renderedBounds(scene: SceneGraph, node: SceneNode): VisualBounds | null {
  let shown = node.type === 'GROUP' ? groupBounds(node, scene) : paintedBounds(node, scene)
  // Every layer up to the page is asked, the layer itself first.
  scene.closest(node.id, (around) => {
    if (!around.visible || around.opacity <= 0) shown = null
    if (shown && around.id !== node.id && around.clipsContent && CLIPPING.has(around.type)) {
      const { width, height } = around
      const frame = onCanvas(getWorldMatrix(around, scene), { x: 0, y: 0, width, height })
      shown = intersectVisualBounds(shown, frame)
    }
    return shown === null
  })
  if (!shown || shown.maxX <= shown.minX || shown.maxY <= shown.minY) return null
  return shown
}

/** Return Figma-compatible rendered bounds, or null when the node paints no visible pixels. */
export function computeAbsoluteRenderBounds(scene: SceneGraph, node: SceneNode): Rect | null {
  const shown = renderedBounds(scene, node)
  if (!shown) return null
  const { minX, minY, maxX, maxY } = shown
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}
