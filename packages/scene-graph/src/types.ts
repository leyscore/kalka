/* eslint-disable max-lines -- scene node contracts are kept together as the public graph type surface */

import type { AnnotationCategoryDefinition } from './annotations/model'
import type { CSSClass } from './class-styles'
import type { CommentThread } from './comments'
import type { DevResource } from './dev-resources'
import type { ExportFormatId } from './export-format'
import type { FrameReview } from './frame-reviews'
import type { CanvasGuide } from './guides'
import type { HTMLTag, KeptHTML } from './html-element'
import type { InstanceOverrideState } from './instance-overrides'
import type { Color, Matrix, Rect, Vector } from './primitives'
import type { ProjectMemory } from './project-memory'
import type {
  OverflowDirection,
  OverlayBackgroundInteraction,
  OverlayPositionType,
  PrototypeDevice,
  PrototypeReaction,
  PrototypeStartingPoint,
  ScrollBehavior,
  VideoPlayback
} from './prototype'
import type { ShaderLayer } from './shader'
import type { WrittenHTML } from './written'

export interface SceneGraphEvents {
  'node:created': (node: SceneNode) => void
  /**
   * Layers of the document's file came in together, without a `node:created` for each:
   * `parentIds` are the layers they were added to that were there before.
   */
  'nodes:loaded': (ids: readonly string[], parentIds: readonly string[]) => void
  /** `previous` holds what the changed fields were before, for listeners that compare. */
  'node:updated': (id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>) => void
  'node:previewUpdated': (
    id: string,
    changes: Partial<SceneNode>,
    previous: Partial<SceneNode>
  ) => void
  /**
   * CSS kept as written gave way to fields set after it, as part of the change being made. An
   * edit that records only its own fields can restore the CSS from this.
   */
  'node:styleGaveWay': (id: string, previous: CSSDeclarations) => void
  'node:deleted': (id: string, parentId: string | null) => void
  'node:reparented': (nodeId: string, oldParentId: string | null, newParentId: string) => void
  'node:reordered': (
    nodeId: string,
    parentId: string,
    index: number,
    previousParentId: string | null
  ) => void
  /** A font the document carries was added, replaced or removed. */
  'fonts:changed': (family: string) => void
}

export type SceneGraphEventHandlers = Partial<{
  created: (node: SceneNode) => void
  /** Without it, `created` is called for each layer loaded, which makes all of their objects. */
  loaded: (ids: readonly string[], parentIds: readonly string[]) => void
  updated: (id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>) => void
  previewUpdated: (id: string, changes: Partial<SceneNode>, previous: Partial<SceneNode>) => void
  styleGaveWay: (id: string, previous: CSSDeclarations) => void
  deleted: (id: string, parentId: string | null) => void
  reparented: (nodeId: string, oldParentId: string | null, newParentId: string) => void
  reordered: (
    nodeId: string,
    parentId: string,
    index: number,
    previousParentId: string | null
  ) => void
  /** A font the document carries was added, replaced or removed. */
  fontsChanged: (family: string) => void
}>

/** Hears about nodes as an edit adds and changes them, synchronously and before each change. */
export interface NodeChangeObserver {
  /** A node is about to change and is still as it was. */
  before: (node: SceneNode) => void
  /** A node was just added. */
  created: (node: SceneNode) => void
  /** Layers were loaded together; without it, `created` is called for each. */
  loaded?: (ids: readonly string[]) => void
}

export type DocumentColorSpace = 'srgb' | 'display-p3'

/**
 * Which Inter a document's text is laid out and drawn with: Figma lays text out with Inter 3.19,
 * so documents from Figma keep it; Kalka's own documents use Inter 4. Either way the family is
 * named `Inter`.
 */
export type InterVersion = '3.19' | '4'

export interface FigmaSourcePayload {
  rawSize: Vector | null
  rawTransform: Matrix | null
  rawNodeFields: Record<string, unknown>
  layout: FigmaLayoutMetadata | null
  symbolOverrides: unknown[]
  componentPropAssignments: unknown[]
  derivedSymbolData: unknown[]
  derivedSymbolDataLayoutVersion: number | null
  uniformScaleFactor: number | null
}

export interface SourceMetadata {
  format: 'fig' | null
  id: string | null
  orderKey: string | null
  editedFields: string[]
  fig: FigmaSourcePayload
}

