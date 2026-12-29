import type { Fill, SceneNode } from '@kalka/scene-graph'
import { cssBlendMode } from '@kalka/scene-graph/css'
import { turningPoint } from '@kalka/scene-graph/geometry'

import type { SVGDrawing } from './drawing'
import { backdropBlur, effectsFilter } from './effects'
import { svg, type SVGAttrs, type SVGNode } from './node'
import { paintValue } from './paint'
import {
  evenOdd,
  geometryBlobToSVGPath,
  looseSegmentsToSVGPath,
  round,
  vectorNetworkToSVGPaths
} from './paths'
import { boxElement, ellipseElement, lineElement, polygonElement } from './shapes'
import {
  arrowheads,
  layerStroke,
  shapedStroke,
  sitsBesideEdge,
  strokeBesideEdge,
  vectorStrokeBesideEdge,
  type LayerStroke
} from './strokes'
import { textElement } from './text'

const isVisible = ({ visible }: { visible: boolean }) => visible

function blendStyle({ blendMode }: Pick<SceneNode, 'blendMode'> | Fill): string | undefined {
  const mode = blendMode && cssBlendMode(blendMode)
  return mode && `mix-blend-mode: ${mode}`
}

/**
 * A shape with one of its fills, and with the stroke if there is one. A fill that blends is
 * drawn apart from the stroke, which would blend with it.
 */
function filledShape(
  shape: (attrs: SVGAttrs) => SVGNode[],
  fill: string,
  paint: Fill,
  stroke: SVGAttrs | undefined
): SVGNode[] {
  const style = blendStyle(paint)
  if (!style || !stroke) return shape({ fill, style, ...stroke })
  return [...shape({ fill, style }), ...shape({ fill: 'none', ...stroke })]
}

// --- Outlines ---

type Geometry = SceneNode['fillGeometry'][number]

/**
 * One path of a saved geometry, once per visible fill when the path has fills of its own or
 * `fills` to fall back on. The last fill carries the stroke, so it is drawn over them all.
 */
function geometryElements(
  geometry: Geometry,
  node: SceneNode,
  attrs: SVGAttrs,
  drawing: SVGDrawing,
  fills: readonly Fill[] | undefined
): SVGNode[] {
  const d = geometryBlobToSVGPath(geometry.commandsBlob)
  if (!d) return []
  const path = { d, 'fill-rule': evenOdd(geometry.windingRule), ...attrs }
  const own = geometry.fills?.length ? geometry.fills : fills
  if (!own) return [svg('path', path)]

  const painted = own.filter(isVisible)
  if (painted.length === 0) return [svg('path', { ...path, fill: 'none' })]
  const last = painted.length - 1
  const shape = (own: SVGAttrs) => [svg('path', { ...path, stroke: 'none', ...own })]
  return painted.flatMap((paint, index) => {
    const fill = paintValue(paint, node, drawing)
    const stroke = index === last && attrs.stroke ? { stroke: attrs.stroke } : undefined
    return fill ? filledShape(shape, fill, paint, stroke) : []
  })
}

/** A vector's paths: the geometry its file saved, or else its network. */
function vectorElements(
  node: SceneNode,
  attrs: SVGAttrs,
  drawing: SVGDrawing,
  fills?: readonly Fill[]
): SVGNode[] {
  const { fillGeometry, strokeGeometry, vectorNetwork } = node
  const elements = fillGeometry.flatMap((geometry) =>
    geometryElements(geometry, node, attrs, drawing, fills)
  )
  if (fillGeometry.length === 0 && vectorNetwork) {
    for (const d of vectorNetworkToSVGPaths(vectorNetwork)) {
      elements.push(svg('path', { d, ...attrs }))
    }
    const loose = attrs.stroke ? looseSegmentsToSVGPath(vectorNetwork) : ''
    if (loose) elements.push(svg('path', { d: loose, ...attrs, fill: 'none' }))
  }
  if (attrs.stroke) {
    // A saved stroke is the area it covers, so its paint fills it.
    const area = { fill: attrs.stroke, 'fill-opacity': attrs['stroke-opacity'], stroke: 'none' }
    for (const { commandsBlob } of strokeGeometry) {
      const d = geometryBlobToSVGPath(commandsBlob)
      if (d) elements.push(svg('path', { d, ...area }))
    }
  }
  if (elements.length > 0) return elements
  return [svg('rect', { width: round(node.width), height: round(node.height), ...attrs })]
}

