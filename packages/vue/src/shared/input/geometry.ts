import { LAYER_HIT_PAD } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import {
  createSceneGeometry,
  rotationHandleLayout,
  selectionHandleRect,
  type SceneGeometry
} from '@kalka/core/geometry'
import type { SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { CORNER_POSITIONS, type CornerPosition } from '#vue/shared/corners'
import { rotateCursor } from '#vue/shared/input/cursors'
import type { HandlePosition } from '#vue/shared/input/types'

/** How far from a handle's middle, in screen pixels, the pointer still takes it. */
export const HANDLE_REACH = 6
/** How far inside a layer, in screen pixels, its edges resize it; outside, as far as a handle. */
const EDGE_REACH_INSIDE = 4
/** A layer thinner than this on screen has no edges to drag, so that it can still be moved. */
const MIN_EDGE_DISTANCE = 12
/** How far from a corner, beyond its handle, a drag rotates. */
export const ROTATE_REACH = 16

/** A pointer position: on the canvas element in pixels, and in the document's coordinates. */
export interface PointerCoords {
  sx: number
  sy: number
  cx: number
  cy: number
}

export function getPointerCoords(
  e: Pick<MouseEvent, 'clientX' | 'clientY'>,
  canvas: HTMLCanvasElement | null,
  editor: Editor
): PointerCoords {
  if (!canvas) return { sx: 0, sy: 0, cx: 0, cy: 0 }
  const { left, top } = canvas.getBoundingClientRect()
  const screen = { sx: e.clientX - left, sy: e.clientY - top }
  const point = editor.screenToCanvas(screen.sx, screen.sy)
  return { ...screen, cx: point.x, cy: point.y }
}

/** The geometry on screen now, with a rotation being dragged in it. */
export function liveGeometry(editor: Editor): SceneGeometry {
  return createSceneGeometry(editor.graph, editor.state.rotationPreview)
}

export function canvasToLocalPoint(cx: number, cy: number, scopeId: string, editor: Editor) {
  const scope = editor.graph.getNode(scopeId)
  const point = scope && liveGeometry(editor).toLocal(scope, { x: cx, y: cy })
  return { lx: point?.x ?? cx, ly: point?.y ?? cy }
}

/** The layer under a point: in the group or frame that is open, or on the page. */
export function hitTestInEditorScope(
  cx: number,
  cy: number,
  deep: boolean,
  editor: Editor
): SceneNode | null {
  const { graph, state } = editor
  const opened = state.enteredContainerId
  if (opened && !graph.getNode(opened)) state.enteredContainerId = null
  const scope = state.enteredContainerId ?? state.currentPageId
  // Hit testing is the graph's; CanvasKit may not have loaded. The offscreen renderer behind the
  // DOM scene keeps a zoom of 1, so the pad stays the same whether it has loaded or not.
  const pad = LAYER_HIT_PAD / (editor.renderer?.zoom ?? 1)
  if (deep) return graph.hitTestDeep({ x: cx, y: cy }, { scopeId: scope, pad, skipLocked: true })
  return graph.hitTestSelectable({ x: cx, y: cy }, state.selectedIds, { scopeId: scope, pad })
}

export function isInsideEditorContainerBounds(
  cx: number,
  cy: number,
  containerId: string,
  editor: Editor
): boolean {
  const container = editor.graph.getNode(containerId)
  if (!container) return false
  const { lx, ly } = canvasToLocalPoint(cx, cy, containerId, editor)
  return lx >= 0 && ly >= 0 && lx <= container.width && ly <= container.height
}

/** The way each handle resizes along, in the layer's own axes; a corner's goes to the middle. */
const RESIZES_ALONG: Record<HandlePosition, Vector> = {
  nw: { x: 1, y: 1 },
  n: { x: 0, y: 1 },
  ne: { x: -1, y: 1 },
  e: { x: 1, y: 0 },
  se: { x: -1, y: -1 },
  s: { x: 0, y: -1 },
  sw: { x: 1, y: -1 },
  w: { x: -1, y: 0 }
}
/** In the order they are tested: the first of two handles that overlap wins. */
const HANDLES = Object.keys(RESIZES_ALONG) as HandlePosition[]

function degrees({ x, y }: Vector): number {
  return (Math.atan2(y, x) * 180) / Math.PI
}

function isWithin(radius: number, a: Vector, b: Vector): boolean {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= radius ** 2
}

/** A resize handle, and the angle its cursor turns to on the canvas. */
export interface ResizeHandle {
  handle: HandlePosition
  rotation: number
}

function resizeHandle(
  handle: HandlePosition,
  node: SceneNode,
  geometry: SceneGeometry
): ResizeHandle {
  const angle = degrees(geometry.direction(node, RESIZES_ALONG[handle]))
  return { handle, rotation: (angle + 360) % 360 }
}

/** The resize handle at a point. */
export function resizeHandleAt(
  at: Vector,
  node: SceneNode,
  geometry: SceneGeometry,
  zoom: number
): ResizeHandle | null {
  const points = geometry.handles(node, selectionHandleRect(node))
  const handle = HANDLES.find((position) => isWithin(HANDLE_REACH / zoom, at, points[position]))
  return handle ? resizeHandle(handle, node, geometry) : null
}

/** The edge of a layer at a point, away from its handles, which resizes it as in Figma. */
export function resizeEdgeAt(
  at: Vector,
  node: SceneNode,
  geometry: SceneGeometry,
  zoom: number
): ResizeHandle | null {
  const point = geometry.toLocal(node, at)
  if (!point) return null
  const { x, y, width, height } = selectionHandleRect(node)
  const [left, top] = [point.x - x, point.y - y]
  const [right, bottom] = [width - left, height - top]
  const isOn = (inside: number, size: number) =>
    size * zoom >= MIN_EDGE_DISTANCE &&
    inside * zoom >= -HANDLE_REACH &&
    inside * zoom <= Math.min(EDGE_REACH_INSIDE, (size * zoom) / 4)

  let edge: HandlePosition | null = null
  if (left >= 0 && right >= 0) {
    if (isOn(top, height)) edge = 'n'
    else if (isOn(bottom, height)) edge = 's'
  }
  if (!edge && top >= 0 && bottom >= 0) {
    if (isOn(left, width)) edge = 'w'
    else if (isOn(right, width)) edge = 'e'
  }
  return edge && resizeHandle(edge, node, geometry)
}

/** Whether a point is on the handle above the layer, which turns it. */
export function isOnRotationHandle(
  at: Vector,
  node: SceneNode,
  geometry: SceneGeometry,
  zoom: number
): boolean {
  const { handle } = rotationHandleLayout(node, geometry, zoom)
  return isWithin(HANDLE_REACH / zoom, at, geometry.toWorld(node, handle))
}

/** The corner a point rotates the layer from: near it, past its resize handle, and outside. */
export function rotatingCornerAt(
  at: Vector,
  node: SceneNode,
  geometry: SceneGeometry,
  zoom: number
): CornerPosition | null {
  const pointer = geometry.toLocal(node, at)
  if (!pointer) return null
  const points = geometry.handles(node, selectionHandleRect(node))
  const turnsFrom = (position: CornerPosition) => {
    const corner = geometry.toLocal(node, points[position])
    if (!corner) return false
    const away = { x: pointer.x - corner.x, y: pointer.y - corner.y }
    const distance = Math.hypot(away.x, away.y) * zoom
    const inward = RESIZES_ALONG[position]
    return (
      distance > HANDLE_REACH &&
      distance <= ROTATE_REACH &&
      away.x * inward.x < 0 &&
      away.y * inward.y < 0
    )
  }
  return CORNER_POSITIONS.find(turnsFrom) ?? null
}

export function cornerRotationCursor(
  corner: CornerPosition,
  node: SceneNode,
  geometry: SceneGeometry
): string {
  const { x, y } = RESIZES_ALONG[corner]
  return rotateCursor(degrees(geometry.direction(node, { x: -x, y: -y })) + 135)
}
