import { clamp } from 'es-toolkit/math'

import { frameLabelPlacement, labelScreenMatrix, type RenderOverlays } from '@kalka/core/canvas'
import { ROTATION_HANDLE_DISTANCE, SELECTION_COLOR } from '@kalka/core/constants'
import {
  createSceneGeometry,
  rotationHandleLayout,
  selectionPath,
  viewportMatrix
} from '@kalka/core/geometry'
import { slantedCorners, slotPropertyId, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { computeBounds } from '@kalka/scene-graph/geometry'
import Matrix from '@kalka/scene-graph/matrix'
import type { Color, Rect, Vector } from '@kalka/scene-graph/primitives'

import {
  box,
  line,
  lineAt,
  nodeBox,
  nodesOf,
  onNodes,
  pointIn,
  screenPoint,
  screenRect,
  type Placing
} from '#vue/canvas/svg-overlay/draw'
import { COMPONENT_PURPLE, CONTEXT_ALPHA, READOUT, SLOT_PINK } from '#vue/canvas/svg-overlay/look'
import {
  css,
  WHITE,
  type MeasureText,
  type OverlayShape,
  type Paint
} from '#vue/canvas/svg-overlay/shapes'

import { textPathSelectionShapes } from './text-path'

const SNAP_PINK: Color = { r: 1, g: 0, b: 0.56, a: 1 }
/** Half the side of a resize handle. */
const HANDLE_REACH = 3
/** Space between a selection and the pill of its size. */
const READOUT_GAP = 6
const MARQUEE_TINT = 0.08
/** Strength of dashed frames. */
const DASHED_ALPHA = 0.6
const PARENT_DASH = 4
/** The outline of the frame that takes what is being dragged. */
const DROP_TARGET = { alpha: 0.8, width: 2 }
/** The bar where a dragged layer lands in auto layout. */
const INSERTION_WIDTH = 2
/** Sections are large and mostly empty, so their hover outline is thicker than others. */
const HOVERED_SECTION_WIDTH = 2

export interface OverlayContext extends Placing {
  overlays: RenderOverlays
  selectedIds: ReadonlySet<string>
  measureText: MeasureText
  /** The pane's size in screen pixels, for overlays laid out against its edges. */
  viewportSize?: { width: number; height: number }
  /** The page's color, which canvas labels contrast with. */
  pageColor?: Color
}

const COMPONENT_TYPES: ReadonlySet<string> = new Set(['COMPONENT', 'COMPONENT_SET', 'INSTANCE'])
const FRAME_DASH = [4, 4] as const

/** A component, a set of them, or an instance of one. */
export function isComponentLike({ type }: SceneNode): boolean {
  return COMPONENT_TYPES.has(type)
}

/** Whether a component, set or instance holds the layer, or is it; a slot's content is its own. */
function belongsToComponent(node: SceneNode, graph: SceneGraph): boolean {
  const owner = graph.closest(
    node.id,
    (layer) => isComponentLike(layer) || slotPropertyId(layer) !== undefined
  )
  return owner !== undefined && !slotPropertyId(owner)
}

/** Pink for slots, purple for components and what they hold, blue otherwise, as in Figma. */
export function outlineColor(node: SceneNode, graph: SceneGraph): Color {
  if (slotPropertyId(node)) return SLOT_PINK
  return belongsToComponent(node, graph) ? COMPONENT_PURPLE : SELECTION_COLOR
}

/** A layer's corner radii, clockwise from the top left, as far as its size lets them go. */
function cornerRadii(node: SceneNode): [number, number, number, number] {
  const limit = Math.max(0, Math.min(node.width, node.height) / 2)
  const fit = (radius: number) => clamp(radius, 0, limit)
  if (!node.independentCorners) {
    const all = fit(node.cornerRadius)
    return [all, all, all, all]
  }
  return [
    fit(node.topLeftRadius),
    fit(node.topRightRadius),
    fit(node.bottomRightRadius),
    fit(node.bottomLeftRadius)
  ]
}

/** What a layer draws, slanted as an SVG slants it, in its own coordinates. */
function slanted(node: SceneNode, paint: Paint): OverlayShape {
  return { type: 'polygon', points: slantedCorners(node).flatMap(({ x, y }) => [x, y]), ...paint }
}

/** The outline of a layer's shape in its own coordinates. */
export function nodeShape(node: SceneNode, paint: Paint): OverlayShape {
  if (node.slant) return slanted(node, paint)
  const { type, width, height } = node
  if (type === 'LINE') return line({ x: 0, y: 0 }, { x: width, y: height }, paint)
  if (type === 'ELLIPSE') {
    const [rx, ry] = [width / 2, height / 2]
    return { type: 'ellipse', cx: rx, cy: ry, rx, ry, ...paint }
  }
  const radii = cornerRadii(node)
  if (!radii.some((radius) => radius > 0)) return nodeBox(node, paint)
  const [topLeft, topRight, bottomRight, bottomLeft] = radii
  const turn = (radius: number, x: number, y: number) =>
    radius > 0 ? `A${radius} ${radius} 0 0 1 ${x} ${y}` : ''
  const d = [
    `M${topLeft} 0H${width - topRight}${turn(topRight, width, topRight)}`,
    `V${height - bottomRight}${turn(bottomRight, width - bottomRight, height)}`,
    `H${bottomLeft}${turn(bottomLeft, 0, height - bottomLeft)}`,
    `V${topLeft}${turn(topLeft, topLeft, 0)}Z`
  ].join('')
  return { type: 'path', d, ...paint }
}

export function hoverLayer(
  context: OverlayContext,
  hoveredNodeId: string | null | undefined
): OverlayShape[] {
  return onNodes(context, nodesOf(context.graph, [hoveredNodeId]), (node) => [
    nodeShape(node, {
      stroke: css(outlineColor(node, context.graph)),
      strokeWidth: node.type === 'SECTION' ? HOVERED_SECTION_WIDTH : 1
    })
  ])
}

/** The box of the one layer the pointer works in or over, when there is one. */
function markedBox(
  context: OverlayContext,
  id: string | null | undefined,
  paint: Paint
): OverlayShape[] {
  return onNodes(context, nodesOf(context.graph, [id]), (node) => [nodeBox(node, paint)])
}

export function enteredContainerLayer(context: OverlayContext): OverlayShape[] {
  const stroke = css(SELECTION_COLOR, DASHED_ALPHA)
  return markedBox(context, context.overlays.enteredContainerId, {
    stroke,
    strokeWidth: 1,
    dash: FRAME_DASH
  })
}

export function dropTargetLayer(context: OverlayContext): OverlayShape[] {
  const stroke = css(SELECTION_COLOR, DROP_TARGET.alpha)
  return markedBox(context, context.overlays.dropTargetId, {
    stroke,
    strokeWidth: DROP_TARGET.width
  })
}

// ------------------------------------------------------------------ selection

/** Where the eight resize handles sit on a box, as fractions of it. */
const CORNERS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1]
] as const
const SIDES = [
  [0.5, 0],
  [0.5, 1],
  [0, 0.5],
  [1, 0.5]
] as const