/**
 * Whether a boolean operation draws as one shape: the outline its operands combine into, or the
 * geometry a file saved for it. Its operands then draw nothing of their own.
 */
function isCombined(node: SceneNode, drawing: SVGDrawing): boolean {
  if (node.type !== 'BOOLEAN_OPERATION') return false
  return node.fillGeometry.length > 0 || drawing.booleanOutline(node) !== null
}

function booleanElements(node: SceneNode, attrs: SVGAttrs, drawing: SVGDrawing): SVGNode[] {
  const outline = drawing.booleanOutline(node)
  if (outline) {
    return [
      svg('path', {
        d: outline.d,
        'fill-rule': outline.evenOdd ? 'evenodd' : undefined,
        ...attrs
      })
    ]
  }
  return isCombined(node, drawing)
    ? vectorElements(node, attrs, drawing)
    : [boxElement(node, attrs)]
}

/** A layer's own outline, painted by `attrs`. */
function outlineElements(node: SceneNode, attrs: SVGAttrs, drawing: SVGDrawing): SVGNode[] {
  switch (node.type) {
    case 'ELLIPSE':
      return [ellipseElement(node, attrs)]
    case 'LINE':
      return [lineElement(node, attrs)]
    case 'STAR':
    case 'POLYGON':
      return [polygonElement(node, attrs)]
    case 'VECTOR':
      return vectorElements(node, attrs, drawing)
    case 'BOOLEAN_OPERATION':
      return booleanElements(node, attrs, drawing)
    default:
      return [boxElement(node, attrs)]
  }
}

// --- Paints ---

/** What CSS `color` sets, for the paints of an icon that take its tint. */
const TINT = 'currentColor'

/** What fills and strokes a layer, resolved before anything of it is drawn. */
interface LayerPaints {
  fills: readonly Fill[]
  /** The first fill's value; null when it shows nothing, or when each path has its own fills. */
  fill: string | null
  stroke: LayerStroke | null
  /** Whether a stroke is visible, even one whose paint has nothing to show. */
  isStroked: boolean
}

function hasPathFills(node: SceneNode): boolean {
  return node.type === 'VECTOR' && node.fillGeometry.some(({ fills }) => fills?.length)
}

function layerPaints(node: SceneNode, drawing: SVGDrawing): LayerPaints {
  const fills = node.fills.filter(isVisible)
  const first = hasPathFills(node) ? undefined : fills.at(0)
  const fill = first ? paintValue(first, node, drawing) : null
  return {
    fills,
    fill: fill && drawing.isTinted(node, 'fill') ? TINT : fill,
    stroke: layerStroke(node, drawing, drawing.isTinted(node, 'stroke') ? TINT : undefined),
    isStroked: node.strokes.some(isVisible)
  }
}

/** A layer's outline with its fills, the topmost one stroked as well. */
function paintedOutline(
  node: SceneNode,
  paints: LayerPaints,
  drawing: SVGDrawing,
  shape = (attrs: SVGAttrs) => outlineElements(node, attrs, drawing)
): SVGNode[] {
  const { fills, fill, isStroked } = paints
  const strokeAttrs = paints.stroke?.attrs
  const single = { fill: fill ?? 'none', ...strokeAttrs }
  if (hasPathFills(node)) return vectorElements(node, single, drawing, fills)
  if (fills.length > 1) {
    return fills.flatMap((paint, index) => {
      const value = paintValue(paint, node, drawing)
      const stroke = index === fills.length - 1 ? strokeAttrs : undefined
      return value ? filledShape(shape, value, paint, stroke) : []
    })
  }
  const isDrawn = (fill !== null || isStroked) && node.type !== 'GROUP'
  if (!isDrawn) return []
  return fill === null ? shape(single) : filledShape(shape, fill, fills[0], strokeAttrs)
}

