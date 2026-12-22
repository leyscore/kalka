import { omitBy } from 'es-toolkit'

import { guidToString, isUnsetGuid } from '@kalka/kiwi/fig/guid'
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT,
  KALKA_PLUGIN_DATA,
  styleToWeight
} from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'
import { parseVariantName } from '@kalka/scene-graph/variant-name'
/* eslint-disable max-lines -- kiwi↔scene conversion helpers are tightly coupled */

import { importCanvasGuides } from './canvas-guides'
import { savedTextLayout } from './derived-text/data'
import { convertFigmaDerivedTextGlyphs } from './derived-text/glyphs'
import { convertFontFeatures } from './font/features'
import { convertFontVariations } from './font/variations'
import { convertGridContainer, mapGridChildAlign } from './grid'
import { importDevResources } from './handoff'
import { convertEffects, convertFills, convertStrokeAlign, convertStrokes } from './paint'
import { expandPathTextLayoutBox } from './path/text-layout'
import {
  extractBoundVariables,
  extractExportSettings,
  extractLibrarySource,
  extractHTMLElement,
  extractStyle,
  extractTextPathBox,
  extractPluginData,
  extractPluginRelaunchData,
  readNodeChangePluginData
} from './plugin-data'
import { importPrototypeFields } from './prototype'
import { importStrokeWidthProfile } from './stroke-width'
import { importStyleRuns } from './style/runs'
import { importListLines } from './text/lines'
import { convertLetterSpacing, convertLineHeight, mapTextDecoration } from './text/values'
import {
  alignGeometryWindingRules,
  resolveGeometryPaths,
  resolveVectorNetwork,
  resolveVectorStyleOverrideFills
} from './vector/geometry'
import { decodeVectorNetworkBlob, type StyleOverride } from './vector/network'
import { importVideoPlayback } from './video'

export { convertEffects, convertFills, convertStrokes, setVariableColorResolver } from './paint'
export { importStyleRuns } from './style/runs'
export { convertLetterSpacing, convertLineHeight, mapTextDecoration } from './text/values'
export { resolveGeometryPaths } from './vector/geometry'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type {
  SceneNode,
  NodeType,
  Fill,
  StrokeCap,
  StrokeJoin,
  LayoutMode,
  AxisSizingMode,
  LayoutAlign,
  LayoutAlignSelf,
  LayoutCounterAlign,
  ConstraintType,
  TextAutoResize,
  TextAlignVertical,
  TextCase,
  ArcData,
  LayoutGrid,
  SharedStyleType,
  VectorNetwork,
  ComponentPropertyDefinition,
  SlotSettings,
  ComponentPropertyReference,
  ComponentPropertyType,
  SymbolLink,
  VariantPropSpec,
  VariableModeMap,
  Vector
} from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

export { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import { numericVariableAssignmentScales, sourceVariableBindingScales } from './variable/bindings'
export { VARIABLE_BINDING_FIELDS, VARIABLE_BINDING_FIELDS_INVERSE } from './variable/bindings'

interface FigVariableModeMap {
  entries?: Array<{
    variableSetID?: { guid?: GUID }
    variableModeID?: GUID
  }>
}

function extractVariableModes(nc: NodeChange): VariableModeMap {
  const result: VariableModeMap = {}
  const modeMap = nc.variableModeBySetMap as FigVariableModeMap | undefined
  for (const entry of modeMap?.entries ?? []) {
    const collectionGuid = entry.variableSetID?.guid
    const modeGuid = entry.variableModeID
    if (!collectionGuid || !modeGuid) continue
    result[guidToString(collectionGuid)] = guidToString(modeGuid)
  }
  return result
}

const NODE_TYPE_MAP: Record<string, NodeType | 'DOCUMENT' | 'VARIABLE'> = {
  DOCUMENT: 'DOCUMENT',
  VARIABLE: 'VARIABLE',
  CANVAS: 'CANVAS',
  FRAME: 'FRAME',
  RECTANGLE: 'RECTANGLE',
  ROUNDED_RECTANGLE: 'ROUNDED_RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  TEXT: 'TEXT',
  LINE: 'LINE',
  STAR: 'STAR',
  REGULAR_POLYGON: 'POLYGON',
  VECTOR: 'VECTOR',
  BOOLEAN_OPERATION: 'BOOLEAN_OPERATION',
  GROUP: 'GROUP',
  SECTION: 'SECTION',
  COMPONENT: 'COMPONENT',
  COMPONENT_SET: 'COMPONENT_SET',
  INSTANCE: 'INSTANCE',
  SYMBOL: 'COMPONENT',
  CONNECTOR: 'CONNECTOR',
  SHAPE_WITH_TEXT: 'SHAPE_WITH_TEXT',
  // Map to TEXT while retaining a format-neutral text path for rendering/editing.
  TEXT_PATH: 'TEXT'
}

function mapNodeType(type?: string): NodeType | 'DOCUMENT' | 'VARIABLE' {
  if (type) return NODE_TYPE_MAP[type] ?? 'RECTANGLE'
  return 'RECTANGLE'
}

function mapBooleanOperation(nc: NodeChange): SceneNode['booleanOperation'] {
  if (nc.type !== 'BOOLEAN_OPERATION') return undefined
  const operation = nc.booleanOperation as NodeChange['booleanOperation'] | 'EXCLUDE' | undefined
  switch (operation) {
    case 'SUBTRACT':
    case 'INTERSECT':
      return operation
    case 'EXCLUDE':
    case 'XOR':
      return 'EXCLUDE'
    default:
      return 'UNION'
  }
}

function mapStackMode(mode?: string): LayoutMode {
  switch (mode) {
    case 'HORIZONTAL':
      return 'HORIZONTAL'
    case 'VERTICAL':
      return 'VERTICAL'
    case 'GRID':
      return 'GRID'
    default:
      return 'NONE'
  }
}

export function mapStackSizing(sizing?: string): AxisSizingMode {
  switch (sizing) {
    case 'RESIZE_TO_FIT':
    case 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE':
      return 'HUG'
    default:
      return 'FIXED'
  }
}

export function mapStackJustify(justify?: string): LayoutAlign {
  switch (justify) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'SPACE_BETWEEN':
    case 'SPACE_EVENLY':
      return 'SPACE_BETWEEN'
    default:
      return 'MIN'
  }
}

export function mapStackCounterAlign(align?: string): LayoutCounterAlign {
  switch (align) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'BASELINE':
      return 'BASELINE'
    default:
      return 'MIN'
  }
}