/** A handle: a white square outlined in the selection's color. */
function handle({ x, y }: Vector, half: number, stroke: string): OverlayShape {
  const size = half * 2
  return box(
    { x: x - half, y: y - half, width: size, height: size },
    {
      fill: WHITE,
      stroke,
      strokeWidth: 1
    }
  )
}

/**
 * What a selection is resized and turned by: a handle on each corner and side of its box, and one
 * at the end of a stalk. `half` is half a handle's size, in the units the box is in.
 */
function transformHandles(
  frame: Rect,
  stalk: { edge: Vector; handle: Vector },
  half: number,
  stroke: string
): OverlayShape[] {
  const on = ([across, down]: readonly [number, number]) => pointIn(frame, across, down)
  return [
    line(stalk.edge, stalk.handle, { stroke, strokeWidth: 1 }),
    ...[...CORNERS.map(on), stalk.handle, ...SIDES.map(on)].map((at) => handle(at, half, stroke))
  ]
}

/** The selection's size in a pill hung under a point. */
function sizePill(
  { measureText }: OverlayContext,
  size: Pick<Rect, 'width' | 'height'>,
  { x, y }: Vector,
  color: Color
): OverlayShape[] {
  const text = `${Math.round(size.width)} × ${Math.round(size.height)}`
  const width = measureText(text, READOUT.fontSize) + READOUT.padding * 2
  const pill = { x: x - width / 2, y: y + READOUT_GAP, width, height: READOUT.height }
  return [
    box(pill, { rx: READOUT.radius, fill: css(color) }),
    {
      type: 'text',
      x: pill.x + READOUT.padding,
      y: pill.y + READOUT.baseline,
      text,
      fill: WHITE,
      fontSize: READOUT.fontSize
    }
  ]
}

