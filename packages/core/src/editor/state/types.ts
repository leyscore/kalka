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
  /** Draw the pixel grid once zoomed in far enough, as Figma's View › Pixel grid; shown unless false. */
  showPixelGrid?: boolean
  /** Draw frames' layout grids, as Figma's View › Layout grids; shown unless false. */
  showLayoutGrids?: boolean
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
  /** Bumped by every document change; views, saving, and recovery follow it. */
  sceneVersion: number
  /**
   * Bumped by document changes the canvas draws. Changes it does not draw, such as a variable's
   * name or CSS name, bump only `sceneVersion`, so the canvas keeps its recorded pictures.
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
  /** Design check markers and highlight, shared by every canvas pane. */
  designIssues: DesignIssueOverlay | null
  /** The layer of the code element around the cursor in a code editor, shown in every pane. */
  codeFocusNodeId: string | null
  presenceCursors: PresenceCursor[]
  /** The interface theme new sections take their fill from; light when unset. */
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
  dragTangent: Vector | null
  oppositeDragTangent: Vector | null
  /** The pointer is over the first point, where a click closes the path. */
  closingToFirst: boolean
  /** The first point is pressed: letting go closes the path. */
  pendingClose?: boolean
  /** The open path being drawn on from one of its ends, with the look to give it back. */
  resumingNodeId?: string
  resumedFills?: SceneNode['fills']
  resumedStrokes?: SceneNode['strokes']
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
  /** The handles of the gradient whose picker is open. */
  gradientEdit: GradientEditState | null
  /** The two ends of the progressive blur whose settings are open. */
  blurEdit: BlurEditState | null
  /** The corner radius handle hovered or dragged, on the selected layer under the pointer. */
  cornerRadiusHandle: CornerRadiusHandleState | null
  /** The smart selection handle hovered or dragged. */
  smartSelectionHandle: SmartSelectionHandleState | null
  /** A prototype connection being dragged out of a layer. */
  prototypeLink?: PrototypeLinkDrag | null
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
  cursorCanvasX?: number | null
  cursorCanvasY?: number | null
  navigation: NavigationState
  /** Bumped by everything the pane has to draw again. */
  renderVersion: number
  /** The pane's preview, null while it edits. */
  play: PlayState | null
}

export interface EditorState extends EditorSharedState, EditorViewState {}