export function mapAlignSelf(align?: string): LayoutAlignSelf {
  switch (align) {
    case 'MIN':
      return 'MIN'
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'BASELINE':
      return 'BASELINE'
    default:
      return 'AUTO'
  }
}

function mapConstraint(c?: string): ConstraintType {
  switch (c) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'SCALE':
      return 'SCALE'
    default:
      return 'MIN'
  }
}

export function mapArcData(data?: Partial<ArcData>): ArcData | null {
  if (!data) return null
  return {
    startingAngle: data.startingAngle ?? 0,
    endingAngle: data.endingAngle ?? 2 * Math.PI,
    innerRadius: data.innerRadius ?? 0
  }
}

export function convertFigmaTransformProps(
  nc: NodeChange
): Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'> {
  const width = nc.size?.x ?? 100
  const height = nc.size?.y ?? 100

  let x = nc.transform?.m02 ?? 0
  let y = nc.transform?.m12 ?? 0
  let rotation = 0
  let flipX = false
  if (nc.transform) {
    const t = nc.transform
    const det = t.m00 * t.m11 - t.m01 * t.m10
    if (det < 0) flipX = true
    rotation = Math.atan2(t.m10, flipX ? t.m11 : t.m00) * (180 / Math.PI)

    // Scene nodes apply their reflection and rotation around the center. Decompose the Figma
    // matrix into that same linear transform, then recover the node translation so recomposing
    // it produces the original matrix. A line rotates around where it starts instead. Reflected rotations need their angle read from the
    // second row; treating them as ordinary rotations reverses connector instances by 180°.
    const radians = (rotation * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    const centerX = width / 2
    const centerY = height / 2
    const m00 = flipX ? -cos : cos
    const m01 = flipX ? sin : -sin
    const m10 = sin
    const m11 = cos
    if (nc.type === 'LINE') {
      x = t.m02 - (flipX ? width : 0)
      y = t.m12
    } else {
      x = t.m02 - centerX + m00 * centerX + m01 * centerY
      y = t.m12 - centerY + m10 * centerX + m11 * centerY
    }
  }

  return { x, y, width, height, rotation, flipX, flipY: false }
}

function convertCornerProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'cornerRadius'
  | 'topLeftRadius'
  | 'topRightRadius'
  | 'bottomRightRadius'
  | 'bottomLeftRadius'
  | 'independentCorners'
  | 'cornerSmoothing'
> {
  return {
    cornerRadius: nc.cornerRadius ?? 0,
    topLeftRadius: nc.rectangleTopLeftCornerRadius ?? nc.cornerRadius ?? 0,
    topRightRadius: nc.rectangleTopRightCornerRadius ?? nc.cornerRadius ?? 0,
    bottomRightRadius: nc.rectangleBottomRightCornerRadius ?? nc.cornerRadius ?? 0,
    bottomLeftRadius: nc.rectangleBottomLeftCornerRadius ?? nc.cornerRadius ?? 0,
    independentCorners: nc.rectangleCornerRadiiIndependent ?? false,
    cornerSmoothing: nc.cornerSmoothing ?? 0
  }
}

/**
 * Whether Figma laid the text out with this line height: lines that far apart, or one line that
 * tall. The line height each saved line reports is the font's own, whatever the text sets.
 */
function laidOutWithLineHeight(nc: NodeChange, lineHeight: number): boolean {
  const layout = savedTextLayout(nc)
  const lines = layout?.baselines ?? []
  const close = (value: number | undefined) =>
    value !== undefined && Math.abs(value - lineHeight) < 0.5
  if (lines.length > 1) return close((lines[1].lineY ?? 0) - (lines[0].lineY ?? 0))
  return lines.length === 1 && close(layout?.layoutSize?.y)
}

/**
 * The text's line height as Figma laid it out: the one it sets where the saved layout confirms
 * it, otherwise the one its saved lines report, which a style set later than the layout or a
 * percentage of the font's own height can leave the set value out of step with.
 *
 * A percentage, Figma's Auto (100%) included, is of the font's own line height, which the saved
 * lines report already applied; Figma spaces the lines that far apart rounded to whole pixels, so
 * a 12.5px face 1.3 em tall sets lines 16px apart, not 16.25.
 *
 * A text Kalka marked keeps what it sets, Auto included: its saved lines are as tall as their
 * tallest character, which is not the line height of a text of several sizes.
 */
function importedTextLineHeight(nc: NodeChange): number | null {
  const { value, units } = nc.lineHeight ?? { value: 100, units: 'PERCENT' }
  const declared =
    units === 'PERCENT' && value === 100 ? null : convertLineHeight(nc.lineHeight, nc.fontSize)
  if (readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.lineHeight)) return declared
  const derivedLineHeight = savedTextLayout(nc)?.baselines?.[0]?.lineHeight
  // Seen on text in a box; text set on a path keeps the height its line reports.
  const fontRelative = nc.type === 'TEXT' && units === 'PERCENT'
  if (fontRelative && derivedLineHeight !== undefined && Number.isFinite(derivedLineHeight))
    return Math.round(derivedLineHeight)
  if (declared !== null && laidOutWithLineHeight(nc, declared)) return declared
  if (derivedLineHeight !== undefined && Number.isFinite(derivedLineHeight))
    return derivedLineHeight
  return declared
}

type TextProps = Pick<
  SceneNode,
  | 'text'
  | 'fontSize'
  | 'fontFamily'
  | 'fontWeight'
  | 'italic'
  | 'textAlignHorizontal'
  | 'textAlignVertical'
  | 'textAutoResize'
  | 'textCase'
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationThickness'
  | 'textDecorationFills'
  | 'leadingTrim'
  | 'lineHeight'
  | 'lineHeightUnit'
  | 'letterSpacing'
  | 'letterSpacingUnit'
  | 'paragraphSpacing'
  | 'paragraphIndent'
  | 'listSpacing'
  | 'listLines'
  | 'maxLines'
  | 'styleRuns'
  | 'fontVariations'
  | 'fontFeatures'
  | 'textTruncation'
  | 'textDirection'
  | 'derivedLayout'
  | 'derivedTextGlyphs'
>

/** Null when the font decides, which an instance says with a zero that has no unit. */
function decorationLength(length: NodeChange['textUnderlineOffset']): number | null {
  if (!length || (length.units === 'RAW' && length.value === 0)) return null
  return length.value ?? null
}

function convertTextDecorationProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationThickness'
  | 'textDecorationFills'
  | 'textDecorationSkipInk'
  | 'textUnderlineOffset'
> {
  return {
    textDecoration: mapTextDecoration(nc.textDecoration as string),
    textDecorationStyle: (nc.textDecorationStyle ?? 'SOLID') as SceneNode['textDecorationStyle'],
    textDecorationThickness: decorationLength(nc.textDecorationThickness),
    textDecorationFills: convertFills(nc.textDecorationFillPaints),
    textDecorationSkipInk: nc.textDecorationSkipInk ?? true,
    textUnderlineOffset: decorationLength(nc.textUnderlineOffset)
  }
}

/** The units the text's spacing was set in, and its paragraphs' spacing, indent and lists. */
function convertTextParagraphs(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'lineHeightUnit'
  | 'letterSpacingUnit'
  | 'paragraphSpacing'
  | 'paragraphIndent'
  | 'listSpacing'
  | 'listLines'
> {
  const letterSpacingPercent = nc.letterSpacing?.units === 'PERCENT' && nc.letterSpacing.value !== 0
  return {
    // Figma's Auto is 100% of the font's own height; a percentage typed in is a multiple, RAW.
    lineHeightUnit: nc.lineHeight?.units === 'RAW' ? 'PERCENT' : 'PIXELS',
    letterSpacingUnit: letterSpacingPercent ? 'PERCENT' : 'PIXELS',
    paragraphSpacing: nc.paragraphSpacing ?? 0,
    paragraphIndent: nc.paragraphIndent ?? 0,
    listSpacing: nc.listSpacing ?? 0,
    listLines: importListLines(nc)
  }
}

function convertTextProps(nc: NodeChange, blobs: Uint8Array[]): TextProps {
  return {
    text: nc.textData?.characters ?? '',
    fontSize: nc.fontSize ?? 14,
    fontFamily: nc.fontName?.family ?? DEFAULT_FONT_FAMILY,
    fontWeight: styleToWeight(nc.fontName?.style ?? ''),
    italic: nc.fontName?.style.toLowerCase().includes('italic') ?? false,
    textAlignHorizontal: (nc.textAlignHorizontal ?? 'LEFT') as
      | 'LEFT'
      | 'CENTER'
      | 'RIGHT'
      | 'JUSTIFIED',
    textAlignVertical: (nc.textAlignVertical ?? 'TOP') as TextAlignVertical,
    textAutoResize: (nc.textAutoResize ?? 'NONE') as TextAutoResize,
    textCase: (nc.textCase ?? 'ORIGINAL') as TextCase,
    ...convertTextDecorationProps(nc),
    leadingTrim: (nc.leadingTrim ?? 'NONE') as SceneNode['leadingTrim'],
    lineHeight: importedTextLineHeight(nc),
    letterSpacing: convertLetterSpacing(nc.letterSpacing, nc.fontSize),
    ...convertTextParagraphs(nc),
    // An instance writes 0 to lift the limit its component sets.
    maxLines: (nc.maxLines || null) as number | null,
    styleRuns: importStyleRuns(nc),
    fontVariations: convertFontVariations(nc),
    fontFeatures: convertFontFeatures(nc),
    textTruncation: (nc.textTruncation as string) === 'ENDING' ? 'ENDING' : 'DISABLED',
    textDirection: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.textDirection) ?? 'AUTO',
    ...convertDerivedText(nc, blobs)
  }
}