export type HandleMirroring = 'NONE' | 'ANGLE' | 'ANGLE_AND_LENGTH'
export type WindingRule = 'NONZERO' | 'EVENODD'

export interface VectorVertex {
  x: number
  y: number
  strokeCap?: string
  strokeJoin?: string
  cornerRadius?: number
  handleMirroring?: HandleMirroring
}

export interface VectorSegment {
  start: number
  end: number
  tangentStart: Vector
  tangentEnd: Vector
}

export interface VectorRegion {
  windingRule: WindingRule
  loops: number[][]
  /**
   * The region's own paints, as Figma keeps them on a region's style: an empty list fills it with
   * nothing, and none fills it with the layer's fills.
   */
  fills?: Fill[]
}

export interface VectorNetwork {
  vertices: VectorVertex[]
  segments: VectorSegment[]
  regions: VectorRegion[]
}

export interface GeometryPath {
  windingRule: WindingRule
  commandsBlob: Uint8Array
  /** Resolved paints for geometry using a format-specific style override. */
  fills?: Fill[]
  /** Shared fill style attached to this geometry region, when available. */
  fillStyleId?: string
}

export type NodeType =
  | 'CANVAS'
  | 'FRAME'
  | 'RECTANGLE'
  | 'ROUNDED_RECTANGLE'
  | 'ELLIPSE'
  | 'TEXT'
  | 'LINE'
  | 'STAR'
  | 'POLYGON'
  | 'VECTOR'
  | 'BOOLEAN_OPERATION'
  | 'GROUP'
  | 'SECTION'
  | 'COMPONENT'
  | 'COMPONENT_SET'
  | 'INSTANCE'
  | 'CONNECTOR'
  | 'SHAPE_WITH_TEXT'

export type FillType =
  | 'SOLID'
  | 'GRADIENT_LINEAR'
  | 'GRADIENT_RADIAL'
  | 'GRADIENT_ANGULAR'
  | 'GRADIENT_DIAMOND'
  | 'IMAGE'
  | 'VIDEO'
  | 'PATTERN'
  | 'NOISE'
  | 'CUSTOM'
export type BlendMode =
  | 'NORMAL'
  | 'DARKEN'
  | 'MULTIPLY'
  | 'COLOR_BURN'
  | 'LIGHTEN'
  | 'SCREEN'
  | 'COLOR_DODGE'
  | 'OVERLAY'
  | 'SOFT_LIGHT'
  | 'HARD_LIGHT'
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | 'HUE'
  | 'SATURATION'
  | 'COLOR'
  | 'LUMINOSITY'
  | 'PASS_THROUGH'
export type ImageScaleMode = 'FILL' | 'FIT' | 'CROP' | 'TILE'
export type NoiseType = 'MULTITONE' | 'MONOTONE' | 'DUOTONE'
export type PatternTileType = 'RECTANGULAR' | 'HORIZONTAL_HEXAGONAL' | 'VERTICAL_HEXAGONAL'
export type PatternAlignment = 'START' | 'CENTER' | 'END'

export interface GradientStop {
  color: Color
  position: number
}

export type GradientTransform = Matrix

/**
 * An image paint's adjustments, as Figma's plugin API names them (`ImageFilters`): each from -1
 * to 1, 0 leaving the image as it is. A positive tint goes towards magenta, as in `.fig` files.
 */
export interface ImageFilters {
  exposure?: number
  contrast?: number
  saturation?: number
  temperature?: number
  tint?: number
  highlights?: number
  shadows?: number
}

export interface Fill {
  type: FillType
  color: Color
  opacity: number
  visible: boolean
  blendMode?: BlendMode
  gradientStops?: GradientStop[]
  gradientTransform?: GradientTransform
  /** An image paint's image, or a video paint's poster frame, which is what Figma draws. */
  imageHash?: string
  /** A video paint's clip. */
  videoHash?: string
  imageScaleMode?: ImageScaleMode
  imageTransform?: GradientTransform
  /** An image paint's adjustments (exposure, contrast, saturation...). */
  filters?: ImageFilters
  sourceNodeId?: string
  scale?: number
  spacing?: number
  patternSpacing?: Vector
  patternTileType?: PatternTileType
  verticalAlignment?: PatternAlignment
  horizontalAlignment?: PatternAlignment
  noiseType?: NoiseType
  density?: number
  noiseSize?: Vector
  customEffectId?: string
}

