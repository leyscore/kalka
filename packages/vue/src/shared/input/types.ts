import type {
  Editor,
  MoveOriginal,
  PageTableEdit,
  ScaleSession,
  SmartGrid
} from '@kalka/core/editor'
import type {
  Effect,
  PrototypeReaction,
  SceneNode,
  StrokeWidthPoint,
  WrittenHTML
} from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'
import type { ResizeSnapshot } from '@kalka/scene-graph/resize'

import type { CornerPosition, CornerRadii } from '#vue/shared/corners'
import type { AutoLayoutValueField } from '#vue/shared/input/auto-layout-hover'

export type HandlePosition = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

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

/** A layer being drawn, already in the document and sized by the drag. */
export interface DragDraw {
  type: 'draw'
  nodeId: string
  /** The corner, or the end of a line, that stays put, in the parent's axes. */
  start: Vector
  /** Set for line layers, whose drag gives a length and a rotation. */
  line?: boolean
  /** Undoes the parent's position, rotation and flip. */
  toLocal: (x: number, y: number) => Vector
  /** Rounds when pixel snapping is on; returns the value unchanged otherwise. */
  snap: (value: number) => number
  /** Lands the edges a drag moves on nearby layers, guides and the grid, as resizing does. */
  snapEdges: (rect: Rect, handle: HandlePosition, disable: boolean) => Rect
  update: (changes: Partial<SceneNode>) => void
  /** Ends the drawing, kept as one undo step or taken back. */
  commit: () => void
  cancel: () => void
}

/** The selected layers being moved, or copies of them. */
export interface DragMove {
  type: 'move'
  /** The layers as they were at the press, by id. */
  originals: Map<string, MoveOriginal>
  /** The press on the page, and the pointer there now. */
  start: Vector
  pointer: Vector
  /** The press on the screen, which tells a drag from a click at any zoom. */
  pressed: Vector
  /** The pointer went far enough to be a drag. */
  dragging: boolean
  /** How far the layers are shown from where they were, snapping included. */
  offset: Vector
  /**
   * All the page shows but locked layers moves together, so the canvas carries it as one until the
   * drop: the locked layers it leaves behind, or false when each layer is shown moving.
   */
  carries?: ReadonlySet<string> | false
  /** The selection that copies were made of, when Option made copies. */
  copiedFrom?: ReadonlySet<string>
  /** The auto layout frame the layer is reordered in, until it is dragged out of it. */
  flowId?: string
  /** Follows the Space key, and stops any change of parent. */
  keepParents?: boolean
  /** Follows Control over an auto layout frame: the layers become absolute there. */
  ignoreAutoLayout?: boolean
  /** Index the layers would take in that frame. */
  absoluteInsertIndex?: number
  /** Layer to select on release, provided the pointer never moved far enough to drag. */
  selectOnClick?: string
}

/** The canvas itself being moved, by the hand tool, the middle button or a finger. */
export interface DragPan {
  type: 'pan'
  /** The pan that would put the canvas's origin under the pointer's own origin. */
  origin: Vector
}

/** A resize handle of a layer being dragged. */
export interface DragResize {
  type: 'resize'
  nodeId: string
  handle: HandlePosition
  start: Vector
  /** The layer at the press: its box, its CSS and what it draws, which stretches with the box. */
  before: ResizeSnapshot
  /** The layers inside it at the press, which their constraints place; null when it has none. */
  inside: Map<string, ResizeSnapshot> | null
  /** The layers inside that the drag has placed so far, rather than the page they are in. */
  placed?: Set<string>
  /** For a cell of a table, how the drag resizes it and the code its page had at the press. */
  cell?: { edit: PageTableEdit; page: WrittenHTML }
}

/** A selection rectangle being drawn over empty canvas. */
export interface DragMarquee {
  type: 'marquee'
  start: Vector
  /** Limits the marquee to this container's children, when it began inside one. */
  containerId?: string
  /** The layer a click without a drag selects: the frame a Cmd-press landed in. */
  selectOnClick?: string
}

/** A layer turned about its middle. */
export interface DragRotate {
  type: 'rotate'
  nodeId: string
  center: Vector
  /** The angle the pointer was at from the middle, and the layer's own rotation, at the press. */
  pointerAngle: number
  rotation: number
  /** -1 in a mirrored parent, where the layer turns against the pointer. */
  direction: 1 | -1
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

/** A press of the Pen tool: the point is down, and dragging pulls its handles out. */
export interface DragPen {
  type: 'pen-drag'
  /** Where the point was put down, which its handles are pulled from. */
  start: Vector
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

/** Points of a path being moved together. */
export interface DragEditNode {
  type: 'edit-node'
  start: Vector
  /** Where the points were at the press, by their index in the path. */
  points: ReadonlyMap<number, Vector>
}

/** A selection box drawn around points of the path being edited. */
export interface DragPathMarquee {
  type: 'path-marquee'
  /** The layer whose path was open at the press. */
  nodeId: string
  start: Vector
  /** The points and handles selected at the press, for Shift and Escape. */
  points: ReadonlySet<number>
  handles: ReadonlySet<number>
  /** Shift at the press: the box adds to the selected points. */
  adds: boolean
  /** The pointer went far enough to be a drag. */
  dragging: boolean
}

/** A Bézier handle of a path: an end of one of its segments. */
interface PathHandle {
  segmentIndex: number
  tangentField: 'tangentStart' | 'tangentEnd'
}

/** A Bézier handle being pulled. */
export interface DragEditHandle extends PathHandle {
  type: 'edit-handle'
  /** The point the handle comes out of. */
  vertexIndex: number
  /** The handle at the press, whose direction Shift keeps. */
  tangent: Vector
}

/** A handle pulled out of a point pressed with Cmd or Ctrl. */
export interface DragBendHandle {
  type: 'bend-handle'
  vertexIndex: number
  /** The point, where the press landed on it. */
  start: Vector
  /** Whether Option left the other side alone when the drag began; null while it is a click. */
  alone: boolean | null
  /** The first places the pointer went, which show the handle that the drag pulls. */
  aim: Vector[]
  target: PathHandle | null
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

/** An arrow dragged with the Link screens tool, out of the screen where it was pressed. */
export interface DragScreenArrow {
  type: 'screen-arrow'
  sourceId: string
}

/** Where a manual overlay of the selected layer opens, dragged on the canvas. */
export interface DragPrototypeOverlay {
  type: 'prototype-overlay'
  sourceId: string
  /** The Open overlay action: its interaction's index and its own. */
  reaction: number
  action: number
  /** The press on the canvas. */
  start: Vector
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
  | DragPathMarquee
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
  | DragScreenArrow