function convertDerivedText(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<SceneNode, 'derivedLayout' | 'derivedTextGlyphs'> {
  const layout = savedTextLayout(nc)
  const layoutSize = layout?.layoutSize
  return {
    derivedLayout: layoutSize ? { width: layoutSize.x, height: layoutSize.y } : null,
    derivedTextGlyphs: convertFigmaDerivedTextGlyphs(layout, blobs, nc.textData?.characters ?? '')
  }
}

function convertLayoutPadding(
  nc: NodeChange
): Pick<SceneNode, 'paddingTop' | 'paddingBottom' | 'paddingLeft' | 'paddingRight'> {
  const basePadding = nc.stackPadding ?? 0
  return {
    paddingTop: nc.stackVerticalPadding ?? basePadding,
    paddingBottom: nc.stackPaddingBottom ?? basePadding,
    paddingLeft: nc.stackHorizontalPadding ?? basePadding,
    paddingRight: nc.stackPaddingRight ?? basePadding
  }
}

function visibleContainerDerivedLayout(
  nc: NodeChange,
  layoutMode: SceneNode['layoutMode'],
  primaryAxisSizing: SceneNode['primaryAxisSizing'],
  counterAxisSizing: SceneNode['counterAxisSizing']
): SceneNode['derivedLayout'] | undefined {
  const hasHugAxis = primaryAxisSizing === 'HUG' || counterAxisSizing === 'HUG'
  const hasVisiblePaint =
    (nc.fillPaints?.some((paint) => paint.visible !== false) ?? false) ||
    (nc.strokePaints?.some((paint) => paint.visible !== false) ?? false)
  if (layoutMode === 'NONE' || !hasHugAxis || !hasVisiblePaint) return undefined

  return {
    x: nc.transform?.m02 ?? 0,
    y: nc.transform?.m12 ?? 0,
    width: nc.size?.x ?? 100,
    height: nc.size?.y ?? 100
  }
}

function minimumSizeDimension(size: NodeChange['minSize'], axis: 'x' | 'y'): number | null {
  const value = size?.value?.[axis]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function maximumSizeDimension(size: NodeChange['maxSize'], axis: 'x' | 'y'): number | null {
  const value = size?.value?.[axis]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function convertLayoutProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'layoutMode'
  | 'itemSpacing'
  | 'paddingTop'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'paddingRight'
  | 'primaryAxisSizing'
  | 'counterAxisSizing'
  | 'primaryAxisAlign'
  | 'counterAxisAlign'
  | 'layoutWrap'
  | 'counterAxisSpacing'
  | 'layoutPositioning'
  | 'layoutGrow'
  | 'layoutAlignSelf'
  | 'counterAxisAlignContent'
  | 'itemReverseZIndex'
  | 'strokesIncludedInLayout'
  | 'layoutDirection'
  | 'gridChildHorizontalAlign'
> &
  Partial<
    Pick<SceneNode, 'gridTemplateColumns' | 'gridTemplateRows' | 'gridColumnGap' | 'gridRowGap'>
  > &
  Partial<Pick<SceneNode, 'derivedLayout'>> {
  const layoutMode = mapStackMode(nc.stackMode)
  const primaryAxisSizing =
    nc.stackPrimarySizing === undefined &&
    (layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL')
      ? 'HUG'
      : mapStackSizing(nc.stackPrimarySizing)
  const counterAxisSizing = mapStackSizing(nc.stackCounterSizing)
  const derivedLayout = visibleContainerDerivedLayout(
    nc,
    layoutMode,
    primaryAxisSizing,
    counterAxisSizing
  )

  return {
    layoutMode,
    itemSpacing: nc.stackSpacing ?? 0,
    ...convertLayoutPadding(nc),
    primaryAxisSizing,
    counterAxisSizing,
    primaryAxisAlign: mapStackJustify(nc.stackPrimaryAlignItems ?? nc.stackJustify),
    counterAxisAlign: mapStackCounterAlign(nc.stackCounterAlignItems ?? nc.stackCounterAlign),
    layoutWrap: nc.stackWrap === 'WRAP' ? 'WRAP' : 'NO_WRAP',
    // Figma saves NaN while the space between wrapped lines follows the item spacing.
    counterAxisSpacing: Number.isNaN(nc.stackCounterSpacing)
      ? (nc.stackSpacing ?? 0)
      : (nc.stackCounterSpacing ?? 0),
    layoutPositioning: nc.stackPositioning === 'ABSOLUTE' ? 'ABSOLUTE' : 'AUTO',
    layoutGrow: nc.stackChildPrimaryGrow ?? 0,
    // A grid child's place down its cell is its `align-self`.
    layoutAlignSelf:
      mapGridChildAlign(nc.gridChildVerticalAlign) === 'AUTO'
        ? mapAlignSelf(nc.stackChildAlignSelf)
        : mapGridChildAlign(nc.gridChildVerticalAlign),
    gridChildHorizontalAlign: mapGridChildAlign(nc.gridChildHorizontalAlign),
    ...convertGridContainer(nc, layoutMode),
    counterAxisAlignContent:
      (nc.stackCounterAlignContent as string) === 'SPACE_BETWEEN' ? 'SPACE_BETWEEN' : 'AUTO',
    itemReverseZIndex: (nc.stackReverseZIndex ?? false) as boolean,
    strokesIncludedInLayout: (nc.bordersTakeSpace ?? false) as boolean,
    layoutDirection: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.layoutDirection) ?? 'AUTO',
    ...(derivedLayout ? { derivedLayout } : {})
  }
}

function getVectorStrokeCap(nc: NodeChange): StrokeCap {
  // Per-vertex caps stay on the vector network; promoting one to the node
  // cap would put a head on both ends of a one-ended arrow.
  return (nc.strokeCap ?? 'NONE') as StrokeCap
}

function getVectorStrokeJoin(nc: NodeChange, vectorNetwork: VectorNetwork | null): StrokeJoin {
  return (nc.strokeJoin ??
    vectorNetwork?.vertices.find((v) => v.strokeJoin)?.strokeJoin ??
    'MITER') as StrokeJoin
}

function styleRefId(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('guid' in value)) return null
  const guid = value.guid
  if (!guid || typeof guid !== 'object') return null
  // The unset GUID denotes an explicitly cleared style reference.
  if (isUnsetGuid(guid as GUID)) return null
  return guidToString(guid as GUID)
}

function sharedStyleType(value: string | undefined): SharedStyleType | null {
  if (value === 'FILL' || value === 'TEXT' || value === 'EFFECT' || value === 'GRID') return value
  return null
}

function convertLayoutGrids(value: unknown): LayoutGrid[] {
  return Array.isArray(value) ? structuredClone(value as LayoutGrid[]) : []
}

function convertTextPathData(nc: NodeChange, blobs: Uint8Array[]): SceneNode['textPathData'] {
  if (nc.type !== 'TEXT_PATH') return null
  const vectorData = nc.vectorData as
    | {
        vectorNetworkBlob?: number
        normalizedSize?: Vector
        styleOverrideTable?: StyleOverride[]
      }
    | undefined
  const blobIndex = vectorData?.vectorNetworkBlob
  const normalizedSize = vectorData?.normalizedSize
  if (
    typeof blobIndex !== 'number' ||
    !normalizedSize ||
    normalizedSize.x <= 0 ||
    normalizedSize.y <= 0
  ) {
    return null
  }
  const blob = blobs[blobIndex]
  const textPathStart = nc.textPathStart as { tValue?: number; forward?: boolean } | undefined
  try {
    return {
      network: decodeVectorNetworkBlob(blob, vectorData.styleOverrideTable),
      normalizedSize: { x: normalizedSize.x, y: normalizedSize.y },
      tValue: textPathStart?.tValue ?? 0,
      forward: textPathStart?.forward ?? true
    }
  } catch {
    return null
  }
}

function convertVectorAndStrokeProps(nc: NodeChange, blobs: Uint8Array[]) {
  const vectorNetwork = resolveVectorNetwork(nc, blobs)
  const strokeCap = getVectorStrokeCap(nc)
  const strokeJoin = getVectorStrokeJoin(nc, vectorNetwork)
  const fillGeometry = alignGeometryWindingRules(
    resolveGeometryPaths(nc.fillGeometry, blobs, resolveVectorStyleOverrideFills(nc)),
    vectorNetwork
  )
  return {
    vectorNetwork,
    fillGeometry,
    strokeGeometry: resolveGeometryPaths(nc.strokeGeometry, blobs),
    arcData: mapArcData(nc.arcData as Partial<ArcData> | undefined),
    strokeCap,
    strokeJoin,
    dashPattern: nc.dashPattern ?? [],
    borderTopWeight: (nc.borderTopWeight ?? 0) as number,
    borderRightWeight: (nc.borderRightWeight ?? 0) as number,
    borderBottomWeight: (nc.borderBottomWeight ?? 0) as number,
    borderLeftWeight: (nc.borderLeftWeight ?? 0) as number,
    independentStrokeWeights: (nc.borderStrokeWeightsIndependent ?? false) as boolean,
    strokeMiterLimit: (nc.miterLimit ?? DEFAULT_STROKE_MITER_LIMIT) as number,
    strokeWidthProfile: importStrokeWidthProfile(nc),
    // Figma's own brushes are its assets; their outline comes in as stroke geometry.
    strokeBrush: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.strokeBrush) ?? null
  }
}

function resolveNodeType(nc: NodeChange): NodeType | 'DOCUMENT' | 'VARIABLE' {
  const nodeType = mapNodeType(nc.type)
  if (
    (nodeType === 'FRAME' && isComponentSet(nc)) ||
    readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.nodeType) === 'COMPONENT_SET'
  ) {
    return 'COMPONENT_SET'
  }
  // Figma stores plain groups as FRAME node-changes flagged with resizeToFit.
  // Auto-layout "hug" frames instead use stackPrimarySizing/stackCounterSizing and
  // always carry a stackMode, so guard on the absence of auto-layout — a real group
  // never has one. This keeps component-sets and auto-layout frames from being
  // misclassified as groups.
  if (
    nodeType === 'FRAME' &&
    nc.resizeToFit === true &&
    (nc.stackMode === undefined || nc.stackMode === 'NONE')
  ) {
    return 'GROUP'
  }
  return nodeType
}