export type StrokeCap = 'NONE' | 'ROUND' | 'SQUARE' | 'ARROW_LINES' | 'ARROW_EQUILATERAL'
export type StrokeJoin = 'MITER' | 'BEVEL' | 'ROUND'
export type SharedStyleType = 'FILL' | 'TEXT' | 'EFFECT' | 'GRID'
export type SharedStyleKind = 'fill' | 'stroke' | 'text' | 'effect' | 'grid'
export type MaskType = 'ALPHA' | 'VECTOR' | 'LUMINANCE'

export interface LayoutGrid {
  visible?: boolean
  color?: Color
  /** `STRIPES` is the archive's name for columns or rows, along `axis`. */
  pattern?: 'COLUMNS' | 'ROWS' | 'GRID' | 'STRIPES'
  axis?: 'X' | 'Y'
  type?: 'MIN' | 'CENTER' | 'MAX' | 'STRETCH'
  alignment?: 'MIN' | 'CENTER' | 'MAX' | 'STRETCH'
  numSections?: number
  /** Figma's plugin API reports an Auto count as `null` and accepts `Infinity` for it. */
  count?: number | null
  offset?: number
  sectionSize?: number
  gutterSize?: number
}

export interface SharedStyle {
  id: string
  nodeId: string
  name: string
  type: SharedStyleType
}

/** A stroke is a paint with the geometry that decides where it is drawn. */
export interface Stroke extends Fill {
  weight: number
  align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  cap?: StrokeCap
  join?: StrokeJoin
  dashPattern?: number[]
}

/**
 * A point of a variable-width stroke, as Figma's `VariableWidthPoint`: `position` runs from 0 to
 * 1 along each subpath by length, `ascent` and `descent` are how far the stroke reaches on the
 * left and right of the path looking along it, as fractions of the stroke weight (a uniform
 * stroke is 0.5 on each side). Widths between points are interpolated smoothly.
 */
export interface StrokeWidthPoint {
  position: number
  ascent: number
  descent: number
}

/** How a brush draws a stroke: one shape bent along the path, or copies dropped along it. */
export type StrokeBrushType = 'STRETCH' | 'SCATTER'

/**
 * A stroke drawn with a brush, as Figma Draw's brushes. `id` names one of Kalka's own brushes;
 * a scatter brush drops a copy every `gap` stroke weights, varied by `sizeJitter` and
 * `angularJitter` (0–1), `wiggle` (stroke weights off the path) and `rotation` (degrees), the
 * same way each time for one `seed`. A stretch brush can run backwards (`reverse`).
 */
export interface StrokeBrush {
  type: StrokeBrushType
  id: string
  gap: number
  wiggle: number
  sizeJitter: number
  angularJitter: number
  rotation: number
  reverse: boolean
  seed: number
}

/** A blur's falloff: the same everywhere, or growing across the layer. */
export type BlurType = 'NORMAL' | 'PROGRESSIVE'

/**
 * A layer effect, with Figma's plugin API names. `radius` is a shadow's or blur's blur, a
 * texture's spread and a glass's frost; `color` a shadow's or a noise's color.
 */
export interface Effect {
  type:
    | 'DROP_SHADOW'
    | 'INNER_SHADOW'
    | 'LAYER_BLUR'
    | 'BACKGROUND_BLUR'
    | 'FOREGROUND_BLUR'
    | 'NOISE'
    | 'TEXTURE'
    | 'GLASS'
  color: Color
  offset: Vector
  radius: number
  spread: number
  visible: boolean
  blendMode?: BlendMode
  showShadowBehindNode?: boolean
  /** A progressive blur goes from `startRadius` at `startOffset` to `radius` at `endOffset`. */
  blurType?: BlurType
  startRadius?: number
  /** Where a progressive blur starts and ends, in the layer's unit box. */
  startOffset?: Vector
  endOffset?: Vector
  noiseType?: NoiseType
  /** A noise's or texture's grain size in pixels. */
  noiseSize?: number
  /** How much of the layer a noise covers, 0 to 1. */
  density?: number
  /** A duotone noise's second color. */
  secondaryColor?: Color
  /** A multitone noise's opacity, 0 to 1. */
  opacity?: number
  /** A texture keeps to the layer's shape. */
  clipToShape?: boolean
  /** A glass's refraction (0 to 1), depth in pixels, light angle in degrees, light (0 to 1) and dispersion (0 to 1). */
  refraction?: number
  depth?: number
  lightAngle?: number
  lightIntensity?: number
  dispersion?: number
  /**
   * A glass's bevel and reflection distance as `.fig` files keep them, which Figma's plugin API
   * does not expose; kept so a file round-trips.
   */
  bevelSize?: number
  reflectionDistance?: number
}

