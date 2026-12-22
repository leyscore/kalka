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

/** What an icon's SVG says to paint with the color it is given. */
const CURRENT_COLOR = 'currentColor'

const PAINTS = ['fill', 'stroke'] as const satisfies readonly IconPaint[]

export interface PlaceIconOptions {
  size: number
  /** The color for the paths that don't have one of their own. */
  color: Color
  /** Whether it is an icon of a set, by its name; an SVG drawn by hand is not. */
  identity?: boolean
  /** What else to set on the frame, such as where it is. */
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
 * Draws an icon: a frame with a vector for each path. The frame remembers which icon it is, which
 * swapping it, changing its color and exporting it as one go by.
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

/** Turns an icon into ordinary vectors in a frame, which look the same. */
export function detachIcon(graph: SceneGraph, frameId: string): void {
  const frame = graph.getNode(frameId)
  if (!frame || !readIcon(frame)) return
  graph.updateNode(frameId, { pluginData: withIcon(frame, null) })
  const tinted = graph.getChildren(frameId).filter((path) => readIconTint(path).length > 0)
  for (const path of tinted) graph.updateNode(path.id, { pluginData: withIconTint(path, []) })
}

/** The color given to an icon; null when all its paths have colors of their own. */
export function iconColor(graph: SceneGraph, frame: SceneNode): Color | null {
  for (const path of graph.getChildren(frame.id)) {
    const tint = readIconTint(path)
    const fill = tint.includes('fill') ? path.fills.at(0) : undefined
    const paint = fill ?? (tint.includes('stroke') ? path.strokes.at(0) : undefined)
    if (paint) return paint.color
  }
  return null
}

/** Gives an icon a color, but for the paths that have one of their own. */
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
 * Shows another icon in place of one, in its color and its frame. `icon` comes in a square as
 * wide as the shorter side of the frame.
 */
export function swapIcon(graph: SceneGraph, frameId: string, icon: IconData): void {
  const frame = graph.getNode(frameId)
  const previous = frame && readIcon(frame)
  if (!previous) return
  const name = `${icon.prefix}:${icon.name}`
  const color = iconColor(graph, frame) ?? BLACK

  // The layer is renamed too, unless someone named it.
  const named = isPlacedIconName(frame.name, previous.name) ? iconLayerName(name) : frame.name
  graph.updateNode(frameId, { name: named })
  for (const { id } of graph.getChildren(frameId)) graph.deleteNode(id)
  addPaths(graph, frameId, { ...icon, height: icon.width }, color)
  fitPaths(graph, frameId, icon.width)
  recordIcon(graph, frameId, name)
}

/** Stretches paths drawn in a square to their frame, which a resize can have left oblong. */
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