/** One layer's selection, drawn in the layer's own axes so it turns with it. */
function oneSelected(context: OverlayContext, node: SceneNode): OverlayShape[] {
  const { graph, view, overlays } = context
  const color = outlineColor(node, graph)
  const stroke = css(color)
  const half = HANDLE_REACH / view.zoom
  // Text set on a path is framed by the box its lettering fits, under its curve and band.
  const curve = selectionPath(node)
  const frame = curve?.box ?? { x: 0, y: 0, width: node.width, height: node.height }
  // The handles pull a box that a slanted layer does not fill either.
  const outline =
    curve || node.slant
      ? box(frame, { stroke: css(color, DASHED_ALPHA), strokeWidth: 1, dash: FRAME_DASH })
      : box(frame, { stroke, strokeWidth: 1 })
  const shape = node.slant ? [slanted(node, { stroke, strokeWidth: 1 })] : []
  const lettering = curve
    ? textPathSelectionShapes(node, curve, {
        color,
        half,
        handle: (x, y) => handle({ x, y }, half, stroke)
      })
    : []
  const geometry = createSceneGeometry(
    graph,
    overlays.rotationPreview ?? { nodeId: node.id, angle: node.rotation }
  )
  const stalk = rotationHandleLayout(node, geometry, view.zoom, frame)
  const underneath = frameLabelPlacement(node, graph, overlays.rotationPreview, { x: 0.5, y: 1 })
  return [
    {
      type: 'group',
      matrix: Matrix.multiply(viewportMatrix(view), geometry.worldMatrix(node)),
      children: [...lettering, outline, ...shape, ...transformHandles(frame, stalk, half, stroke)]
    },
    {
      type: 'group',
      matrix: labelScreenMatrix(underneath, view),
      children: sizePill(context, node, { x: 0, y: 0 }, color)
    }
  ]
}

/** Several layers' selection: each one outlined, and the upright box around them all. */
function severalSelected(context: OverlayContext, nodes: SceneNode[]): OverlayShape[] {
  const { graph, view, overlays } = context
  const geometry = createSceneGeometry(graph, overlays.rotationPreview)
  const bounds = computeBounds(nodes.map(geometry.bounds))
  const frame = screenRect(view, bounds)
  const top = pointIn(frame, 0.5, 0)
  const stalk = { edge: top, handle: { x: top.x, y: top.y - ROTATION_HANDLE_DISTANCE } }
  const areComponents = nodes.every((node) => belongsToComponent(node, graph))
  return [
    ...onNodes(context, nodes, (node) => [
      (node.slant ? slanted : nodeBox)(node, {
        stroke: css(outlineColor(node, graph)),
        strokeWidth: 1
      })
    ]),
    box(frame, { stroke: css(SELECTION_COLOR, DASHED_ALPHA), strokeWidth: 1 }),
    ...transformHandles(frame, stalk, HANDLE_REACH, css(SELECTION_COLOR)),
    ...sizePill(
      context,
      bounds,
      pointIn(frame, 0.5, 1),
      areComponents ? COMPONENT_PURPLE : SELECTION_COLOR
    )
  ]
}