export type ConstraintType = 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'SCALE'
export type TextAutoResize = 'NONE' | 'HEIGHT' | 'WIDTH_AND_HEIGHT' | 'TRUNCATE'
export type TextAlignVertical = 'TOP' | 'CENTER' | 'BOTTOM'
export type TextCase = 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE'
export type TextDecoration = 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
export type TextDecorationStyle = 'SOLID' | 'DOTTED' | 'WAVY'
export type LeadingTrim = 'NONE' | 'CAP_HEIGHT'
export type TextDirection = 'AUTO' | 'LTR' | 'RTL'
export type LayoutDirection = 'AUTO' | 'LTR' | 'RTL'
/**
 * The unit a text's line height or letter spacing is set in, as Figma shows it back: pixels, or
 * a percentage of the font size. The field itself always holds pixels.
 */
export type TextSpacingUnit = 'PIXELS' | 'PERCENT'
/** Figma's list types: a paragraph that is no list, a numbered one or a bulleted one. */
export type TextListType = 'NONE' | 'ORDERED' | 'UNORDERED'

/** One paragraph's list: its type and how deep it is nested, 0 for the outermost list. */
export interface TextListLine {
  type: TextListType
  level: number
}

export interface FontVariation {
  axis: string
  value: number
}

export interface FontFeature {
  tag: string
  enabled: boolean
}

/**
 * Where a link in a text goes, as Figma's `HyperlinkTarget`: a web address, or a layer of the
 * file by its id.
 */
export interface TextHyperlink {
  type: 'URL' | 'NODE'
  value: string
}

export interface CharacterStyleOverride {
  fontWeight?: number
  italic?: boolean
  textDecoration?: TextDecoration
  textDecorationStyle?: TextDecorationStyle
  textDecorationThickness?: number | null
  textDecorationFills?: Fill[]
  textDecorationSkipInk?: boolean
  textUnderlineOffset?: number | null
  fontSize?: number
  fontFamily?: string
  letterSpacing?: number
  lineHeight?: number | null
  fills?: Fill[]
  fontVariations?: FontVariation[]
  fontFeatures?: FontFeature[]
  textLanguage?: string | null
  /** The link the characters open, Figma's hyperlink on a range of text. */
  hyperlink?: TextHyperlink
}

export interface StyleRun {
  start: number
  length: number
  style: CharacterStyleOverride
}

export interface ArcData {
  startingAngle: number
  endingAngle: number
  innerRadius: number
}

export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'
/** A node's sizing along one axis; fill is stored on the child, see `layoutSizing`. */
export type LayoutSizing = 'FIXED' | 'HUG' | 'FILL'
/** Whether an auto-layout frame keeps its size or hugs its children along one of its axes. */
export type AxisSizingMode = 'FIXED' | 'HUG'

export type GridTrackSizing = 'FIXED' | 'FR' | 'AUTO'

export interface GridTrack {
  sizing: GridTrackSizing
  value: number
}

export interface GridPosition {
  column: number
  row: number
  columnSpan: number
  rowSpan: number
}
export type LayoutAlign = 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN'
export type LayoutCounterAlign = 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'BASELINE'
export type LayoutAlignSelf = 'AUTO' | 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'BASELINE'
export type LayoutWrap = 'NO_WRAP' | 'WRAP'
/** Where a grid child sits across its cell, as Figma's `gridChildHorizontalAlign`. */
export type GridChildAlign = 'AUTO' | 'MIN' | 'CENTER' | 'MAX'

export interface PluginDataEntry {
  pluginId: string
  key: string
  value: string
}

export interface ExportSetting {
  scale: number
  format: ExportFormatId
}

export interface PluginRelaunchDataEntry {
  pluginId: string
  command: string
  message: string
  isDeleted: boolean
}

/**
 * One derived glyph outline for display (path text / missing-font fidelity).
 * Figma import is one producer; Kalka editing and reflow can regenerate it.
 * commandsBlob is in font units; paint multiplies by fontSize (and scaleX/Y).
 */
export interface TextPathData {
  network: VectorNetwork
  normalizedSize: Vector
  tValue: number
  forward: boolean
}

