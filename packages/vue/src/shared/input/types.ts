import type { Editor, MoveOriginal, ScaleSession, SmartGrid } from '@kalka/core/editor'
import type {
  CSSDeclarations,
  DerivedTextGlyph,
  Effect,
  GeometryPath,
  PrototypeReaction,
  SceneNode,
  Stroke,
  StrokeWidthPoint,
  TextPathData,
  VectorNetwork
} from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'
import type { ResizeSnapshot } from '@kalka/scene-graph/resize'

import type { AutoLayoutValueField } from '#vue/shared/input/auto-layout-hover'

export type HandlePosition = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export type CornerPosition = 'nw' | 'ne' | 'se' | 'sw'

export type CornerKey =
  | 'topLeftRadius'
  | 'topRightRadius'
  | 'bottomRightRadius'
  | 'bottomLeftRadius'

export type CornerRadii = Pick<SceneNode, CornerKey | 'cornerRadius' | 'independentCorners'>

/** A padding or the gap of an auto layout frame dragged on the canvas, as Figma's handles are. */
export interface DragAutoLayoutValue {
  type: 'auto-layout-value'
  nodeId: string
  /** The fields the drag sets: one padding, a pair with Option/Alt, or the gap. */
  fields: readonly AutoLayoutValueField[]
  /** The hover the drag keeps drawn, with its value. */
  hover: NonNullable<Editor['state']['autoLayoutHover']>
  /** The canvas axis that changes the value, and which way grows it. */
  axis: 'x' | 'y'
  direction: 1 | -1
  start: number
  startValue: number
  original: Partial<Pick<SceneNode, AutoLayoutValueField>>
}

interface SmartSelectionDragBase {
  /** The selection as it stood at the press. */
  grid: SmartGrid
  /** The press on the page. */
  start: Vector
  /** The layers' positions in their parents at the press, for undo and Escape. */
  original: Map<string, Vector>
}

/** A gap of Figma's smart selection dragged: every gap along its axis takes the new spacing. */
export interface DragSmartGap extends SmartSelectionDragBase {
  type: 'smart-gap'
  axis: 'x' | 'y'
  startGap: number
  /** The spacing the drag has set. */
  gap: number
}

/** A layer of a smart selection dragged by its centre to another place among the others. */
export interface DragSmartReorder extends SmartSelectionDragBase {
  type: 'smart-reorder'
  nodeId: string
  /** The slot it lands in, or -1 before the pointer moves. */
  slot: number
}

export type DragSmartSelection = DragSmartGap | DragSmartReorder

/** A corner radius handle being dragged. */
export interface DragCornerRadius {
  type: 'corner-radius'
  nodeId: string
  corner: CornerPosition
  /** Option/Alt at the press: only this corner changes. */
  single: boolean
  /** How far into the layer the handle sat at the press. */
  startDepth: number
  startRadius: number
  original: CornerRadii
}

/** A gradient handle dragged on the canvas while its picker is open. */
export interface DragGradientHandle {
  type: 'gradient-handle'
  nodeId: string
  paint: 'fills' | 'strokes'
  index: number
  handle: 'start' | 'end' | 'width' | number
  /** The layer's paints at the press. */
  original: Pick<SceneNode, 'fills' | 'strokes'>
}

export interface DragBlurHandle {
  type: 'blur-handle'
  nodeId: string
  /** The blur's index in the layer's effects. */
  index: number
  handle: 'start' | 'end'
  /** The layer's effects at the press. */
  original: Effect[]
}

export interface DragDraw {
  type: 'draw'
  /** Start point in the parent's axes. */
  startX: number
  startY: number
  /** Maps a canvas point into the parent's axes. */
  toLocal: (x: number, y: number) => Vector
  /** A line is drawn by its length and angle, as in Figma, not as a box. */
  line?: boolean
  /** Lands a coordinate on the pixel grid while Snap to pixel grid is on. */
  snap: (value: number) => number
  /** Lands the edges a drag moves on nearby layers, guides and the grid, as resizing does. */
  snapEdges: (rect: Rect, handle: HandlePosition, disable: boolean) => Rect
  nodeId: string
  update: (changes: Partial<SceneNode>) => void
  commit: () => void
  cancel: () => void
}

export interface DragMove {
  type: 'move'
  startX: number
  startY: number
  currentX: number
  currentY: number
  appliedDx: number
  appliedDy: number
  startScreenX: number
  startScreenY: number
  dragStarted: boolean
  originals: Map<string, MoveOriginal>
  duplicated?: boolean
  duplicatedPreviousSelection?: Set<string>
  autoLayoutParentId?: string
  brokeFromAutoLayout?: boolean
  /** Space is held: layers keep their parents wherever they are dropped. */
  keepParents?: boolean
  /** Control is held: auto layout frames take the layers as absolute-positioned children. */
  ignoreAutoLayout?: boolean
  /** Selected instead if the press ends as a click without dragging. */
  selectOnClick?: string
  /** Where Control drops layers among an auto layout frame's children. */
  absoluteInsertIndex?: number
}

export interface DragPan {
  type: 'pan'
  startScreenX: number
  startScreenY: number
  startPanX: number
  startPanY: number
}