/** The nested frames that hold the selection, outlined with dashes to show where it sits. */
function holdingFrames(context: OverlayContext): OverlayShape[] {
  const { graph, selectedIds } = context
  const frames = new Set<SceneNode>()
  for (const { parentId } of nodesOf(graph, selectedIds)) {
    for (const frame of nodesOf(graph, [parentId])) {
      if (selectedIds.has(frame.id) || slotPropertyId(frame) || frame.type === 'CANVAS') continue
      // A frame straight on the page shows its name instead.
      if (nodesOf(graph, [frame.parentId]).some(({ type }) => type !== 'CANVAS')) frames.add(frame)
    }
  }
  const paint: Paint = {
    stroke: css(SELECTION_COLOR, CONTEXT_ALPHA),
    strokeWidth: 1,
    dash: [PARENT_DASH, PARENT_DASH]
  }
  return onNodes(context, frames, (frame) => [nodeBox(frame, paint)])
}

export function selectionLayer(context: OverlayContext): OverlayShape[] {
  const { graph, selectedIds, overlays } = context
  if (selectedIds.size === 0) return []
  const shapes = holdingFrames(context)
  // A path open for editing shows its points instead of its box.
  const editedId = overlays.nodeEditState?.nodeId
  const nodes = nodesOf(graph, selectedIds).filter(({ id }) => id !== editedId)
  const first = nodes.at(0)
  if (!first) return shapes
  if (selectedIds.size > 1) return [...shapes, ...severalSelected(context, nodes)]
  // Text being edited shows its caret instead, unless a path bends it.
  const isTyped = overlays.editingTextId === first.id && first.textPathData === null
  return isTyped ? shapes : [...shapes, ...oneSelected(context, first)]
}

// ------------------------------------------------------------------ feedback

export function marqueeLayer({ overlays, view }: OverlayContext): OverlayShape[] {
  const { marquee } = overlays
  if (!marquee || marquee.width <= 0 || marquee.height <= 0) return []
  const fill = css(SELECTION_COLOR, MARQUEE_TINT)
  return [box(screenRect(view, marquee), { fill, stroke: css(SELECTION_COLOR), strokeWidth: 1 })]
}

export function snapGuidesLayer({ overlays, view }: OverlayContext): OverlayShape[] {
  const paint: Paint = { stroke: css(SNAP_PINK, 1), strokeWidth: 1 }
  return (overlays.snapGuides ?? []).map(({ axis, position, from, to }) => {
    const onX = axis === 'x'
    const start = screenPoint(view, onX ? { x: position, y: from } : { x: from, y: position })
    const length = (to - from) * view.zoom
    return onX
      ? lineAt('x', start.x, [start.y, start.y + length], paint)
      : lineAt('y', start.y, [start.x, start.x + length], paint)
  })
}

/** Where a layer dragged over an auto layout frame lands between its children. */
export function insertIndicatorLayer({ overlays, view }: OverlayContext): OverlayShape[] {
  const indicator = overlays.layoutInsertIndicator
  if (!indicator) return []
  const { x, y } = screenPoint(view, indicator)
  const length = indicator.length * view.zoom
  const paint: Paint = { stroke: css(SELECTION_COLOR), strokeWidth: INSERTION_WIDTH }
  return [
    indicator.direction === 'HORIZONTAL'
      ? lineAt('y', y, [x, x + length], paint)
      : lineAt('x', x, [y, y + length], paint)
  ]
}
