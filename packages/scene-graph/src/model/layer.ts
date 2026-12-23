import type { AnnotationCategoryDefinition } from '../annotations/model'
import type { CSSClass } from '../class-styles'
import type { CommentThread } from '../comments'
import type { DevResource } from '../dev-resources'
import type { FrameReview } from '../frame-reviews'
import type { CanvasGuide } from '../guides'
import type { HTMLTag, KeptHTML } from '../html-element'
import type { Color, Rect, Vector } from '../primitives'
import type { ProjectMemory } from '../project-memory'
import type {
  OverflowDirection,
  OverlayBackgroundInteraction,
  OverlayPositionType,
  PrototypeDevice,
  PrototypeReaction,
  PrototypeStartingPoint,
  ScrollBehavior,
  VideoPlayback
} from '../prototype'
import type { ShaderLayer } from '../shader'
import type { WrittenHTML } from '../written'
import type { ComponentFields } from './component'
import type { Effect } from './effect'
import type { LayoutFields, LayoutGrid } from './layout'
import type { ExportSetting, PluginDataEntry, PluginRelaunchDataEntry } from './library'
import type { BlendMode, Fill } from './paint'
import type { SourceMetadata } from './source'
import type { Stroke, StrokeBrush, StrokeCap, StrokeJoin, StrokeWidthPoint } from './stroke'
import type { TextFields } from './text'
import type { VariableModeMap } from './variable'
import type { ArcData, GeometryPath, HandleMirroring, VectorNetwork } from './vector'

type ContainerType = 'CANVAS' | 'SECTION' | 'FRAME' | 'GROUP' | 'BOOLEAN_OPERATION'
type ComponentLayerType = 'COMPONENT_SET' | 'COMPONENT' | 'INSTANCE'
type ShapeType =
  | 'RECTANGLE'
  | 'ROUNDED_RECTANGLE'
  | 'ELLIPSE'
  | 'POLYGON'
  | 'STAR'
  | 'LINE'
  | 'VECTOR'
/** Figma's layer types, `CANVAS` being a page. FigJam's come last. */
export type NodeType =
  | ContainerType
  | ComponentLayerType
  | ShapeType
  | 'TEXT'
  | 'CONNECTOR'
  | 'SHAPE_WITH_TEXT'

export type MaskType = 'ALPHA' | 'VECTOR' | 'LUMINANCE'
/** What a layer can take from a shared style. Fills and strokes take the same styles. */
export type SharedStyleKind = 'fill' | 'stroke' | 'text' | 'effect' | 'grid'
export type SharedStyleType = Uppercase<Exclude<SharedStyleKind, 'stroke'>>

/** A shared style as lists show it; `nodeId` is the layer that holds its values. */
export interface SharedStyle {
  id: string
  type: SharedStyleType
  name: string
  nodeId: string
}

/** CSS declarations, property to value, as an inline `style` holds them. */
export type CSSDeclarations = Record<string, string>

/** Where a layer is in the document and in its parent. */
interface PlacementFields extends Rect {
  parentId: string | null
  childIds: string[]
  rotation: number
  flipX: boolean
  flipY: boolean
  /** The box that the layer's file, or a layout pass, gave it apart from its own. */
  derivedLayout: Partial<Rect> | null
}

type CornerName = `${'top' | 'bottom'}${'Left' | 'Right'}`

// Vue reads the props of a component from these types, and it knows mapped types but not `Record`.
type CornerRadii = { [Field in 'cornerRadius' | `${CornerName}Radius`]: number }
type StyleLinks = { [Field in `${SharedStyleKind}StyleId`]: string | null }

interface ShapeFields extends CornerRadii {
  /** Whether each corner has its own radius, rather than `cornerRadius`. */
  independentCorners: boolean
  /** From a circle's arc at 0 to a squircle at 1. */
  cornerSmoothing: number
  arcData: ArcData | null
  /** The points of a star, or the corners of a polygon. */
  pointCount: number
  starInnerRadius: number
  vectorNetwork: VectorNetwork | null
  handleMirroring: HandleMirroring
  booleanOperation: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE' | undefined
  fillGeometry: GeometryPath[]
  strokeGeometry: GeometryPath[]
}

interface StrokeFields {
  strokes: Stroke[]
  /**
   * What the next stroke added to the layer will look like. Figma has these on the layer, where
   * they outlive its strokes; here every stroke has its own, and those are the ones drawn.
   */
  strokeWeight: number
  strokeAlign: Stroke['align']
  /** Whether the four border weights stand for the stroke's one. */
  independentStrokeWeights: boolean
  strokeCap: StrokeCap
  strokeJoin: StrokeJoin
  strokeMiterLimit: number
  dashPattern: number[]
  /** The stroke's width along the path; empty draws it at its weight everywhere. */
  strokeWidthProfile: StrokeWidthPoint[]
  /** The brush the stroke is drawn with; null draws a plain stroke. */
  strokeBrush: StrokeBrush | null
}

interface LookFields extends StrokeFields, StyleLinks {
  visible: boolean
  opacity: number
  blendMode: BlendMode
  fills: Fill[]
  effects: Effect[]
  /** A live shader drawn behind the layer's content, or null. */
  shader: ShaderLayer | null
  /** How the layer's video plays when presented; null plays it as Figma's defaults do. */
  videoPlayback: VideoPlayback | null
  clipsContent: boolean
  /** Whether the layer masks the ones above it, and by which of its channels. */
  isMask: boolean
  maskType: MaskType
  maskIsOutline: boolean
}

