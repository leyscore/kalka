import { compact } from 'es-toolkit/array'

import type { Fill, MaskType, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'
import { invertGradientTransform, isIdentityGradientTransform } from '@kalka/scene-graph/gradient'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import type { DesignElement, DesignStyleDeclaration } from '../types'
import type { VectorElementRenderer } from './projection'
import { matrixTransform, svgElement, svgImage, thousandths, type ViewBox } from './svg'

/** A mask applies while it is shown; a hidden one masks nothing, as on the canvas. */
function maskTypeOf(node: SceneNode | undefined): MaskType | null {
  return node?.visible && node.isMask ? node.maskType : null
}

/**
 * The masks a layer is drawn through: the run of masks nearest below it among its siblings.
 * A mask clips every sibling above it up to the next mask; consecutive masks add up.
 */
function masksOf(graph: SceneGraph, layer: SceneNode): SceneNode[] {
  const parent = graph.getNode(layer.parentId ?? '')
  if (!parent || maskTypeOf(layer)) return []
  const below = parent.childIds.slice(0, Math.max(0, parent.childIds.indexOf(layer.id)))
  const isMask = (id: string) => maskTypeOf(graph.getNode(id)) !== null
  const top = below.findLastIndex(isMask)
  const under = below.slice(0, top + 1).findLastIndex((id) => !isMask(id))
  return compact(below.slice(under + 1, top + 1).map((id) => graph.getNode(id)))
}

/** Where CSS draws a layer's box in its parent: placed at its position, turned about its center. */
function boxMatrix(node: SceneNode): Mat3 {
  const placed = Matrix.translated(node.x, node.y)
  if (!node.rotation) return placed
  const turn = Matrix.rotated((node.rotation * Math.PI) / 180, node.width / 2, node.height / 2)
  return Matrix.multiply(placed, turn)
}

/** The mask's own drawing, in its box: the SVG export's, or its box as a plain shape. */
function maskShape(
  graph: SceneGraph,
  mask: SceneNode,
  vectorElement?: VectorElementRenderer
): DesignElement {
  const drawn = vectorElement?.(graph, mask)
  if (drawn?.tagName === 'svg') return drawn
  if (mask.type === 'GROUP')
    // A group masks with what its layers draw, as in Figma, where an SVG clip path becomes one.
    return svgElement(
      'g',
      {},
      graph
        .getChildren(mask.id)
        .filter((child) => child.visible)
        .map((child) => placedShape(graph, child, boxMatrix(child), vectorElement))
    )
  const { paint, defs } = maskPaint(mask)
  const outline = maskOutline(mask, paint)
  return defs ? svgElement('g', {}, [defs, outline]) : outline
}

/** A mask's drawing moved by `matrix` out of its own box. */
const placedShape = (
  graph: SceneGraph,
  mask: SceneNode,
  matrix: Mat3,
  vectorElement?: VectorElementRenderer
) =>
  svgElement('g', { transform: matrixTransform(matrix) }, [maskShape(graph, mask, vectorElement)])

/** The box of a mask no drawing exists for: an ellipse, or a rectangle with its corners. */
function maskOutline(
  { type, width, height, cornerRadius }: SceneNode,
  paint: Record<string, string>
): DesignElement {
  const rx = width / 2
  const ry = height / 2
  if (type === 'ELLIPSE') return svgElement('ellipse', { cx: rx, cy: ry, rx, ry, ...paint })
  const radius = Math.min(cornerRadius, rx, ry)
  return svgElement('rect', { width, height, ...(radius > 0 ? { rx: radius } : {}), ...paint })
}

const MASK_GRADIENT_ID = 'kalka-mask-paint'

const WHITE = { fill: '#fff' }

/** Each gradient SVG can draw: its element, and the unit shape Figma's transform starts from. */
const GRADIENTS: Partial<Record<Fill['type'], [string, Record<string, number>]>> = {
  GRADIENT_LINEAR: ['linearGradient', { x1: 0, y1: 0.5, x2: 1, y2: 0.5 }],
  GRADIENT_RADIAL: ['radialGradient', { cx: 0.5, cy: 0.5, r: 0.5 }]
}

/**
 * How a shape mask is filled: with its own top paint, as Figma masks with it. An alpha mask
 * takes the paint's opacity, a gradient's included; a luminance mask takes its colours too. A
 * mask with no shown paint, or one SVG cannot draw, masks with its whole shape.
 */
function maskPaint(mask: SceneNode): { paint: Record<string, string>; defs?: DesignElement } {
  const fill = mask.fills.findLast((candidate) => candidate.visible)
  if (!fill) return { paint: WHITE }
  const hue = (color: Fill['color']) =>
    mask.maskType === 'LUMINANCE' ? colorToHex({ ...color, a: 1 }) : WHITE.fill
  if (fill.type === 'SOLID') {
    const alpha = fill.color.a * fill.opacity
    const paint: Record<string, string> = { fill: hue(fill.color) }
    if (alpha < 1) paint['fill-opacity'] = String(thousandths(alpha))
    return { paint }
  }
  const { gradientStops, gradientTransform, opacity } = fill
  const drawn = GRADIENTS[fill.type]
  if (!drawn || !gradientStops || !gradientTransform) return { paint: WHITE }
  const [tagName, shape] = drawn
  const placed = invertGradientTransform(gradientTransform)
  const { m00, m01, m02, m10, m11, m12 } = placed
  const gradient = svgElement(
    tagName,
    {
      id: MASK_GRADIENT_ID,
      ...shape,
      gradientUnits: 'objectBoundingBox',
      ...(isIdentityGradientTransform(placed)
        ? {}
        : { gradientTransform: matrixTransform([m00, m01, m02, m10, m11, m12, 0, 0, 1]) })
    },
    gradientStops.map(({ position, color }) =>
      svgElement('stop', {
        offset: thousandths(position),
        'stop-color': hue(color),
        'stop-opacity': thousandths(color.a * opacity)
      })
    )
  )
  return {
    paint: { fill: `url(#${MASK_GRADIENT_ID})` },
    defs: svgElement('defs', {}, [gradient])
  }
}

/** One mask as a CSS mask layer, and the area it covers in the target's box. */
interface MaskLayer {
  image: string
  mode: string
  area: ViewBox
}

/**
 * One mask as a CSS mask layer of `target`: its drawing as an SVG image placed in the target's
 * own box, so the target's rotation and position carry the mask with them unchanged.
 */
function maskLayer(
  graph: SceneGraph,
  mask: SceneNode,
  target: SceneNode,
  vectorElement?: VectorElementRenderer
): MaskLayer | null {
  const toTarget = Matrix.invert(boxMatrix(target))
  if (!toTarget) return null
  const placed = Matrix.multiply(toTarget, boxMatrix(mask))
  const [x1, y1, x2, y2, x3, y3, x4, y4] = Matrix.mapPoints(placed, [
    0,
    0,
    mask.width,
    0,
    mask.width,
    mask.height,
    0,
    mask.height
  ])
  const left = Math.floor(Math.min(x1, x2, x3, x4))
  const top = Math.floor(Math.min(y1, y2, y3, y4))
  const area = {
    left,
    top,
    width: Math.max(1, Math.ceil(Math.max(x1, x2, x3, x4)) - left),
    height: Math.max(1, Math.ceil(Math.max(y1, y2, y3, y4)) - top)
  }
  return {
    image: svgImage(area, placedShape(graph, mask, placed, vectorElement)),
    mode: mask.maskType === 'LUMINANCE' ? 'luminance' : 'alpha',
    area
  }
}

/**
 * Cuts what the target draws at its masks' area, which `mask-clip: no-clip` alone does not:
 * Chromium leaves children far outside the box unmasked, so light rays in a masked background
 * showed beside the page. Masks in a run add up, so the cut holds all of them.
 */
function maskArea(areas: ViewBox[], target: SceneNode): string {
  const insets = [
    Math.min(...areas.map((area) => area.top)),
    target.width - Math.max(...areas.map((area) => area.left + area.width)),
    target.height - Math.max(...areas.map((area) => area.top + area.height)),
    Math.min(...areas.map((area) => area.left))
  ]
  return `inset(${insets.map((inset) => `${thousandths(inset)}px`).join(' ')})`
}

/**
 * The CSS that draws a layer as masks make it: a mask itself is hidden but keeps its place,
 * and a layer above masks shows only where they cover, each mask an image in `mask-image`.
 * Empty for a layer no mask touches.
 */
export function maskStyle(
  graph: SceneGraph,
  layer: SceneNode,
  vectorElement?: VectorElementRenderer
): DesignStyleDeclaration {
  if (maskTypeOf(layer)) return { visibility: 'hidden' }
  const masks = compact(
    masksOf(graph, layer).map((mask) => maskLayer(graph, mask, layer, vectorElement))
  )
  if (masks.length === 0) return {}
  const list = (write: (mask: MaskLayer) => string) => masks.map(write).join(', ')
  return {
    'mask-image': list((mask) => mask.image),
    'mask-mode': list((mask) => mask.mode),
    'mask-position': list(({ area }) => `${area.left}px ${area.top}px`),
    'mask-size': list(({ area }) => `${area.width}px ${area.height}px`),
    'mask-repeat': 'no-repeat',
    // What the layer draws past its box, such as its children or shadow, is masked, not cut.
    'mask-clip': 'no-clip',
    'clip-path': maskArea(
      masks.map((mask) => mask.area),
      layer
    )
  }
}
