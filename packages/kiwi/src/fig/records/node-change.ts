import type { Color, GUID, KiwiVideoPlayback, Matrix, Optional, Vector } from '../types'
import type {
  KiwiAnnotation,
  KiwiAnnotationMeasurement,
  KiwiDeveloperLink,
  KiwiSectionStatusInfo
} from './handoff'
import type { Effect, Paint } from './paint'
import type { TextData, TextFields } from './text'
import type { StyleReference, VariableFields } from './variables'

/** A record's parent, and its place among the parent's children as a sortable key. */
export interface ParentIndex {
  position: string
  guid: GUID
}

export type PluginData = Record<'pluginID' | 'key' | 'value', string>

export type PluginRelaunchData = Record<'pluginID' | 'command' | 'message', string> & {
  isDeleted: boolean
}

type Corner = `${'Top' | 'Bottom'}${'Left' | 'Right'}`
type StyledPart = 'Text' | 'Fill' | 'StrokeFill' | 'Effect' | 'Grid'
type AxisSizing = 'FIXED' | `RESIZE_TO_FIT${'' | '_WITH_IMPLICIT_SIZE'}`

/** An outline: its commands are a blob of the message, by index. */
type Geometry = { windingRule?: string; commandsBlob?: number }

/** Where a layer is, how it looks, and how it and its children are laid out. */
interface LayerFields
  extends
    Optional<
      number,
      | `rectangle${Corner}CornerRadius`
      | `stack${'' | 'Counter'}Spacing`
      | `stackPadding${'' | 'Right' | 'Bottom'}`
      | `stack${'Horizontal' | 'Vertical'}Padding`
      | 'cornerRadius'
      | 'cornerSmoothing'
      | 'opacity'
      | 'stackChildPrimaryGrow'
      | 'strokeWeight'
    >,
    Optional<
      string,
      | `${'horizontal' | 'vertical'}Constraint`
      | `stack${'Counter' | 'Primary'}AlignItems`
      | `stroke${'Align' | 'Cap' | 'Join'}`
      | 'blendMode'
      | 'maskType'
      | 'stackChildAlignSelf'
      | 'stackCounterAlign'
      | 'stackJustify'
      | 'stackPositioning'
      | 'stackWrap'
    >,
    Optional<
      boolean,
      | 'clipsContent'
      | 'frameMaskDisabled'
      | 'locked'
      | 'mask'
      | 'maskIsOutline'
      | 'rectangleCornerRadiiIndependent'
      | 'resizeToFit'
      | 'visible'
    >,
    Optional<Paint[], `${'fill' | 'stroke' | 'background'}Paints`>,
    Optional<StyleReference, `styleIdFor${StyledPart}`>,
    Optional<Partial<Record<'value', Vector>>, `${'min' | 'max'}Size`>,
    Optional<AxisSizing, `stack${'Primary' | 'Counter'}Sizing`> {
  size?: Vector
  transform?: Matrix
  effects?: Effect[]
  dashPattern?: number[]
  layoutGrids?: unknown[]
  stackMode?: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'
  booleanOperation?: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'XOR'
  vectorData?: unknown
  /** `styleID` picks the fills of one region of a vector network. */
  fillGeometry?: Array<Geometry & { styleID?: number }>
  strokeGeometry?: Geometry[]
}

/** What a layer does in a prototype. */
interface PrototypeFields
  extends
    Optional<
      string,
      'overlayBackgroundInteraction' | 'overlayPositionType' | 'scrollBehavior' | 'scrollDirection'
    >,
    Optional<unknown, 'prototypeDevice' | 'transitionInfo'> {
  prototypeInteractions?: unknown[]
  prototypeStartNodeID?: GUID
  prototypeStartingPoint?: Optional<string, 'name' | 'description' | 'position'>
  prototypeBackgroundColor?: Color
  overlayBackgroundAppearance?: { backgroundType?: string; backgroundColor?: Color }
  videoPlayback?: KiwiVideoPlayback
}

/**
 * One record of a message: a layer, page, style, variable or the document itself, with the
 * fields it sets. The schema has more than these; the rest are there under their names.
 */
export interface NodeChange
  extends
    LayerFields,
    PrototypeFields,
    TextFields,
    VariableFields,
    Optional<string, 'description' | 'name' | 'styleType' | 'symbolDescription' | 'type'>,
    Optional<boolean, 'internalOnly' | 'isPublishable' | 'isStateGroup'> {
  [field: string]: unknown
  guid?: GUID
  parentIndex?: ParentIndex
  phase?: 'CREATED' | 'REMOVED'
  textData?: TextData<NodeChange>
  /** The component an instance shows. */
  symbolData?: { symbolID: GUID }
  stateGroupPropertyValueOrders?: Array<{ property: string; values: string[] }>
  exportSettings?: unknown[]
  pluginData?: PluginData[]
  pluginRelaunchData?: PluginRelaunchData[]
  annotations?: KiwiAnnotation[]
  measurements?: KiwiAnnotationMeasurement[]
  sectionStatusInfo?: KiwiSectionStatusInfo
  developerRelatedLinks?: KiwiDeveloperLink[]
  /** On the document: its annotation categories, Figma's presets and its own. */
  annotationCategories?: unknown
  /** On the document: the layer Figma's Set as thumbnail chose. */
  thumbnailInfo?: { nodeID?: GUID; thumbnailVersion?: string }
  documentColorProfile?: 'SRGB' | 'DISPLAY_P3'
}

/** What a `.fig` file, a paste or a multiplayer update holds. */
export interface FigmaMessage extends Optional<
  number,
  'ackID' | 'reconnectSequenceNumber' | 'sessionID'
> {
  type: string
  nodeChanges?: NodeChange[]
  /** Bytes that records refer to by index. */
  blobs?: Array<Record<'bytes', Uint8Array>>
}