/** A .fig file stores a vector mask as OUTLINE. */
function convertMaskType(maskType: NodeChange['maskType']): SceneNode['maskType'] {
  if (maskType === 'OUTLINE') return 'VECTOR'
  return (maskType ?? 'ALPHA') as SceneNode['maskType']
}

/** Fields whose saved NaN means something: wrapped lines spaced as the items are. */
const MEANINGFUL_NAN_FIELDS: ReadonlySet<string> = new Set(['stackCounterSpacing'])

/**
 * The record with each other top-level NaN or Infinity left out, so the layer takes the field's
 * default. Some writers save NaN stroke weights, and one non-finite size or position breaks the
 * bounds of a whole page. Nested values keep theirs: Figma saves Infinity for an axis without a
 * maximum size.
 */
function withFiniteNumbers(nc: NodeChange): NodeChange {
  const dropped = (value: unknown, key: string) =>
    typeof value === 'number' &&
    !Number.isFinite(value) &&
    !(Number.isNaN(value) && MEANINGFUL_NAN_FIELDS.has(key))
  if (!Object.keys(nc).some((key) => dropped(Reflect.get(nc, key), key))) return nc
  return omitBy(nc, dropped)
}

/** A record's layer fields, new for each call, so the caller may add to them. */
export interface ConvertedRecord {
  nodeType: NodeType | 'DOCUMENT' | 'VARIABLE'
  props: Partial<SceneNode>
}

/** The fields of a record with its type among them; `convertNodeChange` keeps the two apart. */
export function nodeChangeToProps(
  record: NodeChange,
  blobs: Uint8Array[],
  metadata: 'source' | 'occurrence' = 'source'
): Partial<SceneNode> & { nodeType: ConvertedRecord['nodeType'] } {
  const { nodeType, props } = convertNodeChange(record, blobs, metadata)
  return { nodeType, ...props }
}

export function convertNodeChange(
  record: NodeChange,
  blobs: Uint8Array[],
  metadata: 'source' | 'occurrence' = 'source'
): ConvertedRecord {
  const nc = withFiniteNumbers(record)
  const nodeType = resolveNodeType(nc)

  const vectorAndStrokeProps = convertVectorAndStrokeProps(nc, blobs)
  const textPathData = convertTextPathData(nc, blobs)

  const props: Partial<SceneNode> = {
    name: nc.name ?? nodeType,
    source:
      metadata === 'source' ? extractSourceMetadata(nc, blobs) : extractOccurrenceMetadata(nc),
    ...convertFigmaTransformProps(nc),
    opacity: nc.opacity ?? 1,
    visible: nc.visible ?? true,
    locked: nc.locked ?? false,
    internalOnly: nc.internalOnly === true || sharedStyleType(nc.styleType) !== null,
    blendMode: (nc.blendMode as Fill['blendMode']) ?? 'PASS_THROUGH',
    booleanOperation: mapBooleanOperation(nc),
    fills: convertFills(nc.fillPaints),
    strokes: convertStrokes(
      nc.strokePaints,
      nc.strokeWeight,
      nc.strokeAlign,
      vectorAndStrokeProps.strokeCap,
      vectorAndStrokeProps.strokeJoin,
      nc.dashPattern ?? []
    ),
    strokeWeight: nc.strokeWeight ?? DEFAULT_STROKE_WEIGHT,
    strokeAlign: convertStrokeAlign(nc.strokeAlign),
    effects: convertEffects(nc.effects),
    shader: readNodeChangePluginData(nc, KALKA_PLUGIN_DATA.shader) ?? null,
    ...extractHTMLElement(nc),
    ...extractStyle(nc),
    layoutGrids: convertLayoutGrids(nc.layoutGrids),
    guides: importCanvasGuides(nc.guides),
    fillStyleId: styleRefId(nc.styleIdForFill),
    strokeStyleId: styleRefId(nc.styleIdForStrokeFill),
    textStyleId: styleRefId(nc.styleIdForText),
    effectStyleId: styleRefId(nc.styleIdForEffect),
    gridStyleId: styleRefId(nc.styleIdForGrid),
    sharedStyleType: sharedStyleType(nc.styleType),
    ...convertCornerProps(nc),
    ...convertTextProps(nc, blobs),
    horizontalConstraint: mapConstraint(nc.horizontalConstraint as string),
    verticalConstraint: mapConstraint(nc.verticalConstraint as string),
    ...convertLayoutProps(nc),
    ...vectorAndStrokeProps,
    minWidth: minimumSizeDimension(nc.minSize, 'x'),
    maxWidth: maximumSizeDimension(nc.maxSize, 'x'),
    minHeight: minimumSizeDimension(nc.minSize, 'y'),
    maxHeight: maximumSizeDimension(nc.maxSize, 'y'),
    isMask: nc.mask ?? false,
    maskType: convertMaskType(nc.maskType),
    maskIsOutline: nc.maskIsOutline ?? false,
    expanded: true,
    autoRename: (nc.autoRename ?? true) as boolean,
    boundVariables: extractBoundVariables(nc),
    variableAssignmentScales: numericVariableAssignmentScales(),
    variableBindingScales: sourceVariableBindingScales(nc),
    variableModes: extractVariableModes(nc),
    exportSettings: extractExportSettings(nc),
    pluginData: extractPluginData(nc),
    librarySource: extractLibrarySource(nc),
    pluginRelaunchData: extractPluginRelaunchData(nc),
    clipsContent: nc.frameMaskDisabled === false && nc.resizeToFit !== true,
    componentId: extractSymbolId(nc),
    componentPropertyDefinitions: nodeType === 'INSTANCE' ? [] : extractComponentPropertyDefs(nc),
    componentPropertyReferences: extractComponentPropertyRefs(nc),
    componentPropertyAssignments: extractComponentPropertyAssignments(nc),
    componentPropertyValues: extractComponentPropertyValues(nc),
    ...extractComponentMetadata(nc),
    ...importPrototypeFields(nc),
    ...importVideoPlayback(nc),
    ...importDevResources(nc)
  }

  // See path/text-layout.ts — expand the layout box before node creation so
  // clipsContent parents don't shave overflowing path lettering at first paint.
  if (textPathData) expandPathTextLayoutBox(props, textPathData)
  // A saved Kalka doc carries the true textPathBox (reflow may have
  // scaled it); the expand-time reconstruction is only right for pristine
  // Figma exports. Plugin box is in pre-expansion local coords — expand's
  // shift is textPathBox.x/y by construction, so re-home it.
  const pluginBox = extractTextPathBox(nc)
  if (pluginBox && props.textPathBox) {
    props.textPathBox = {
      x: pluginBox.x + props.textPathBox.x,
      y: pluginBox.y + props.textPathBox.y,
      width: pluginBox.width,
      height: pluginBox.height
    }
  }
  return { nodeType, props }
}

