import {
  iconGlyph,
  iconLayerName,
  isPlacedIconName,
  readIcon,
  readIconTint,
  withIcon,
  withIconTint,
  type Fill,
  type IconPaint,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { BLACK } from '@kalka/scene-graph/constants'
import type { Color } from '@kalka/scene-graph/primitives'
import {
  createResizeSnapshot,
  scaledChildRect,
  scaledGeometryChanges
} from '@kalka/scene-graph/resize'

import { createPathStroke, pathStrokeLineStyle } from '#core/icons/path-style'

import type { IconData, IconPath } from './types'

/** The paint an SVG uses for the icon's own color. */
const CURRENT_COLOR = 'currentColor'

const PAINTS = ['fill', 'stroke'] as const satisfies readonly IconPaint[]

export interface PlaceIconOptions {
  size: number
  /** What `currentColor` paints become; paths with their own colors keep them. */
  color: Color
  /**
   * Record the icon's name on its frame, so it can be swapped and exported as that icon. Off for
   * artwork that has no name in a set, such as inline SVG.
   */
  identity?: boolean
  /** Fields of the icon's frame, such as its position or name. */
  overrides?: Partial<SceneNode>
}

function fillOf(paint: string, color: Color): Fill {
  const painted = paint === CURRENT_COLOR ? color : parseColor(paint)
  return { type: 'SOLID', color: painted, opacity: 1, visible: true }
}

/** Draws an icon's paths as vectors that fill its box, marked where the icon's color paints. */
function addPaths(
  graph: SceneGraph,
  frameId: string,
  { paths, width, height }: IconData,
  color: Color
) {
  for (const path of paths) {
    const vector = graph.createNode('VECTOR', frameId, {
      name: 'path',
      x: 0,
      y: 0,
      width,
      height,
      // Resizing the icon resizes its glyph, as the frame is the icon.
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      vectorNetwork: path.vectorNetwork,
      fills: path.fill ? [fillOf(path.fill, color)] : []
    })
    const changes = strokeChanges(path, color)
    const tint = PAINTS.filter((paint) => path[paint] === CURRENT_COLOR)
    if (tint.length > 0) changes.pluginData = withIconTint(vector, tint)
    if (path.stroke || tint.length > 0) graph.updateNode(vector.id, changes)
  }
}

function strokeChanges(path: IconPath, color: Color): Partial<SceneNode> {
  if (!path.stroke) return {}
  const paint = fillOf(path.stroke, color).color
  const stroke = createPathStroke(paint, path.strokeWidth, path.strokeCap, path.strokeJoin)
  return { strokes: [stroke], ...pathStrokeLineStyle(stroke) }
}

/**
 * An icon as a frame of vector paths that keeps the icon's name, so it can be swapped,
 * recolored, and exported as an icon rather than as anonymous paths.
 */
export function placeIcon(
  graph: SceneGraph,
  parentId: string,
  icon: IconData,
  { size, color, overrides = {}, identity = true }: PlaceIconOptions
): SceneNode {
  const name = `${icon.prefix}:${icon.name}`
  const { id } = graph.createNode('FRAME', parentId, {
    fills: [],
    width: size,
    height: size,
    name: identity ? iconLayerName(name) : icon.name,
    ...overrides
  })
  addPaths(graph, id, { ...icon, width: size, height: size }, color)
  const frame = identity ? recordIcon(graph, id, name) : graph.getNode(id)
  if (!frame) throw new Error(`The frame of the icon ${name} is gone`)
  return frame
}

/** Writes the icon `name` on its frame with a fingerprint of the paths it draws now. */
function recordIcon(graph: SceneGraph, frameId: string, name: string): SceneNode | undefined {
  const frame = graph.getNode(frameId)
  if (!frame) return undefined
  const pluginData = withIcon(frame, { name, glyph: iconGlyph(graph, frame) })
  graph.updateNode(frameId, { pluginData })
  return graph.getNode(frameId)
}

/**
 * Makes an icon plain artwork: its frame forgets the icon and its paths their tint, so it is
 * no longer swapped, recolored as one, or exported as `<Icon>`. The paths stay as drawn.
 */
export function detachIcon(graph: SceneGraph, frameId: string): void {
  const frame = graph.getNode(frameId)
  if (!frame || !readIcon(frame)) return
  graph.updateNode(frameId, { pluginData: withIcon(frame, null) })
  const tinted = graph.getChildren(frameId).filter((path) => readIconTint(path).length > 0)
  for (const path of tinted) graph.updateNode(path.id, { pluginData: withIconTint(path, []) })
}

/** The color an icon's tinted paths have, or null when none takes the icon's color. */
export function iconColor(graph: SceneGraph, frame: SceneNode): Color | null {
  for (const path of graph.getChildren(frame.id)) {
    const tint = readIconTint(path)
    const fill = tint.includes('fill') ? path.fills.at(0) : undefined
    const paint = fill ?? (tint.includes('stroke') ? path.strokes.at(0) : undefined)
    if (paint) return paint.color
  }
  return null
}

/** Sets the color of an icon's tinted paints; paths with colors of their own keep them. */
export function recolorIcon(graph: SceneGraph, frameId: string, color: Color): void {
  const inColor = <Paint extends Fill>(paint: Paint): Paint => ({ ...paint, color })
  for (const path of graph.getChildren(frameId)) {
    const tint = readIconTint(path)
    if (tint.length === 0) continue
    const changes: Partial<SceneNode> = {}
    if (tint.includes('fill')) changes.fills = path.fills.map(inColor)
    if (tint.includes('stroke')) changes.strokes = path.strokes.map(inColor)
    graph.updateNode(path.id, changes)
  }
}

/**
 * Draws another icon in an icon's frame, keeping its position and color, so the swap reads as
 * a change of glyph. `icon` is built square, at the frame's shorter side, and stretched to the
 * frame. Does nothing to a frame that is not an icon.
 */
export function swapIcon(graph: SceneGraph, frameId: string, icon: IconData): void {
  const frame = graph.getNode(frameId)
  const previous = frame && readIcon(frame)
  if (!previous) return
  const name = `${icon.prefix}:${icon.name}`
  const color = iconColor(graph, frame) ?? BLACK

  // A layer still named after its icon takes the new icon's name; a name someone gave stays.
  const named = isPlacedIconName(frame.name, previous.name) ? iconLayerName(name) : frame.name
  graph.updateNode(frameId, { name: named })
  for (const { id } of graph.getChildren(frameId)) graph.deleteNode(id)
  // The paths are scaled to the size the icon was built at; their boxes must match it.
  addPaths(graph, frameId, { ...icon, height: icon.width }, color)
  fitPaths(graph, frameId, icon.width)
  recordIcon(graph, frameId, name)
}

/**
 * Stretches paths drawn in a `size` square to their frame, as a resize would, so an icon that
 * was resized unevenly is swapped or reset at the shape it has rather than as a square.
 */
function fitPaths(graph: SceneGraph, frameId: string, size: number): void {
  const frame = graph.getNode(frameId)
  if (!frame || (frame.width === size && frame.height === size)) return
  for (const path of graph.getChildren(frameId)) {
    const box = scaledChildRect(path, { width: size, height: size }, frame)
    const drawn = createResizeSnapshot(path)
    const geometry = scaledGeometryChanges(drawn, path.width, path.height, box.width, box.height)
    graph.updateNode(path.id, { ...box, ...geometry })
  }
}
