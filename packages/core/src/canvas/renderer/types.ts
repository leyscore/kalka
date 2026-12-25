import type { VectorNetwork } from '@kalka/scene-graph'
import type { Color, Rect, Vector } from '@kalka/scene-graph/primitives'

import type { EditorState } from '#core/editor/types'
import type { TextEditor } from '#core/text/editor'

/** What the rulers are painted with; it follows the interface theme. */
export type RulerTheme = Record<'background' | 'tick' | 'text' | 'label', Color>

/** Distances to what is under the pointer: none, to whole layers, or into what they hold. */
export type MeasurementMode = 'off' | 'shallow' | 'deep'

/** Figma's View › Outlines: every layer drawn as outlines, or only the selection. */
export type OutlineMode = 'all' | 'selection'

/** Figma's View › Pixel preview: the canvas drawn at one or two device pixels per pixel. */
export type PixelPreview = '1x' | '2x'

/** A way of seeing colors that the canvas can imitate: without red, green, blue or any color. */
export type ColorVision = 'protanopia' | 'deuteranopia' | 'tritanopia' | 'achromatopsia'

/** Where a collaborator or an agent is working, in the page's coordinates. */
export interface PresenceCursor {
  /** Names the cursor between updates, so an editor can glide it to its new place. */
  id?: string
  kind: 'agent' | 'person'
  name: string
  x: number
  y: number
  /** The person's own color; an agent has that of the person it works for. */
  color: Color
  /** The layers it has selected. */
  selection?: string[]
  /** Boxes on the page of what is being made but is not a layer yet, such as streamed JSX. */
  outline?: Rect[]
}

/** The parts of an editor's view state the overlay draws as they stand. */
type DrawnState = Partial<
  Pick<
    EditorState,
    | 'autoLayoutHover'
    | 'codeFocusNodeId'
    | 'designIssues'
    | 'dropTargetId'
    | 'editingTextId'
    | 'enteredContainerId'
    | 'guides'
    | 'hoveredNodeId'
    | 'marquee'
    | 'measurementMode'
    | 'pickedScreenArrow'
    | 'pencilStroke'
    | 'presenceCursors'
    | 'prototypeLink'
    | 'prototyping'
    | 'rotationPreview'
    | 'screenArrowDrag'
    | 'shapeBuilder'
    | 'showFrameOutlines'
    | 'showLayoutGrids'
    | 'showMaskOutlines'
    | 'showPixelGrid'
    | 'showScreenArrows'
    | 'snapGuides'
    | 'transforming'
    | 'widthEdit'
  >
>

type PenState = Omit<NonNullable<EditorState['penState']>, 'vertices'>
type InsertIndicator = NonNullable<EditorState['layoutInsertIndicator']>

/** The vector being edited point by point: its network and what is selected or hovered in it. */
interface NodeEditOverlay extends VectorNetwork {
  nodeId: string
  selectedVertexIndices: Set<number>
  selectedHandles?: Set<number>
  hoveredHandleInfo?: { tangentField: 'tangentStart' | 'tangentEnd'; segmentIndex: number } | null
}

/** Everything drawn over the design for one view of it. What is left out is not drawn. */
export interface RenderOverlays extends DrawnState {
  /** The canvas previews the design, without labels or anything else to edit it with. */
  playing?: boolean
  /** The layers a preview leaves to its live islands. */
  playIslands?: ReadonlySet<string>
  /** Outline mode, and whether it outlines hidden layers too. */
  outlines?: { mode: OutlineMode; hiddenLayers: boolean } | null
  textEditor?: TextEditor | null
  layoutInsertIndicator?: Omit<InsertIndicator, 'parentId' | 'index'> | null
  /** The path being drawn, up to the pointer. */
  penState?:
    | (PenState & {
        vertices: Vector[]
        cursorX?: number
        cursorY?: number
      })
    | null
  nodeEditState?: NodeEditOverlay | null
  /** The selected layer under the pointer, with the corner radius handle hovered or dragged. */
  cornerRadiusHandle?: CornerRadiusHandleState | null
  /** The gradient paint whose picker is open, which shows its handles on the layer. */
  gradientEdit?: GradientEditState | null
  /** The progressive blur whose settings are open, which shows its ends on the layer. */
  blurEdit?: BlurEditState | null
  /** The Select tool is on in a document open to edit: smart selection handles may show. */
  smartSelection?: boolean
  /** The smart selection handle under the pointer or being dragged. */
  smartSelectionHandle?: SmartSelectionHandleState | null
}

/**
 * A gradient handle: the start or end of the gradient line (the centre and the edge of a radial
 * one), the width of a radial, angular, or diamond gradient, or a color stop by its index.
 */
export type GradientHandle = 'start' | 'end' | 'width' | number

/**
 * The gradient paint being edited in its picker, which Figma draws on the layer with a handle at
 * each end of the gradient line and one per color stop.
 */
export interface GradientEditState {
  nodeId: string
  paint: 'fills' | 'strokes'
  index: number
  /** The stop selected in the picker. */
  activeStop: number
  /** The handle under the pointer or being dragged. */
  handle: GradientHandle | null
  dragging: boolean
}

/**
 * The progressive blur whose settings are open, which Figma draws on the layer as a line from its
 * start point to its end point, each a handle that moves it.
 */
export interface BlurEditState {
  nodeId: string
  /** The effect's index in the layer's effects. */
  index: number
  /** The end under the pointer or being dragged. */
  handle: 'start' | 'end' | null
  dragging: boolean
}

/**
 * A handle of Figma's smart selection or the Tidy up button: a gap between evenly spaced layers,
 * which drags every gap along its axis, a layer's centre, which reorders it among the others, or
 * the button that tidies a selection that is not arranged yet.
 */
export interface SmartSelectionHandleState {
  kind: 'gap' | 'center' | 'tidy'
  axis?: 'x' | 'y'
  nodeId?: string
  dragging: boolean
}

/**
 * The pointer over the selected layer, which shows its corner radius handles as in Figma: the
 * handle it is on, if any, and whether that handle is being dragged.
 */
export interface CornerRadiusHandleState {
  nodeId: string
  corner: 'nw' | 'ne' | 'se' | 'sw' | null
  /** Being dragged, which shows the radius in a label. */
  dragging: boolean
}

/**
 * Overlays another backend draws instead of the Skia overlay canvas, such as the DOM scene's
 * SVG overlay. The Skia pass skips them.
 */
export type OverlayLayerId =
  | 'pixelGrid'
  | 'componentSetBorders'
  | 'codeFocus'
  | 'slotOutlines'
  | 'layoutOutlines'
  | 'hover'
  | 'issueHighlight'
  | 'selection'
  | 'enteredContainer'
  | 'dropTarget'
  | 'measurements'
  | 'flashes'
  | 'guideRedline'
  | 'guides'
  | 'marquee'
  | 'snapGuides'
  | 'layoutInsertIndicator'
  | 'autoLayoutHover'
  | 'nodeEdit'
  | 'nodeEditShape'
  | 'textEdit'
  | 'pen'
  | 'issueMarkers'
  | 'presence'
  | 'frameTitles'
  | 'sectionTitles'
  | 'componentLabels'
  | 'rulers'