const COMPONENT_PROP_TYPE_MAP: Record<string, ComponentPropertyType> = {
  VARIANT: 'VARIANT',
  TEXT: 'TEXT',
  BOOL: 'BOOLEAN',
  BOOLEAN: 'BOOLEAN',
  INSTANCE_SWAP: 'INSTANCE_SWAP',
  SLOT: 'SLOT'
}

function componentPropValueToString(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const propValue = value as {
    boolValue?: boolean
    textValue?: string | { characters?: string }
    guidValue?: GUID
  }
  if (typeof propValue.boolValue === 'boolean') return String(propValue.boolValue)
  if (typeof propValue.textValue === 'string') return propValue.textValue
  if (propValue.textValue && typeof propValue.textValue === 'object') {
    return propValue.textValue.characters ?? ''
  }
  return propValue.guidValue ? guidToString(propValue.guidValue) : ''
}

interface RawComponentPropDef {
  id?: GUID
  name?: string
  type?: string
  initialValue?: unknown
  description?: string
  preferredValues?: {
    stringValues?: string[]
    instanceSwapValues?: Array<{ key?: string }>
  }
  slotPropConfig?: {
    stretchChildOnInsert?: boolean
    displayByDefault?: boolean
    minChildren?: number
    maxChildren?: number
    allowPreferredValuesOnly?: boolean
  }
}

function slotSettings(config: NonNullable<RawComponentPropDef['slotPropConfig']>): SlotSettings {
  const settings: SlotSettings = {
    allowPreferredValuesOnly: config.allowPreferredValuesOnly ?? false,
    displayEmptyByDefault: config.displayByDefault ?? false,
    stretchChildOnInsert: config.stretchChildOnInsert ?? false
  }
  if (config.minChildren !== undefined) settings.minChildren = config.minChildren
  if (config.maxChildren !== undefined) settings.maxChildren = config.maxChildren
  return settings
}

interface RawComponentPropRef {
  defID?: GUID
  componentPropNodeField?: string | number
  isDeleted?: boolean
}

interface RawComponentPropValue {
  boolValue?: boolean
  textValue?: string | { characters?: string }
  guidValue?: GUID
}

interface RawComponentPropAssignment {
  defID?: GUID
  value?: RawComponentPropValue
  varValue?: {
    value?: {
      boolValue?: boolean
      textValue?: string
      textDataValue?: { characters?: string }
      symbolIdValue?: { guid?: GUID }
    }
  }
}

interface RawSymbolData {
  symbolOverrides?: unknown[]
  uniformScaleFactor?: number
}

function extractComponentPropertyDefs(nc: NodeChange): ComponentPropertyDefinition[] {
  const defs = nc.componentPropDefs as RawComponentPropDef[] | undefined
  if (!defs?.length) return []
  const result: ComponentPropertyDefinition[] = []
  for (const def of defs) {
    if (!def.id || !def.name) continue
    const propType = COMPONENT_PROP_TYPE_MAP[def.type ?? ''] ?? 'VARIANT'
    // A set saved without its values keeps their order apart, which Figma reads them in.
    const valueOrder = nc.stateGroupPropertyValueOrders?.find(
      (order) => order.property === def.name
    )?.values
    const definition: ComponentPropertyDefinition = {
      id: guidToString(def.id),
      name: def.name,
      type: propType,
      defaultValue: componentPropValueToString(def.initialValue),
      variantOptions:
        propType === 'VARIANT' ? (def.preferredValues?.stringValues ?? valueOrder) : undefined,
      preferredValues:
        propType === 'INSTANCE_SWAP' || propType === 'SLOT'
          ? def.preferredValues?.instanceSwapValues
              ?.map((value) => value.key)
              .filter((value): value is string => value !== undefined)
          : undefined
    }
    if (def.description) definition.description = def.description
    if (propType === 'SLOT' && def.slotPropConfig)
      definition.slotSettings = slotSettings(def.slotPropConfig)
    result.push(definition)
  }
  return result
}

function extractComponentPropertyRefs(nc: NodeChange): ComponentPropertyReference[] {
  const refs = nc.componentPropRefs as RawComponentPropRef[] | undefined
  if (!refs?.length) return []
  const fieldMap: Record<string, ComponentPropertyReference['field'] | undefined> = {
    '0': 'VISIBLE',
    '1': 'TEXT',
    '2': 'INSTANCE_SWAP',
    '4': 'SLOT_CONTENT',
    VISIBLE: 'VISIBLE',
    TEXT_DATA: 'TEXT',
    OVERRIDDEN_SYMBOL_ID: 'INSTANCE_SWAP',
    SLOT_CONTENT_ID: 'SLOT_CONTENT'
  }
  return refs.flatMap((ref) => {
    const field = fieldMap[String(ref.componentPropNodeField)]
    return ref.defID && field && !ref.isDeleted
      ? [{ propertyId: guidToString(ref.defID), field }]
      : []
  })
}

