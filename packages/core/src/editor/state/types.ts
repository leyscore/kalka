import type { SceneNode, VectorSegment, VectorVertex } from '@kalka/scene-graph'
import type { Color, Rect, Vector } from '@kalka/scene-graph/primitives'
import type { SnapGuide } from '@kalka/scene-graph/snap'

import type { GuideOverlayState } from '#core/canvas/guides/types'
import type { DesignIssueOverlay } from '#core/canvas/issues/types'
import type { RulerTheme } from '#core/canvas/renderer'
import type {
  BlurEditState,
  CornerRadiusHandleState,
  GradientEditState,
  MeasurementMode,
  OutlineMode,
  PixelPreview,
  PresenceCursor,
  RenderOverlays,
  SmartSelectionHandleState
} from '#core/canvas/renderer/types'
import type { InterfaceTheme } from '#core/constants'
import type { PlayState } from '#core/editor/play/actions'
import type { PrototypeLinkDrag } from '#core/editor/play/connections'
import type { SnappingPreferences } from '#core/editor/preferences'
import type { DefaultLayerProperties } from '#core/editor/shapes/default-properties'
import type { Tool } from '#core/editor/types'
import type { RotationPreview, ViewportTransform } from '#core/geometry'

/** What Figma's View menu shows or hides; every canvas pane follows it. */
interface ViewMenuState {
  /** Figma's View › Outlines: layers drawn as thin outlines, all of them or the selection. */
  outlineMode?: OutlineMode | null
  /** Outline mode outlines hidden layers too. */
  outlineHiddenLayers?: boolean
  /** Outline mode outlines the boxes of text too, not only its glyphs. */
  outlineObjectBounds?: boolean
  /** Figma's View › Mask outlines. */
  showMaskOutlines?: boolean
  /** Figma's View › Frame outlines. */
  showFrameOutlines?: boolean
  /** Figma's View › Pixel preview, off unless set. */
  pixelPreview?: PixelPreview | null
  /** Whether deep zoom shows the pixels' edges; it does when unset. */
  showPixelGrid?: boolean
  /** Draw frames' layout grids, as Figma's View › Layout grids; shown unless false. */
  showLayoutGrids?: boolean
  /** Draw the arrows between screens; shown unless false. */
  showScreenArrows?: boolean
}

/** How the person set the editor to work. */
interface WorkPreferences {
  /** The look new shapes and texts take, set by Figma's Set default properties. */
  defaultLayerProperties?: DefaultLayerProperties
  /** Figma's Keep tool selected after use: a drawing tool stays active after it draws. */
  keepToolSelected?: boolean
  /** Figma's Rename duplicated layers: Duplicate numbers the copy, Rectangle 1 then 2. */
  renameDuplicates?: boolean
  snappingPreferences: SnappingPreferences
}

/** What every canvas pane of a document shares. */
export interface EditorSharedState extends ViewMenuState, WorkPreferences {
  documentName: string
  /** Goes up with each edit. Saving and recovery compare it to know if they are late. */
  sceneVersion: number
  /**
   * Goes up with the edits that can be seen. Renaming a variable is not one, and leaves the canvas
   * with the pictures it has.
   */
  canvasVersion: number
  /**
   * The document is open to view only, such as a server file shared to view: people look, select,
   * inspect and export, and nothing they do edits it. Only the select and hand tools are offered.
   */
  viewOnly?: boolean
  activeTool: Tool
  /** The Prototype tab is open: the canvas draws prototype connections. */
  prototyping?: boolean
  /** What the design check found, for every pane to mark. */
  designIssues: DesignIssueOverlay | null
  /** The layer whose code the text cursor is in, if a code editor is open. */
  codeFocusNodeId: string | null
  presenceCursors: PresenceCursor[]
  /** Decides the fill of new sections. No theme means light. */
  theme?: InterfaceTheme
  rulerTheme?: RulerTheme
}

/** A point of a variable-width stroke on the canvas: on the path, and the stroke's two edges. */
export interface WidthHandle {
  center: Vector
  left: Vector
  right: Vector
}

/**
 * What the Variable width tool draws on a path, page-absolute: a handle at each width point, the
 * one dragged, and where the pointer would add one.
 */
export interface WidthEditOverlay {
  nodeId: string
  handles: WidthHandle[]
  active: number | null
  hover: WidthHandle | null
}

/** What the Shape builder draws: each region's outline, the hovered one and those picked. */
export interface ShapeBuilderOverlay {
  /** SVG path data on the page. */
  outlines: string[]
  hovered: number | null
  picked: number[]
  /** The picked regions are being removed (Option/Alt), not merged. */
  removing: boolean
  /** What letting go would make: the merged or removed area, and the merged shape's color. */
  preview: { d: string; color: Color | null } | null
}