export interface DerivedTextGlyph {
  /** UTF-16 source-text cluster start, when supplied by the shaping source. */
  firstCharacter?: number
  commandsBlob: Uint8Array
  x: number
  y: number
  fontSize: number
  /** Figma Glyph.rotation — radians, not degrees. Zero for axis-aligned text. */
  rotation?: number
  /**
   * Horizontal advance in pixels at `fontSize`, before `scaleX`, when the shaping source gave
   * one; where the glyph ends, so decorations stop at the text rather than the layer's edge.
   */
  advance?: number
  /**
   * Accumulated non-uniform resize scale (default 1). Paint order is
   * translate → scale(scaleX,Y) → rotate → scale(fontSize,-fontSize) so
   * anisotropic stretch matches scaleGeometryPaths(strokeGeometry).
   * Do not fold this into fontSize or rotated letters desync from outlines.
   */
  scaleX?: number
  scaleY?: number
}

export interface SymbolLink {
  uri: string
  displayName?: string
  displayText?: string
}

export interface VariantPropSpec {
  propDefId: string
  value: string
}

export type FigmaLayoutMetadata = Partial<
  Record<
    | 'stackMode'
    | 'stackCounterAlign'
    | 'stackJustify'
    | 'stackCounterAlignItems'
    | 'stackPrimaryAlignItems'
    | 'stackPrimarySizing'
    | 'stackCounterSizing'
    | 'stackWrap'
    | 'stackPositioning'
    | 'stackChildAlignSelf',
    string
  > &
    Record<
      | 'stackSpacing'
      | 'stackPadding'
      | 'stackPaddingRight'
      | 'stackPaddingBottom'
      | 'stackVerticalPadding'
      | 'stackHorizontalPadding'
      | 'stackChildPrimaryGrow'
      | 'stackCounterSpacing',
      number
    > &
    Record<'bordersTakeSpace' | 'stackReverseZIndex', boolean>
>

export interface LibraryAssetIdentity {
  libraryId: string
  assetKey: string
  revisionId: string
}

export interface LibraryAssetSource {
  identity: LibraryAssetIdentity
  sourceNodeId: string | null
  readOnly: boolean
}

export interface EnabledLibraryBinding {
  libraryId: string
  revisionId: string
  enabled: boolean
}

/** The library a document publishes as. */
export interface SourceLibraryPublication {
  libraryId: string
  revisionId: string
  name: string
  catalogSource?: string
}

/** CSS declarations, property to value, as an inline `style` holds them. */
export type CSSDeclarations = Record<string, string>

export interface SceneNode {
  id: string
  type: NodeType
  name: string
  parentId: string | null
  childIds: string[]

  x: number
  y: number
  width: number
  height: number
  rotation: number
  source: SourceMetadata
  /** Materialized layout hint imported or generated outside the live layout pass. */
  derivedLayout: Partial<Rect> | null

  fills: Fill[]
  strokes: Stroke[]
  effects: Effect[]
  /** A live shader drawn behind the layer's content, or null. */
  shader: ShaderLayer | null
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
  /** The document's CSS classes, in stylesheet order; only the document's root holds any. */
  cssClasses: CSSClass[]
  /** The document's comment threads; only the document's root holds any. */
  comments: CommentThread[]
  /** Where the document's top-level frames stand in review; only the document's root holds any. */
  frameReviews: FrameReview[]
  /** Annotation categories the document defines next to Figma's; only its root holds any. */
  annotationCategories: AnnotationCategoryDefinition[]
  /**
   * What the project's agents know: brief, rules, decisions, references and how components are
   * used (`project-memory.ts`); only the document's root holds one, null when it says nothing.
   */
  projectMemory: ProjectMemory | null
  /** Links for developers on the layer, as Figma's dev resources. */
  devResources: DevResource[]
  /**
   * The layer's CSS declarations, literal values in the order export writes them. The graph keeps
   * the fields it maps (`@kalka/scene-graph/css-model`) and this in step; declarations the
   * fields cannot hold stay here as written. Replaced, never changed in place.
   */
  style: CSSDeclarations
  /** On a breakpoint copy, the primary artboard's layer it mirrors; null elsewhere. */
  responsiveSource: string | null
  layoutGrids: LayoutGrid[]
  guides: CanvasGuide[]
  fillStyleId: string | null
  strokeStyleId: string | null
  textStyleId: string | null
  effectStyleId: string | null
  gridStyleId: string | null
  sharedStyleType: SharedStyleType | null
  opacity: number