function componentPropertyAssignmentValue(assignment: RawComponentPropAssignment): string {
  if (
    assignment.value &&
    (assignment.value.boolValue !== undefined ||
      assignment.value.textValue !== undefined ||
      assignment.value.guidValue !== undefined)
  ) {
    return componentPropValueToString(assignment.value)
  }
  const variableValue = assignment.varValue?.value
  if (variableValue?.symbolIdValue?.guid) return guidToString(variableValue.symbolIdValue.guid)
  if (variableValue?.boolValue !== undefined) return String(variableValue.boolValue)
  if (variableValue?.textValue !== undefined) return variableValue.textValue
  return variableValue?.textDataValue?.characters ?? ''
}

function extractComponentPropertyAssignments(nc: NodeChange): Record<string, string> {
  const assignments = nc.componentPropAssignments as RawComponentPropAssignment[] | undefined
  if (!assignments?.length) return {}
  return Object.fromEntries(
    assignments.flatMap((assignment) =>
      assignment.defID
        ? [[guidToString(assignment.defID), componentPropertyAssignmentValue(assignment)]]
        : []
    )
  )
}

function extractVariantPropSpecs(nc: NodeChange): VariantPropSpec[] {
  const specs = nc.variantPropSpecs as Array<{ propDefId?: GUID; value?: string }> | undefined
  if (!specs?.length) return []
  return specs
    .filter((spec): spec is { propDefId: GUID; value?: string } => !!spec.propDefId)
    .map((spec) => ({ propDefId: guidToString(spec.propDefId), value: spec.value ?? '' }))
}

function extractComponentPropertyValues(nc: NodeChange): Record<string, string> {
  const specs = extractVariantPropSpecs(nc)
  const defs = new Map(extractComponentPropertyDefs(nc).map((def) => [def.id, def.name]))
  if (specs.length > 0 && defs.size > 0) {
    const values: Record<string, string> = {}
    for (const spec of specs) values[defs.get(spec.propDefId) ?? spec.propDefId] = spec.value
    return values
  }

  const name = nc.name
  if (!name?.includes('=')) return {}
  return parseVariantName(name)
}

type ComponentMetadataProps = Pick<
  SceneNode,
  | 'componentKey'
  | 'sourceLibraryKey'
  | 'publishId'
  | 'overrideKey'
  | 'sharedSymbolVersion'
  | 'publishedVersion'
  | 'isPublishable'
  | 'isSymbolPublishable'
  | 'isExposedInstance'
  | 'symbolDescription'
  | 'symbolLinks'
  | 'variantPropSpecs'
>