/** Everything a layer draws of its own, apart from the layers in it. */
function ownElements(node: SceneNode, paints: LayerPaints, drawing: SVGDrawing): SVGNode[] {
  const { stroke } = paints
  if (!stroke) return paintedOutline(node, paints, drawing)
  const unstroked = { ...paints, stroke: null, isStroked: false }

  const shaped = shapedStroke(node, stroke)
  if (shaped) return [...paintedOutline(node, unstroked, drawing), shaped]
  const beside = vectorStrokeBesideEdge(node, stroke, drawing)
  if (beside) {
    const matched = (attrs: SVGAttrs) =>
      beside.fill.flatMap((outline) => geometryElements(outline, node, attrs, drawing, undefined))
    return [...paintedOutline(node, unstroked, drawing, matched), ...beside.stroke]
  }
  if (!sitsBesideEdge(node, stroke)) {
    return [...paintedOutline(node, paints, drawing), ...arrowheads(node, stroke)]
  }
  const outline = (attrs: SVGAttrs) => outlineElements(node, attrs, drawing)
  return [
    ...paintedOutline(node, unstroked, drawing),
    strokeBesideEdge(node, stroke, outline, drawing)
  ]
}

// --- Layers ---

function layerTransform(node: SceneNode): string | undefined {
  const { x, y, width, height, flipX, flipY, rotation } = node
  const steps: string[] = []
  if (x !== 0 || y !== 0) steps.push(`translate(${round(x)}, ${round(y)})`)
  if (flipX || flipY) {
    // Mirroring turns the box over its own left or top edge, so it moves back by its size.
    const back = `translate(${round(flipX ? width : 0)}, ${round(flipY ? height : 0)})`
    steps.push(`${back} scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})`)
  }
  // The canvas flips a layer, then turns it about its rotation origin.
  if (rotation !== 0) {
    const pivot = turningPoint(node)
    steps.push(`rotate(${round(rotation)}, ${round(pivot.x)}, ${round(pivot.y)})`)
  }
  return steps.length > 0 ? steps.join(' ') : undefined
}

/** What applies to a layer as a whole, its contents included. */
function layerAttrs(node: SceneNode, drawing: SVGDrawing): SVGAttrs {
  return {
    transform: layerTransform(node),
    opacity: node.opacity < 1 ? round(node.opacity) : undefined,
    style: blendStyle(node),
    filter: effectsFilter(node, drawing)
  }
}

/** The `url()` of the clip a layer's contents are cut to; undefined when it does not clip. */
function contentClip(node: SceneNode, drawing: SVGDrawing): string | undefined {
  if (!node.clipsContent || node.childIds.length === 0) return undefined
  const id = drawing.nextId('clip')
  return drawing.define(svg('clipPath', { id }, boxElement(node, {})))
}

function childElements(node: SceneNode, drawing: SVGDrawing): SVGNode[] {
  if (isCombined(node, drawing)) return []
  return drawing.graph.getChildren(node.id).flatMap((child) => drawing.draw(child) ?? [])
}

/** A layer and what it holds, back to front: background blur, its own shape, then its layers. */
export function drawLayer(node: SceneNode, drawing: SVGDrawing): SVGNode | null {
  if (!node.visible) return null
  const attrs = layerAttrs(node, drawing)
  if (node.type === 'TEXT') return svg('g', attrs, textElement(node, drawing))

  const clip = contentClip(node, drawing)
  const paints = layerPaints(node, drawing)
  const blur = backdropBlur(node, drawing)
  const own = ownElements(node, paints, drawing)
  const inside = childElements(node, drawing)
  const drawn = [...(blur ? [blur] : []), ...own]
  if (clip && inside.length > 0) drawn.push(svg('g', { 'clip-path': clip }, ...inside))
  else drawn.push(...inside)

  const layer = svg('g', attrs, ...drawn)
  // A group that sets nothing only wraps what it holds.
  const wraps = Object.keys(layer.attrs).length === 0 && drawn.length < 2
  return wraps ? (drawn.at(0) ?? null) : layer
}