  cornerRadius: number
  topLeftRadius: number
  topRightRadius: number
  bottomRightRadius: number
  bottomLeftRadius: number
  independentCorners: boolean
  cornerSmoothing: number

  visible: boolean
  locked: boolean
  clipsContent: boolean

  blendMode: BlendMode

  text: string
  fontSize: number
  fontFamily: string
  fontWeight: number
  italic: boolean
  textAlignHorizontal: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textDirection: TextDirection
  textLanguage: string | null
  textAlignVertical: TextAlignVertical
  textAutoResize: TextAutoResize
  textCase: TextCase
  textDecoration: TextDecoration
  textDecorationStyle: TextDecorationStyle
  textDecorationThickness: number | null
  textDecorationFills: Fill[]
  textDecorationSkipInk: boolean
  textUnderlineOffset: number | null
  leadingTrim: LeadingTrim
  lineHeight: number | null
  /** Whether `lineHeight` was set as a percentage of the font size; it still holds pixels. */
  lineHeightUnit: TextSpacingUnit
  letterSpacing: number
  /** Whether `letterSpacing` was set as a percentage of the font size; it still holds pixels. */
  letterSpacingUnit: TextSpacingUnit
  /** Space after each paragraph but the last, in pixels. */
  paragraphSpacing: number
  /** Indent of each paragraph's first line, in pixels. */
  paragraphIndent: number
  /** Space between the items of a list, in pixels, as Figma's list spacing; 0 sets none. */
  listSpacing: number
  /**
   * Each paragraph's list, one entry per line of `text`; empty when no paragraph is in a list.
   * Read it through `textListLines`, which fits it to the text's lines.
   */
  listLines: TextListLine[]
  maxLines: number | null

  styleRuns: StyleRun[]
  fontVariations: FontVariation[]
  fontFeatures: FontFeature[]

  horizontalConstraint: ConstraintType
  verticalConstraint: ConstraintType

  layoutMode: LayoutMode
  layoutDirection: LayoutDirection
  layoutWrap: LayoutWrap
  primaryAxisAlign: LayoutAlign
  counterAxisAlign: LayoutCounterAlign
  primaryAxisSizing: AxisSizingMode
  counterAxisSizing: AxisSizingMode
  itemSpacing: number
  counterAxisSpacing: number
  paddingTop: number
  paddingRight: number
  paddingBottom: number
  paddingLeft: number

  layoutPositioning: 'AUTO' | 'ABSOLUTE'
  layoutGrow: number
  layoutAlignSelf: LayoutAlignSelf

  vectorNetwork: VectorNetwork | null
  handleMirroring: HandleMirroring
  booleanOperation: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE' | undefined
  fillGeometry: GeometryPath[]
  strokeGeometry: GeometryPath[]

  arcData: ArcData | null

  strokeCap: StrokeCap
  strokeJoin: StrokeJoin
  dashPattern: number[]

  borderTopWeight: number
  borderRightWeight: number
  borderBottomWeight: number
  borderLeftWeight: number
  independentStrokeWeights: boolean

  /**
   * The weight and alignment a node keeps for its strokes, as Figma keeps them on the node: they
   * last while it has no strokes, and a stroke added to it takes them. Each stroke still carries
   * its own `weight` and `align`, which win while the node has strokes.
   */
  strokeWeight: number
  strokeAlign: Stroke['align']

  strokeMiterLimit: number
  /** The stroke's width along the path; empty draws it at its weight everywhere. */
  strokeWidthProfile: StrokeWidthPoint[]
  /** The brush the stroke is drawn with; null draws a plain stroke. */
  strokeBrush: StrokeBrush | null

  minWidth: number | null
  maxWidth: number | null
  minHeight: number | null
  maxHeight: number | null

  isMask: boolean
  maskType: MaskType
  maskIsOutline: boolean

  gridTemplateColumns: GridTrack[]
  gridTemplateRows: GridTrack[]
  gridColumnGap: number
  gridRowGap: number
  gridPosition: GridPosition | null
  /**
   * A grid child's horizontal place in its cell; its vertical place is `layoutAlignSelf`, as
   * `align-self` is in CSS grid.
   */
  gridChildHorizontalAlign: GridChildAlign

  counterAxisAlignContent: 'AUTO' | 'SPACE_BETWEEN'
  itemReverseZIndex: boolean
  strokesIncludedInLayout: boolean

