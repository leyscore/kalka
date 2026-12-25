import type { Path } from 'canvaskit-wasm'

import {
  drawsImage,
  type GroupFitOptions,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { getTextOutlineSupport } from '#core/text/outlines'

import type { Drawing, Studio } from './drawing'
import { paintFills } from './paint/fills'
import { setPen } from './paint/strokes'
import type { SkiaRenderer } from './renderer'
import { resolvePaintColor } from './renderer/colors'
import { arcPath, bodyPath } from './shape'
import { textNodeToOutlinePath } from './text/outline-path'

const CONTAINER_TYPES = new Set<SceneNode['type']>(['GROUP', 'FRAME', 'COMPONENT', 'INSTANCE'])

/** Collects paths into one, freeing each as it goes in. */
class JoinedPath {
  private readonly parts: { path: Path; matrix: number[] }[] = []

  constructor(private readonly r: SkiaRenderer) {}

  add(path: Path, matrix = this.r.ck.Matrix.identity()): void {
    this.parts.push({ path, matrix })
  }

  /** The whole path, or null when nothing went in. */
  finish(): Path | null {
    if (this.parts.length === 0) return null
    const whole = new this.r.ck.PathBuilder()
    for (const { path, matrix } of this.parts) whole.addPath(path, matrix)
    this.discard()
    return whole.detachAndDelete()
  }

  discard(): void {
    for (const { path } of this.parts.splice(0)) path.delete()
  }
}

/** From a layer's own coordinates to its parent's. */
export function nodePathTransform({ ck: { Matrix } }: SkiaRenderer, node: SceneNode): number[] {
  const { x, y, width, height, rotation, flipX, flipY } = node
  const center = [width / 2, height / 2] as const
  return Matrix.multiply(
    Matrix.translated(x, y),
    Matrix.rotated((rotation * Math.PI) / 180, ...center),
    Matrix.scaled(flipX ? -1 : 1, flipY ? -1 : 1, ...center)
  )
}

function shownChildren(node: SceneNode, graph: SceneGraph): SceneNode[] {
  return node.childIds.flatMap((id) => {
    const child = graph.getNode(id)
    return child?.visible ? [child] : []
  })
}

/** Whether a layer's own shape can go into a path; an image cannot, and neither can a section. */
export function canMakeBooleanSourcePath(node: SceneNode): boolean {
  if (node.type === 'SECTION' || node.type === 'COMPONENT_SET') return false
  if (node.fills.some((fill) => fill.visible && drawsImage(fill))) return false
  return node.type !== 'TEXT' || getTextOutlineSupport(node).supported
}

/** How many more layers a check may read before it takes the rest to pass. */
export interface LayersToRead {
  left: number
}

/**
 * The same for a layer with everything shown in it. A menu that only shows whether a command is
 * there gives `reading`: selecting a page of a hundred thousand layers read every one of them. The
 * command itself reads them all.
 */
export function canMakeBooleanSourceNode(
  node: SceneNode,
  graph: SceneGraph,
  reading?: LayersToRead
): boolean {
  if (reading && reading.left-- <= 0) return true
  if (!canMakeBooleanSourcePath(node)) return false
  if (!CONTAINER_TYPES.has(node.type)) return true
  return node.childIds.every((id) => {
    if (reading && reading.left <= 0) return true
    const child = graph.getNode(id)
    return !child?.visible || canMakeBooleanSourceNode(child, graph, reading)
  })
}

export function nodeHasVisibleStroke(node: SceneNode): boolean {
  return visibleStrokes(node).length > 0
}

/** Whether a layer or one shown inside it has a stroke to outline. */
export function hasVisibleStrokeSourceNode(node: SceneNode, graph: SceneGraph): boolean {
  if (nodeHasVisibleStroke(node)) return true
  if (!CONTAINER_TYPES.has(node.type)) return false
  return shownChildren(node, graph).some((child) => hasVisibleStrokeSourceNode(child, graph))
}

export function visibleStrokes(node: SceneNode): SceneNode['strokes'] {
  return node.strokes.filter(({ visible, weight }) => visible && weight > 0)
}

/** A line has no inside, so what it covers is its stroke, or a hairline without one. */
function lineArea({ ck }: SkiaRenderer, node: SceneNode): Path | null {
  const width = node.strokes.find(({ visible }) => visible)?.weight ?? 1
  const line = new ck.PathBuilder().moveTo(0, 0).lineTo(node.width, node.height).detachAndDelete()
  const area = line.makeStroked({ width })
  line.delete()
  return area
}

/** The layer's own shape, before strokes and children: what offsetting and flattening start from. */
export function baseShapePath(r: SkiaRenderer, node: SceneNode): Path | null {
  switch (node.type) {
    case 'TEXT':
      return textNodeToOutlinePath(r, node)
    case 'LINE':
      return lineArea(r, node)
    default:
      return (node.type === 'ELLIPSE' ? arcPath(r.ck, node) : null) ?? bodyPath(r.ck, r.paths, node)
  }
}

function addStrokes(whole: JoinedPath, body: Path, node: SceneNode): void {
  for (const { weight: width } of visibleStrokes(node)) {
    const outline = body.makeStroked({ width })
    if (outline) whole.add(outline)
  }
}

/** A layer's shape with its strokes, and for a container with what is in it, as one path. */
export function makeBooleanSourcePath(studio: Studio, node: SceneNode): Path | null {
  if (node.type === 'BOOLEAN_OPERATION') return makeBooleanOperationPath(studio, node)
  if (!canMakeBooleanSourcePath(node)) return null
  const { r, graph } = studio
  const container = CONTAINER_TYPES.has(node.type)
  const stroked = node.type !== 'LINE' && nodeHasVisibleStroke(node)
  if (!container && !stroked) return baseShapePath(r, node)

  const whole = new JoinedPath(r)
  // A container only covers its box where it paints it.
  const filled = !container || node.fills.some(({ visible }) => visible)
  const body = filled || stroked ? baseShapePath(r, node) : null
  if (body) {
    if (filled) whole.add(body.copy())
    addStrokes(whole, body, node)
    body.delete()
  } else if (!container) return null
  for (const child of container ? shownChildren(node, graph) : []) {
    const path = makeBooleanSourcePath(studio, child)
    if (!path) {
      whole.discard()
      return null
    }
    whole.add(path, nodePathTransform(r, child))
  }
  return whole.finish()
}

/** The area a layer's strokes cover, or for a container without any, those of what is in it. */
export function makeStrokeOutlinePath(studio: Studio, node: SceneNode): Path | null {
  if (!canMakeBooleanSourcePath(node)) return null
  const { r, graph } = studio
  const whole = new JoinedPath(r)
  if (nodeHasVisibleStroke(node)) {
    const body =
      node.type === 'BOOLEAN_OPERATION'
        ? makeBooleanOperationPath(studio, node)
        : baseShapePath(r, node)
    if (!body || node.type === 'LINE') return body
    addStrokes(whole, body, node)
    body.delete()
  } else if (CONTAINER_TYPES.has(node.type)) {
    for (const child of shownChildren(node, graph)) {
      const path = makeStrokeOutlinePath(studio, child)
      if (path) whole.add(path, nodePathTransform(r, child))
    }
  }
  return whole.finish()
}

/** The result a file saved with the operation, for when its operands cannot be combined. */
function savedResult(r: SkiaRenderer, node: SceneNode): Path | null {
  const whole = new JoinedPath(r)
  for (const path of r.paths.fillGeometry(node) ?? []) whole.add(path.copy())
  return whole.finish()
}

/** Skia's name for a boolean operation; a layer without one adds its operands up. */
function skiaPathOp({ ck: { PathOp } }: SkiaRenderer, operation: SceneNode['booleanOperation']) {
  if (operation === 'SUBTRACT') return PathOp.Difference
  if (operation === 'INTERSECT') return PathOp.Intersect
  return operation === 'EXCLUDE' ? PathOp.XOR : PathOp.Union
}

/** Lends `use` the combined shape of an operation, if there is one, and frees it afterwards. */
function withOperationPath<T>(
  studio: Studio,
  operation: SceneNode,
  use: (path: Path) => T
): T | null {
  const combined = makeBooleanOperationPath(studio, operation)
  if (!combined) return null
  try {
    return use(combined)
  } finally {
    combined.delete()
  }
}

/** The combined shape of a boolean operation's operands, in the operation's own coordinates. */
export function makeBooleanOperationPath(studio: Studio, node: SceneNode): Path | null {
  const { r, graph } = studio
  const { Path: paths } = r.ck
  const operation = skiaPathOp(r, node.booleanOperation)
  let result: Path | null = null
  for (const child of shownChildren(node, graph)) {
    const operand = makeBooleanSourcePath(studio, child)
    if (!operand) continue
    const placed = new JoinedPath(r)
    placed.add(operand, nodePathTransform(r, child))
    const next = placed.finish()
    if (!result || !next) {
      result = next
      continue
    }
    const combined: Path | null = paths.MakeFromOp(result, next, operation)
    result.delete()
    next.delete()
    if (!combined) return savedResult(r, node)
    result = combined
  }
  return result ?? savedResult(r, node)
}

/**
 * How to fit a group around its content: as Figma does, a boolean operation is as large as what it
 * draws. Without a renderer, or when it draws nothing, its operands decide.
 */
export function groupFitOptions(r: SkiaRenderer | null, graph: SceneGraph): GroupFitOptions {
  if (!r) return {}
  const booleanBounds = (operation: SceneNode) =>
    withOperationPath({ r, graph }, operation, (combined) => {
      const [x, y, right, bottom] = combined.computeTightBounds()
      const [width, height] = [right - x, bottom - y]
      const drawsNothing = width <= 0 && height <= 0
      return drawsNothing ? null : { x: operation.x + x, y: operation.y + y, width, height }
    })
  return { booleanBounds }
}

/**
 * The outline a boolean operation draws, in its own coordinates, as SVG path data: what the DOM
 * canvas draws for it, since CSS and SVG have no path operations. Null when nothing combines.
 */
export function booleanOperationOutline(
  studio: Studio,
  node: SceneNode
): { d: string; evenOdd: boolean } | null {
  return withOperationPath(studio, node, (combined) => {
    const d = combined.toSVGString()
    return d ? { d, evenOdd: combined.getFillType() === studio.r.ck.FillType.EvenOdd } : null
  })
}

/** Draws the combined shape in the operation's own fills, then its strokes along the middle. */
export function drawBooleanOperation(on: Drawing, node: SceneNode): void {
  const { r, canvas, graph } = on
  withOperationPath(on, node, (combined) => {
    const fills = node.fills.map((fill) => ({ ...fill, blendMode: undefined }))
    paintFills(on, node, () => canvas.drawPath(combined, r.brushes.fill), { fills })
    for (const { visible, color: own, opacity, weight: width } of node.strokes) {
      if (!visible) continue
      const color = resolvePaintColor('strokes', own, 0, node, graph)
      canvas.drawPath(combined, setPen(r, { color, opacity, width }))
    }
  })
}
