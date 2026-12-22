import { omitBy } from 'es-toolkit/object'

import type { FigmaSourcePayload, SceneNode } from '@kalka/scene-graph'

type Source = SceneNode['source']

/** A layer with what it was read from, and the fields edited since when any are recorded. */
interface FigmaSourceCarrier {
  source: Omit<Source, 'editedFields'> & Partial<Pick<Source, 'editedFields'>>
}

/** The text Figma saved laid out, which no longer holds once a layer's text looks different. */
const LAID_OUT_TEXT = [
  'textData',
  'derivedTextData',
  'textUserLayoutVersion',
  'textExplicitLayoutVersion'
]
/** The outlines Figma saved for a layer's strokes. */
const STROKE_OUTLINES = ['strokeGeometry', 'vectorData']

const BORDER_WEIGHTS = [
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight'
]

/** Layer fields a record keeps under their own name. */
const SAME_NAME = [
  'effects',
  'blendMode',
  'layoutGrids',
  'guides',
  'exportSettings',
  'cornerRadius',
  'cornerSmoothing',
  'maskType',
  'maskIsOutline',
  'variantPropSpecs',
  'gridColumnGap',
  'gridRowGap',
  'gridChildHorizontalAlign'
]

/** Text fields a record keeps under their own name, beside the text laid out with them. */
const TEXT_SAME_NAME = [
  'fontSize',
  'textAlignHorizontal',
  'textAlignVertical',
  'lineHeight',
  'textAutoResize',
  'textDecorationStyle',
  'textDecorationThickness',
  'textUnderlineOffset',
  'leadingTrim',
  'maxLines',
  'fontVariations'
]

/** What else a record keeps of a text field, beside the text laid out with it. */
const TEXT_RENAMED: Record<string, string[]> = {
  text: [],
  styleRuns: [],
  fontFamily: ['fontName', 'fontVersion'],
  fontWeight: ['semanticWeight'],
  italic: ['semanticItalic'],
  letterSpacing: ['letterSpacing', 'textTracking'],
  textDecorationFills: ['textDecorationFillPaints'],
  fontFeatures: [
    'fontVariantCommonLigatures',
    'fontVariantContextualLigatures',
    'toggledOnOTFeatures',
    'toggledOffOTFeatures'
  ]
}

/** What a record keeps of a stroke field, beside the outlines drawn with it. */
const STROKE_FIELDS: Record<string, string[]> = {
  ...Object.fromEntries(BORDER_WEIGHTS.map((field) => [field, [field]])),
  independentStrokeWeights: ['borderStrokeWeightsIndependent', ...BORDER_WEIGHTS],
  strokeWeight: ['strokeWeight'],
  strokeAlign: ['strokeAlign'],
  strokeJoin: ['strokeJoin'],
  strokeMiterLimit: ['miterLimit'],
  strokeCap: [],
  dashPattern: [],
  strokeWidthProfile: ['variableWidthPoints'],
  strokeBrush: ['brushType', 'scatterStrokeSettings']
}

const cornerFields = (corner: string) => [
  `rectangle${corner}CornerRadius`,
  'rectangleCornerRadiiIndependent'
]

/** Fields a record keeps under other names, or in several fields. */
const RENAMED: Record<string, string[]> = {
  fills: ['fillPaints', 'backgroundPaints', 'backgroundColor'],
  strokes: ['strokePaints'],
  fillStyleId: ['styleIdForFill'],
  strokeStyleId: ['styleIdForStrokeFill'],
  textStyleId: ['styleIdForText'],
  effectStyleId: ['styleIdForEffect'],
  gridStyleId: ['styleIdForGrid'],
  independentCorners: ['rectangleCornerRadiiIndependent'],
  topLeftRadius: cornerFields('TopLeft'),
  topRightRadius: cornerFields('TopRight'),
  bottomLeftRadius: cornerFields('BottomLeft'),
  bottomRightRadius: cornerFields('BottomRight'),
  minWidth: ['minSize'],
  minHeight: ['minSize'],
  maxWidth: ['maxSize'],
  maxHeight: ['maxSize'],
  vectorNetwork: ['vectorData', 'fillGeometry', 'strokeGeometry'],
  fillGeometry: ['fillGeometry', 'vectorData'],
  strokeGeometry: STROKE_OUTLINES,
  isMask: ['mask'],
  // A set's saved value order lists the values its properties had; preferred values replace it.
  componentPropertyDefinitions: ['componentPropDefs', 'stateGroupPropertyValueOrders'],
  componentPropertyReferences: ['componentPropRefs'],
  componentPropertyAssignments: ['componentPropAssignments'],
  // A variant's specs are written from its values.
  componentPropertyValues: ['variantPropSpecs'],
  symbolDescription: ['description'],
  gridTemplateColumns: ['gridColumns', 'gridColumnsSizing'],
  gridTemplateRows: ['gridRows', 'gridRowsSizing'],
  gridPosition: ['gridColumnAnchor', 'gridRowAnchor', 'gridColumnSpan', 'gridRowSpan'],
  // Edited interactions are written from the layer's, without what Kalka does not play.
  reactions: ['prototypeInteractions']
}

/** The fields of a saved record that editing each field of a layer leaves out of date. */
const RAW_FIELDS_OF: ReadonlyMap<string, readonly string[]> = new Map([
  ...SAME_NAME.map((field) => [field, [field]] as const),
  ...TEXT_SAME_NAME.map((field) => [field, [field, ...LAID_OUT_TEXT]] as const),
  ...Object.entries(TEXT_RENAMED).map(
    ([field, raw]) => [field, [...raw, ...LAID_OUT_TEXT]] as const
  ),
  ...Object.entries(STROKE_FIELDS).map(
    ([field, raw]) => [field, [...raw, ...STROKE_OUTLINES]] as const
  ),
  ...Object.entries(RENAMED)
])

const SIZE_FIELDS = ['width', 'height']
const TRANSFORM_FIELDS = ['x', 'y', 'rotation', 'flipX', 'flipY']

export function staleFigmaRawFields(editedFields: readonly string[] = []): ReadonlySet<string> {
  return new Set(editedFields.flatMap((field) => RAW_FIELDS_OF.get(field) ?? []))
}

/** The fields of a layer's saved record that still hold, those no edit has replaced. */
export function effectiveFigmaRawNodeFields({ source }: FigmaSourceCarrier) {
  const { rawNodeFields } = source.fig
  const stale = staleFigmaRawFields(source.editedFields)
  return stale.size > 0 ? omitBy(rawNodeFields, (_, field) => stale.has(field)) : rawNodeFields
}

/** What of a layer's saved record still holds, with its box once neither side was edited. */
export function effectiveFigmaSourcePayload(node: FigmaSourceCarrier): FigmaSourcePayload {
  const { fig, editedFields = [] } = node.source
  const edited = (fields: string[]) => editedFields.some((field) => fields.includes(field))
  return {
    ...fig,
    rawNodeFields: effectiveFigmaRawNodeFields(node),
    rawSize: edited(SIZE_FIELDS) ? null : fig.rawSize,
    rawTransform: edited(TRANSFORM_FIELDS) ? null : fig.rawTransform
  }
}

/** One field of a layer's saved record, unless an edit has replaced it. */
export function readEffectiveFigmaRawField({ source }: FigmaSourceCarrier, field: string): unknown {
  const value = source.fig.rawNodeFields[field]
  // Most layers lack most fields; only a field they have can have been made stale by an edit.
  if (value === undefined || staleFigmaRawFields(source.editedFields).has(field)) return undefined
  return value
}