/** Null for a missing GUID and for the unset GUID, which many layers share and names none. */
function guidToStringOrNull(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const guid = value as Partial<GUID>
  if (typeof guid.sessionID !== 'number' || typeof guid.localID !== 'number') return null
  const parsed = { sessionID: guid.sessionID, localID: guid.localID }
  return isUnsetGuid(parsed) ? null : guidToString(parsed)
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function booleanOrFalse(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false
}

function extractComponentMetadata(nc: NodeChange): ComponentMetadataProps {
  const symbolLinks = (nc.symbolLinks as Array<Partial<SymbolLink>> | undefined) ?? []
  return {
    componentKey: stringOrNull(nc.componentKey),
    sourceLibraryKey: stringOrNull(nc.sourceLibraryKey),
    publishId: guidToStringOrNull(nc.publishID),
    overrideKey: guidToStringOrNull(nc.overrideKey),
    sharedSymbolVersion: stringOrNull(nc.sharedSymbolVersion),
    publishedVersion: stringOrNull(nc.publishedVersion),
    isPublishable: booleanOrFalse(nc.isPublishable),
    isSymbolPublishable: booleanOrFalse(nc.isSymbolPublishable),
    isExposedInstance: booleanOrFalse(nc.propsAreBubbled),
    // A style keeps its description as `description` only; a component keeps it in both.
    symbolDescription: stringOrEmpty(nc.symbolDescription ?? nc.description),
    symbolLinks: symbolLinks
      .filter((link): link is SymbolLink => typeof link.uri === 'string')
      .map((link) => ({
        uri: link.uri,
        displayName: link.displayName,
        displayText: link.displayText
      })),
    variantPropSpecs: extractVariantPropSpecs(nc)
  }
}

function isComponentSet(nc: NodeChange): boolean {
  const defs = nc.componentPropDefs as Array<{ type?: string }> | undefined
  if (!defs?.length) return false
  return defs.some((d) => d.type === 'VARIANT')
}

function extractFigmaLayoutMetadata(nc: NodeChange): SceneNode['source']['fig']['layout'] {
  return {
    stackMode: nc.stackMode,
    stackSpacing: nc.stackSpacing,
    stackPadding: nc.stackPadding,
    stackPaddingRight: nc.stackPaddingRight,
    stackPaddingBottom: nc.stackPaddingBottom,
    stackCounterAlign: nc.stackCounterAlign,
    stackJustify: nc.stackJustify,
    stackCounterAlignItems: nc.stackCounterAlignItems,
    stackPrimaryAlignItems: nc.stackPrimaryAlignItems,
    stackPrimarySizing: nc.stackPrimarySizing,
    stackCounterSizing: nc.stackCounterSizing,
    stackVerticalPadding: nc.stackVerticalPadding,
    stackHorizontalPadding: nc.stackHorizontalPadding,
    stackWrap: nc.stackWrap,
    stackPositioning: nc.stackPositioning,
    stackChildPrimaryGrow: nc.stackChildPrimaryGrow,
    stackChildAlignSelf: nc.stackChildAlignSelf,
    stackCounterSpacing: nc.stackCounterSpacing,
    bordersTakeSpace: nc.bordersTakeSpace as boolean | undefined,
    stackReverseZIndex: nc.stackReverseZIndex as boolean | undefined
  }
}

function extractOccurrenceMetadata(nc: NodeChange): SceneNode['source'] {
  const source = createDefaultSourceMetadata()
  source.fig.layout = extractFigmaLayoutMetadata(nc)
  return source
}

function extractSourceMetadata(nc: NodeChange, blobs: Uint8Array[]): SceneNode['source'] {
  return {
    format: 'fig',
    id: nc.guid ? guidToString(nc.guid) : null,
    orderKey: nc.parentIndex?.position ?? null,
    editedFields: [],
    fig: {
      ...extractFigmaRawGeometry(nc, blobs),
      ...extractFigmaSymbolMetadata(nc, blobs),
      layout: extractFigmaLayoutMetadata(nc)
    }
  }
}

export function sortChildren(
  children: string[],
  parentNc: NodeChange,
  nodeMap: Map<string, NodeChange>
): void {
  // Always sort by parentIndex.position first (canonical tree order)
  const stackMode = parentNc.stackMode as string | undefined
  const isHorizontal = stackMode === 'HORIZONTAL'
  const isVertical = stackMode === 'VERTICAL'

  children.sort((a, b) => {
    const aPos = nodeMap.get(a)?.parentIndex?.position ?? ''
    const bPos = nodeMap.get(b)?.parentIndex?.position ?? ''
    // Primary sort: parentIndex.position (exact tree order)
    if (aPos < bPos) return -1
    if (aPos > bPos) return 1

    // Tiebreaker for auto-layout: sort by transform position
    if (isHorizontal || isVertical) {
      const axis = isHorizontal ? 'm02' : 'm12'
      const aT = nodeMap.get(a)?.transform?.[axis] ?? 0
      const bT = nodeMap.get(b)?.transform?.[axis] ?? 0
      if (aT !== bT) return aT - bT
    }

    return 0
  })
}

interface PreservedFigmaBlob {
  __kalkaFigmaBlob: Uint8Array
}

function preserveFigmaPayloadBlobs(value: unknown, blobs: Uint8Array[]): unknown {
  if (value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map((item) => preserveFigmaPayloadBlobs(item, blobs))
  if (!value || typeof value !== 'object') return value
  const result: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if ((key === 'commandsBlob' || key === 'vectorNetworkBlob') && typeof child === 'number') {
      const blob: unknown = blobs[child]
      if (blob == null) {
        result[key] = child
      } else {
        result[key] = {
          __kalkaFigmaBlob:
            blob instanceof Uint8Array
              ? blob
              : new Uint8Array(Object.values(blob as Record<string, number>))
        } satisfies PreservedFigmaBlob
      }
    } else {
      result[key] = preserveFigmaPayloadBlobs(child, blobs)
    }
  }
  return result
}

export const FIGMA_RAW_NODE_FIELD_KEYS = [
  'styleIdForFill',
  'styleIdForStrokeFill',
  'styleIdForText',
  'styleIdForEffect',
  'styleIdForGrid',
  'styleType',
  'componentPropAssignments',
  'backgroundPaints',
  'layoutGrids',
  'exportSettings',
  'componentPropDefs',
  'componentPropRefs',
  'variantPropSpecs',
  'stateGroupPropertyValueOrders',
  'isStateGroup',
  'version',
  'sourceLibraryKey',
  'userFacingVersion',
  'description',
  'key',
  'sortPosition',
  'detachedSymbolId',
  'documentColorProfile',
  'variableConsumptionMap',
  'variableModeBySetMap',
  'parameterConsumptionMap',
  'editInfo',
  'backgroundColor',
  'blendMode',
  'pageType',
  'isPageDivider',
  'guides',
  'handoffStatusMap',
  'annotationCategories',
  'miterLimit',
  'mask',
  'maskType',
  'maskIsOutline',
  'strokeWeight',
  'strokeJoin',
  'borderStrokeWeightsIndependent',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'minSize',
  'maxSize',
  'targetAspectRatio',
  'gridRows',
  'gridColumns',
  'gridRowAnchor',
  'gridColumnAnchor',
  'gridRowSpan',
  'gridColumnSpan',
  'gridColumnsSizing',
  'gridRowsSizing',
  'gridChildVerticalAlign',
  'gridChildHorizontalAlign',
  'textAutoResize',
  'textAlignHorizontal',
  'textAlignVertical',
  'textData',
  'lineHeight',
  'fontName',
  'fontSize',
  'letterSpacing',
  'textTracking',
  'fontVersion',
  'textUserLayoutVersion',
  'textExplicitLayoutVersion',
  'fontVariations',
  'fontVariantCommonLigatures',
  'fontVariantContextualLigatures',
  'toggledOnOTFeatures',
  'toggledOffOTFeatures',
  'leadingTrim',
  'textDecorationFillPaints',
  'textUnderlineOffset',
  'textDecorationThickness',
  'textDecorationStyle',
  'semanticWeight',
  'semanticItalic',
  'maxLines',
  'textPathStart',
  'derivedTextData',
  'fillPaints',
  'strokePaints',
  'effects',
  'sectionStatusInfo',
  'prototypeStartNodeID',
  'prototypeInteractions',
  'transitionInfo',
  'codeSyntax',
  'lockMode',
  'slideThemeMap',
  'isSoftDeleted',
  'brushType',
  'scatterStrokeSettings',
  'vectorOperationVersion',
  'vectorData',
  'fillGeometry',
  'strokeGeometry'
] as const satisfies readonly (keyof NodeChange)[]

function extractFigmaRawGeometry(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<SceneNode['source']['fig'], 'rawSize' | 'rawTransform' | 'rawNodeFields'> {
  const rawNodeFields: Record<string, unknown> = {}
  for (const key of FIGMA_RAW_NODE_FIELD_KEYS) {
    const value = nc[key]
    if (value !== undefined) rawNodeFields[key] = preserveFigmaPayloadBlobs(value, blobs)
  }
  return {
    rawSize: nc.size ? { ...nc.size } : null,
    rawTransform: nc.transform ? { ...nc.transform } : null,
    rawNodeFields
  }
}

function extractFigmaSymbolMetadata(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<
  SceneNode['source']['fig'],
  | 'symbolOverrides'
  | 'componentPropAssignments'
  | 'derivedSymbolData'
  | 'derivedSymbolDataLayoutVersion'
  | 'uniformScaleFactor'
> {
  const sd = nc.symbolData as RawSymbolData | undefined
  return {
    symbolOverrides: preserveFigmaPayloadBlobs(sd?.symbolOverrides ?? [], blobs) as unknown[],
    componentPropAssignments: preserveFigmaPayloadBlobs(
      nc.componentPropAssignments ?? [],
      blobs
    ) as unknown[],
    derivedSymbolData: preserveFigmaPayloadBlobs(nc.derivedSymbolData ?? [], blobs) as unknown[],
    derivedSymbolDataLayoutVersion:
      typeof nc.derivedSymbolDataLayoutVersion === 'number'
        ? nc.derivedSymbolDataLayoutVersion
        : null,
    uniformScaleFactor: typeof sd?.uniformScaleFactor === 'number' ? sd.uniformScaleFactor : null
  }
}

function extractSymbolId(nc: NodeChange): string {
  const sd = nc.symbolData as { symbolID?: GUID } | undefined
  if (!sd?.symbolID) return ''
  return guidToString(sd.symbolID)
}