/** The corners of a slanted box, clockwise from its own top left one. */
export type Slant = [Vector, Vector, Vector, Vector]

/** What the layer is in the web page that it is exported as, or was read from. */
interface MarkupFields {
  /** The tag the layer's element is written as; null keeps the one its type gives. */
  htmlTag: HTMLTag | null
  /** Class names the layer's element carries for the developer's CSS and scripts. */
  htmlClasses: string[]
  /**
   * Markup among the element's children that Kalka does not edit (scripts, styles, comments,
   * custom elements), kept to write back in place; on a page, also what its `<head>` adds.
   */
  keptHTML: KeptHTML[]
  /**
   * The HTML and CSS a top-level layer was written as, which draws it: the layers in it are a
   * reading of that code. Null for a layer drawn from its own fields.
   */
  written: WrittenHTML | null
  /** The element of the {@link written} code around it that a layer was read from. */
  writtenElement: number | null
  /**
   * Where the corners of what the layer draws are, in shares of its box and clockwise from the top
   * left one, when the SVG it was read from skews it. Null for a layer that fills its box squarely.
   */
  slant: Slant | null
  /**
   * The layer's CSS declarations, literal values in the order export writes them. The graph keeps
   * the fields it maps (`@kalka/scene-graph/css-model`) and this in step; declarations the
   * fields cannot hold stay here as written. Replaced, never changed in place.
   */
  style: CSSDeclarations
  /** On a breakpoint copy, the primary artboard's layer it mirrors; null elsewhere. */
  responsiveSource: string | null
}

/** What only the document's root holds, for the document as a whole. */
interface DocumentFields {
  /** The document's CSS classes, in stylesheet order. */
  cssClasses: CSSClass[]
  comments: CommentThread[]
  /** Where the document's top-level frames stand in review. */
  frameReviews: FrameReview[]
  /** Annotation categories the document defines next to Figma's. */
  annotationCategories: AnnotationCategoryDefinition[]
  /**
   * What the project's agents know: brief, rules, decisions, references and how components are
   * used (`project-memory.ts`); null when it says nothing.
   */
  projectMemory: ProjectMemory | null
}

interface PrototypeFields {
  /** The layer's prototype interactions, in the order they run. */
  reactions: PrototypeReaction[]
  /** Which ways the frame scrolls when presented. */
  overflowDirection: OverflowDirection
  /** How the layer moves while the frame around it scrolls. */
  scrollBehavior: ScrollBehavior
  /** Where the frame opens when an action opens it as an overlay. */
  overlayPositionType: OverlayPositionType
  /** The colour behind the frame when it opens as an overlay; null leaves the screen clear. */
  overlayBackground: Color | null
  overlayBackgroundInteraction: OverlayBackgroundInteraction
  /** On a top-level frame: the flow it starts. */
  prototypeStartingPoint: PrototypeStartingPoint | null
  /** On a page: the device its prototype plays on. */
  prototypeDevice: PrototypeDevice | null
  /** On a page: the colour around the presented screen; null keeps the presenter's own. */
  prototypeBackground: Color | null
}

/** The variables a layer follows. */
interface VariableFields {
  /** The id of a variable by the field, or the part of a paint or effect, that follows it. */
  boundVariables: Record<string, string>
  variableModes: VariableModeMap
  /** What to multiply a bound number by, by field, in an instance that was scaled. */
  variableBindingScales: Partial<Record<string, number>>
  /** The same for fields that are not bound yet, applied when a variable is. */
  variableAssignmentScales: Partial<Record<string, number>>
}

/** How the editor treats the layer, and what people and plugins attach to it. */
interface EditorFields {
  locked: boolean
  /** Whether its children show in the list of layers. */
  expanded: boolean
  /** Whether a text is named after what it says. */
  autoRename: boolean
  /** Kept in the file but shown nowhere, as Figma's internal page. */
  internalOnly: boolean
  guides: CanvasGuide[]
  layoutGrids: LayoutGrid[]
  exportSettings: ExportSetting[]
  /** Links for developers on the layer, as Figma's dev resources. */
  devResources: DevResource[]
  pluginData: PluginDataEntry[]
  pluginRelaunchData: PluginRelaunchDataEntry[]
}

/**
 * A layer of a document. Every layer has every field, whatever its type, so that all of them
 * share one shape in memory; `createDefaultNode` gives those that a type has no use for.
 */
export interface SceneNode
  extends
    PlacementFields,
    ShapeFields,
    LookFields,
    TextFields,
    LayoutFields,
    ComponentFields,
    VariableFields,
    MarkupFields,
    PrototypeFields,
    EditorFields,
    DocumentFields {
  id: string
  type: NodeType
  name: string
  source: SourceMetadata
  /** On a layer that holds the values of a shared style, the kind of style. */
  sharedStyleType: SharedStyleType | null
}

/** The fields that a number input can edit. */
export type NumericNodeProperty = {
  [Field in keyof SceneNode]-?: SceneNode[Field] extends number ? Field : never
}[keyof SceneNode]