  expanded: boolean
  textTruncation: 'DISABLED' | 'ENDING'
  autoRename: boolean

  pointCount: number
  starInnerRadius: number

  componentId: string | null
  instanceOverrides: InstanceOverrideState
  componentPropertyDefinitions: ComponentPropertyDefinition[]
  componentPropertyReferences: ComponentPropertyReference[]
  componentPropertyAssignments: Record<string, string>
  componentPropertyValues: Record<string, string>
  componentKey: string | null
  sourceLibraryKey: string | null
  publishId: string | null
  overrideKey: string | null
  sharedSymbolVersion: string | null
  publishedVersion: string | null
  librarySource: LibraryAssetSource | null
  isPublishable: boolean
  isSymbolPublishable: boolean
  /**
   * On an instance inside a component: its properties show on instances of that component,
   * as Figma's `isExposedInstance`.
   */
  isExposedInstance: boolean
  symbolDescription: string
  symbolLinks: SymbolLink[]
  variantPropSpecs: VariantPropSpec[]

  boundVariables: Record<string, string>
  /** Multipliers from bound numeric values to this occurrence's scene units. */
  variableBindingScales: Partial<Record<string, number>>
  /** Numeric units for new declarations owned by this node's occurrence scope. */
  variableAssignmentScales: Partial<Record<string, number>>
  /** Explicit coordinate scale relative to the containing component definition. */
  componentScale: number
  variableModes: VariableModeMap
  exportSettings: ExportSetting[]

  pluginData: PluginDataEntry[]
  pluginRelaunchData: PluginRelaunchDataEntry[]

  internalOnly: boolean

  flipX: boolean
  flipY: boolean

  textPicture: Uint8Array | null
  derivedTextGlyphs: DerivedTextGlyph[] | null
  /** Format-neutral layout path for text-on-path nodes. */
  textPathData: TextPathData | null
  /** Node-local box that maps textPathData into the node coordinate space. */
  textPathBox: Rect | null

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
  /** How the layer's video plays when presented; null plays it as Figma's defaults do. */
  videoPlayback: VideoPlayback | null
}

export type ComponentPropertyType = 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT'

/** `SLOT_CONTENT` marks a frame whose children are the slot's content. */
export type ComponentPropertyReferenceField = 'VISIBLE' | 'TEXT' | 'INSTANCE_SWAP' | 'SLOT_CONTENT'

export interface ComponentPropertyReference {
  propertyId: string
  field: ComponentPropertyReferenceField
}

/** Guidance for a slot property; Figma reports a breach but still accepts the content. */
export interface SlotSettings {
  minChildren?: number
  maxChildren?: number
  allowPreferredValuesOnly: boolean
  displayEmptyByDefault: boolean
  /** Content added to the slot fills its counter axis. */
  stretchChildOnInsert: boolean
}

/**
 * For a `SLOT` property, an instance assignment (whatever its value) means the instance owns
 * that slot's content: the slot frame's children in the instance, which component sync keeps.
 */
export interface ComponentPropertyDefinition {
  id: string
  name: string
  type: ComponentPropertyType
  defaultValue: string
  variantOptions?: string[]
  preferredValues?: string[]
  description?: string
  slotSettings?: SlotSettings
}

export type VariableType = 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN'
/**
 * An imported expression Kalka cannot evaluate, such as Figma's `VAR_MODE_LOOKUP`, kept as the
 * file wrote it so saving writes it back. `references` holds one entry per alias in `value`, in
 * the order the format walks them, and `null` where the alias names a variable this document does
 * not have. `modes` holds the mode id of each mode key in `value`, in the same walk order.
 */
export interface VariableUnsupportedExpression {
  expression: 'UNSUPPORTED'
  /** The function name the file gives, such as `VAR_MODE_LOOKUP`. */
  function: string
  value: Record<string, unknown>
  references: (string | null)[]
  modes: string[]
}
export type VariableValue =
  | Color
  | number
  | string
  | boolean
  | { aliasId: string }
  | VariableUnsupportedExpression
export type VariableModeMap = Record<string, string>