/** The path the pen is drawing. */
export interface PenPath {
  vertices: VectorVertex[]
  segments: VectorSegment[]
  /** The handle being pulled out of the last point, and the one across from it. */
  pulled: { handle: Vector; opposite: Vector } | null
  /** The pointer is over the first point, where a click closes the path. */
  closingToFirst: boolean
  /** The first point is pressed: letting go closes the path. */
  pendingClose?: boolean
  /** The layer of the open path being drawn on from one of its ends, whose look it keeps. */
  resumed?: Pick<SceneNode, 'id' | 'fills' | 'strokes'>
}

/** Where a dragged layer would land among the children of an auto layout frame. */
export interface LayoutInsertIndicator extends Vector {
  parentId: string
  index: number
  length: number
  direction: 'HORIZONTAL' | 'VERTICAL'
}

/** The part of an auto layout frame under the pointer in the layout controls. */
export interface AutoLayoutHover {
  nodeId: string
  kind: 'frame' | 'children' | 'spacing' | 'spacing-value' | 'padding' | 'padding-value'
  /** Which gap, for spacing. */
  index?: number
  /** Which side, for padding. */
  side?: 'top' | 'right' | 'bottom' | 'left'
}

export type NavigationPhase = 'idle' | 'pan' | 'zoom' | 'momentum' | 'settling'

/** How the canvas is being moved around, so that it can draw less while it moves. */
export interface NavigationState {
  phase: NavigationPhase
  generation: number
  lastInputAt: number
}

/**
 * Layers a drag takes along together, shown `dx` and `dy` from where the graph still has them. The
 * canvas draws them all moved at once, and the drop writes where each one lands.
 */
export interface CarriedLayers {
  readonly ids: ReadonlySet<string>
  /** What else the page shows, locked layers that stay where they are; none when left out. */
  readonly held?: ReadonlySet<string>
  readonly dx: number
  readonly dy: number
}

/** What a tool or an open control draws over the layers, null while it draws nothing. */
interface ToolOverlays {
  marquee: Rect | null
  snapGuides: SnapGuide[]
  guides: GuideOverlayState
  measurementMode: MeasurementMode
  rotationPreview: RotationPreview | null
  layoutInsertIndicator: LayoutInsertIndicator | null
  autoLayoutHover: AutoLayoutHover | null
  penState: PenPath | null
  penCursorX: number | null
  penCursorY: number | null
  /** The pencil's stroke while it is drawn, page-absolute. */
  pencilStroke: Vector[] | null
  nodeEditState?: RenderOverlays['nodeEditState'] | null
  shapeBuilder: ShapeBuilderOverlay | null
  widthEdit: WidthEditOverlay | null
  gradientEdit: GradientEditState | null
  /** The two ends of the progressive blur whose settings are open. */
  blurEdit: BlurEditState | null
  /** The corner radius handle hovered or dragged, on the selected layer under the pointer. */
  cornerRadiusHandle: CornerRadiusHandleState | null
  /** The smart selection handle hovered or dragged. */
  smartSelectionHandle: SmartSelectionHandleState | null
  /** A prototype connection being dragged out of a layer. */
  prototypeLink?: PrototypeLinkDrag | null
  /** An arrow being dragged from one screen to another. */
  screenArrowDrag?: PrototypeLinkDrag | null
  /** The arrow between screens that was clicked, which Delete removes. */
  pickedScreenArrow?: string | null
}

/** What each canvas pane has of its own. */
export interface EditorViewState extends ViewportTransform, ToolOverlays {
  currentPageId: string
  pageColor: Color
  selectedIds: Set<string>
  /** The container whose children a click selects. */
  enteredContainerId: string | null
  editingTextId: string | null
  hoveredNodeId: string | null
  /** The container a dragged layer would go into. */
  dropTargetId: string | null
  /** Layers are being moved, resized or rotated with the pointer. */
  transforming: boolean
  /**
   * A drag over the canvas that takes Escape for itself, so shortcuts leave the key alone. Only the
   * canvas's own session of drags writes it, so views are not copied with it.
   */
  exclusiveDrag?: boolean
  /** Every layer of the page that is not locked, while a drag takes them all along. */
  carried: CarriedLayers | null
  cursorCanvasX?: number | null
  cursorCanvasY?: number | null
  navigation: NavigationState
  /** Bumped by everything the pane has to draw again. */
  renderVersion: number
  /** The pane's preview, null while it edits. */
  play: PlayState | null
}

export interface EditorState extends EditorSharedState, EditorViewState {}