export interface DragResize {
  type: 'resize'
  handle: HandlePosition
  startX: number
  startY: number
  origRect: Rect
  nodeId: string
  origVectorNetwork: VectorNetwork | null
  origFillGeometry: GeometryPath[]
  /** Path-text OUTSIDE outlines / vector stroke blobs — must scale with the node. */
  origStrokeGeometry: GeometryPath[]
  origDerivedTextGlyphs: DerivedTextGlyph[] | null
  origStrokes: Stroke[]
  origTextPathData: TextPathData | null
  origTextPathBox: Rect | null
  /** The layer's CSS before the resize, which the resize may let give way. */
  origStyle: CSSDeclarations
  origChildren: Map<string, ResizeSnapshot> | null
  appliedRect?: Rect
}

export interface DragMarquee {
  type: 'marquee'
  startX: number
  startY: number
  /** The open frame or section the marquee started in, whose layers it selects. */
  containerId?: string
  /** The layer a click without a drag selects: the frame a Cmd-press landed in. */
  selectOnClick?: string
}

export interface DragRotate {
  type: 'rotate'
  nodeId: string
  centerX: number
  centerY: number
  startAngle: number
  origRotation: number
  rotationDirection: 1 | -1
}

/** A handle dragged with the Scale tool (K): the selection scales about the opposite handle. */
export interface DragScale {
  type: 'scale'
  session: ScaleSession
  /** The opposite handle, which stays put, and the grabbed one, on the page. */
  anchor: Vector
  handle: Vector
}

/** A drag across the Shape builder's regions: those it crossed are merged, or removed with Alt. */
export interface DragShapeBuilder {
  type: 'shape-builder'
  picked: number[]
  remove: boolean
}

/**
 * A width point dragged with the Variable width tool: its width on both sides, one side, or its
 * place along the path. `original` is the profile before the press, for undo and Escape.
 */
export interface DragWidth {
  type: 'width'
  nodeId: string
  index: number
  line: number
  mode: 'both' | 'left' | 'right' | 'move'
  original: StrokeWidthPoint[]
}

/** A freehand stroke the pencil is drawing; the points live in the editor state. */
export interface DragPencil {
  type: 'pencil'
}

export interface DragPen {
  type: 'pen-drag'
  /** Where the point was put down, which its handles are pulled from. */
  startX: number
  startY: number
  /** The keys held: both handles mirrored, kept in line, or one moved alone. */
  pulls: 'mirrored' | 'aligned' | 'alone'
  /** The handle on the other side as it was when a key first kept it. */
  keptHandle: Vector | null
  /** While Space moves the point itself: the pointer and the point when it went down. */
  carried: { pointer: Vector; point: Vector } | null
}

/** Text being selected from where the caret was put down. */
export interface DragTextSelect {
  type: 'text-select'
}

export interface DragEditNode {
  type: 'edit-node'
  startX: number
  startY: number
  origPositions: Map<number, Vector>
}

export interface DragEditHandle {
  type: 'edit-handle'
  segmentIndex: number
  tangentField: 'tangentStart' | 'tangentEnd'
  vertexIndex: number
  startX: number
  startY: number
  initialTangent: Vector | null
}

export interface DragBendHandle {
  type: 'bend-handle'
  vertexIndex: number
  startX: number
  startY: number
  lockedMode: 'symmetric' | 'independent' | null
  dragSamples: Vector[]
  /** The handle the drag pulls, once its first moves showed which. */
  target: { segmentIndex: number; tangentField: 'tangentStart' | 'tangentEnd' } | null
}

/** A ruler guide being placed: a new one off a ruler, or one already on the canvas. */
export interface DragGuide {
  type: 'guide'
  axis: 'x' | 'y'
  /** The page or frame it lands in, and where, in the owner's own axes. */
  ownerId: string
  position: number
  /** The pointer on the canvas element: at the press, and now. */
  pressed: Vector
  pointer: Vector
  /** The pointer went far enough to be a drag. */
  moved: boolean
  /** The guide that was pressed, where it was then; a copy of it is dragged with Alt. */
  source: { ownerId: string; guideId: string } | null
  duplicate: boolean
}

/** A prototype connection dragged out of the selected layer's handle. */
export interface DragPrototypeLink {
  type: 'prototype-link'
  sourceId: string
}

/** Where a manual overlay of the selected layer opens, dragged on the canvas. */
export interface DragPrototypeOverlay {
  type: 'prototype-overlay'
  sourceId: string
  /** The Open overlay action: its interaction's index and its own. */
  reaction: number
  action: number
  /** The pointer where the drag started, in canvas coordinates. */
  startX: number
  startY: number
  /** The overlay's offset from the layer when the drag started, and where it is now. */
  origin: Vector
  offset: Vector | null
  before: PrototypeReaction[]
}

export type DragState =
  | DragDraw
  | DragMove
  | DragPan
  | DragResize
  | DragMarquee
  | DragRotate
  | DragPen
  | DragPencil
  | DragScale
  | DragShapeBuilder
  | DragWidth
  | DragTextSelect
  | DragEditNode
  | DragEditHandle
  | DragBendHandle
  | DragGuide
  | DragCornerRadius
  | DragGradientHandle
  | DragBlurHandle
  | DragAutoLayoutValue
  | DragSmartGap
  | DragSmartReorder
  | DragPrototypeLink
  | DragPrototypeOverlay