/** Property pickers a variable is offered in, as Figma names them. */
export const VARIABLE_SCOPES = [
  'ALL_SCOPES',
  'TEXT_CONTENT',
  'CORNER_RADIUS',
  'WIDTH_HEIGHT',
  'GAP',
  'ALL_FILLS',
  'FRAME_FILL',
  'SHAPE_FILL',
  'TEXT_FILL',
  'STROKE',
  'STROKE_FLOAT',
  'EFFECT_FLOAT',
  'EFFECT_COLOR',
  'OPACITY',
  'FONT_STYLE',
  'FONT_FAMILY',
  'FONT_SIZE',
  'LINE_HEIGHT',
  'LETTER_SPACING',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT',
  'FONT_VARIATIONS',
  'TRANSFORM'
] as const
export type VariableScope = (typeof VARIABLE_SCOPES)[number]

export const CODE_SYNTAX_PLATFORMS = ['WEB', 'ANDROID', 'iOS'] as const
export type CodeSyntaxPlatform = (typeof CODE_SYNTAX_PLATFORMS)[number]

/**
 * The CSS unit a numeric token is written in. Lengths (`px`, `rem`) stay in canvas pixels in
 * the document and convert only when written as CSS; the other units store the number as written.
 */
export const TOKEN_UNITS = ['none', 'px', 'rem', '%', 'ms', 's', 'deg'] as const
export type TokenUnit = (typeof TOKEN_UNITS)[number]

/** A mode value authored as raw CSS. `resolved` is the number the canvas drew for it. */
export interface TokenExpression {
  css: string
  resolved: number
}

export interface Variable {
  id: string
  name: string
  type: VariableType
  collectionId: string
  valuesByMode: Record<string, VariableValue>
  description: string
  hiddenFromPublishing: boolean
  /** Absent means every scope. */
  scopes?: VariableScope[]
  /**
   * Per-platform code snippets, as Figma's Dev Mode shows them. A `WEB` snippet of `--x` or
   * `var(--x)` names the token's CSS custom property; otherwise the name is derived.
   */
  codeSyntax?: Partial<Record<CodeSyntaxPlatform, string>>
  /** FLOAT only. Absent means inferred when written as CSS. */
  unit?: TokenUnit
  /** Raw CSS by mode id, for values a number cannot express (`clamp()`, `calc()`). */
  expressions?: Record<string, TokenExpression>
  pluginData?: PluginDataEntry[]
  /** Published library key (from NodeChange.key). Used for assetRef resolution in colorVar. */
  key?: string
  /** Published library version (from NodeChange.version). Used for assetRef resolution in colorVar. */
  version?: string
}

/** Scalar numeric node fields accepted by numeric property controls. */
export type NumericNodeProperty = {
  [K in keyof SceneNode]-?: SceneNode[K] extends number ? K : never
}[keyof SceneNode]

export interface VariableCollectionMode {
  modeId: string
  name: string
  /**
   * Where the mode applies in CSS: a selector (`[data-theme="dark"]`, `.compact`) or an
   * at-rule prelude (`@media (max-width: 640px)`). Absent means the default for its axis.
   */
  condition?: string
  /** Where Figma lists the mode, as the file saved it; Figma orders a collection's modes by it. */
  sortPosition?: string
}

export interface VariableCollection {
  id: string
  name: string
  /** The default mode comes first, as in Figma. */
  modes: VariableCollectionMode[]
  defaultModeId: string
  variableIds: string[]
  /**
   * The attribute that switches a mode with no condition of its own, `data-theme` for
   * `[data-theme="dark"]`. Absent means one named after the collection.
   */
  modeAttribute?: string
  pluginData?: PluginDataEntry[]
  /**
   * Published library key, for a collection the file copies from a library. Such a collection
   * belongs to the library: Figma lists it with the library's, not the file's own.
   */
  key?: string
  /** Published library version, which references by key carry with it. */
  version?: string
}

/** Whether a collection is a library's copy, which takes no variables or modes of the file's. */
export function isLibraryCollection(collection: Pick<VariableCollection, 'key'>): boolean {
  return !!collection.key
}

/** An HTML attribute name a stylesheet can select on unescaped: `data-theme`, `theme`. */
export const MODE_ATTRIBUTE_PATTERN = /^[A-Za-z_][\w-]*$/

export function isModeAttributeName(name: string): boolean {
  return name.length <= 100 && MODE_ATTRIBUTE_PATTERN.test(name)
}

/** Whether a paint draws an image: an image paint, or a video paint through its poster frame. */
export function drawsImage(paint: Pick<Fill, 'type' | 'imageHash'>): boolean {
  return paint.type === 'IMAGE' || (paint.type === 'VIDEO' && paint.imageHash !== undefined)
}
