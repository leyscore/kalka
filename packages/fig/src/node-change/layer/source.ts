import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import type { FigmaLayoutMetadata, SceneNode } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

type Source = SceneNode['source']

const LAYOUT_FIELDS = [
  'stackMode',
  'stackWrap',
  'stackPositioning',
  'stackReverseZIndex',
  'stackSpacing',
  'stackCounterSpacing',
  'bordersTakeSpace',
  'stackPadding',
  'stackPaddingRight',
  'stackPaddingBottom',
  'stackVerticalPadding',
  'stackHorizontalPadding',
  'stackPrimarySizing',
  'stackCounterSizing',
  'stackPrimaryAlignItems',
  'stackCounterAlignItems',
  'stackJustify',
  'stackCounterAlign',
  'stackChildPrimaryGrow',
  'stackChildAlignSelf'
] satisfies Array<keyof FigmaLayoutMetadata>

/**
 * Fields a layer keeps as the file has them, so saving writes back what Kalka has no field for,
 * or only an approximation of.
 */
export const FIGMA_RAW_NODE_FIELD_KEYS = [
  // Pages and the document
  'pageType',
  'isPageDivider',
  'guides',
  'backgroundColor',
  'backgroundPaints',
  'documentColorProfile',
  'annotationCategories',
  'slideThemeMap',
  // Paint, strokes and masks
  'fillPaints',
  'strokePaints',
  'effects',
  'blendMode',
  'mask',
  'maskType',
  'maskIsOutline',
  'strokeWeight',
  'strokeJoin',
  'miterLimit',
  'brushType',
  'scatterStrokeSettings',
  'borderStrokeWeightsIndependent',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'vectorData',
  'vectorOperationVersion',
  'fillGeometry',
  'strokeGeometry',
  // Size and grids
  'minSize',
  'maxSize',
  'targetAspectRatio',
  'layoutGrids',
  'gridRows',
  'gridRowsSizing',
  'gridRowAnchor',
  'gridRowSpan',
  'gridColumns',
  'gridColumnsSizing',
  'gridColumnAnchor',
  'gridColumnSpan',
  'gridChildHorizontalAlign',
  'gridChildVerticalAlign',
  // Text
  'textData',
  'derivedTextData',
  'textPathStart',
  'maxLines',
  'leadingTrim',
  'textAutoResize',
  'textAlignHorizontal',
  'textAlignVertical',
  'textUserLayoutVersion',
  'textExplicitLayoutVersion',
  'fontName',
  'fontSize',
  'fontVersion',
  'fontVariations',
  'fontVariantCommonLigatures',
  'fontVariantContextualLigatures',
  'toggledOnOTFeatures',
  'toggledOffOTFeatures',
  'semanticWeight',
  'semanticItalic',
  'lineHeight',
  'letterSpacing',
  'textTracking',
  'textDecorationStyle',
  'textDecorationFillPaints',
  'textDecorationThickness',
  'textUnderlineOffset',
  // Styles, variables and components
  'styleType',
  'styleIdForFill',
  'styleIdForStrokeFill',
  'styleIdForText',
  'styleIdForEffect',
  'styleIdForGrid',
  'variableConsumptionMap',
  'parameterConsumptionMap',
  'variableModeBySetMap',
  'componentPropDefs',
  'componentPropRefs',
  'componentPropAssignments',
  'isStateGroup',
  'stateGroupPropertyValueOrders',
  'variantPropSpecs',
  'key',
  'version',
  'userFacingVersion',
  'description',
  'sortPosition',
  'sourceLibraryKey',
  'detachedSymbolId',
  'isSoftDeleted',
  // Prototypes, handoff and export
  'prototypeStartNodeID',
  'prototypeInteractions',
  'transitionInfo',
  'handoffStatusMap',
  'sectionStatusInfo',
  'codeSyntax',
  'editInfo',
  'lockMode',
  'exportSettings'
] as const satisfies ReadonlyArray<keyof NodeChange>

/** Fields that hold the index of a blob of the file. */
const BLOB_FIELDS: ReadonlySet<string> = new Set(['commandsBlob', 'vectorNetworkBlob'])

/** The bytes of a blob, which a file read back from JSON holds as an object of numbers. */
function bytesOf(blob: Uint8Array | Record<string, number>): Uint8Array {
  return blob instanceof Uint8Array ? blob : Uint8Array.from(Object.values(blob))
}

/**
 * A copy of what a record holds that outlives the file: each blob's index gives way to its bytes,
 * under the name `export/saved.ts` finds them by. An index the file has no blob for stays.
 */
function detached(value: unknown, blobs: readonly Uint8Array[]): unknown {
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map((item) => detached(item, blobs))
  const copy: Record<string, unknown> = {}
  for (const [field, held] of Object.entries(value)) {
    const blob = BLOB_FIELDS.has(field) && typeof held === 'number' ? blobs.at(held) : undefined
    copy[field] = blob ? { __kalkaFigmaBlob: bytesOf(blob) } : detached(held, blobs)
  }
  return copy
}

function savedLayout(nc: NodeChange): FigmaLayoutMetadata {
  const layout: Record<string, unknown> = {}
  for (const field of LAYOUT_FIELDS) layout[field] = nc[field]
  return layout
}

/** What a layer inside an instance keeps: the rest is the component's. */
export function occurrenceSource(nc: NodeChange): Source {
  const source = createDefaultSourceMetadata()
  source.fig.layout = savedLayout(nc)
  return source
}

interface SavedSymbol {
  symbolOverrides?: unknown[]
  uniformScaleFactor?: number
}

/** The record as the file has it, beside the layer made from it. */
export function recordSource(nc: NodeChange, blobs: readonly Uint8Array[]): Source {
  const kept: Record<string, unknown> = {}
  for (const field of FIGMA_RAW_NODE_FIELD_KEYS)
    if (nc[field] !== undefined) kept[field] = detached(nc[field], blobs)

  const symbol = nc.symbolData as SavedSymbol | undefined
  const list = (saved: unknown) => detached(saved ?? [], blobs) as unknown[]
  const layoutVersion = nc.derivedSymbolDataLayoutVersion
  return {
    format: 'fig',
    id: nc.guid ? guidToString(nc.guid) : null,
    orderKey: nc.parentIndex?.position ?? null,
    editedFields: [],
    fig: {
      rawSize: nc.size ? { ...nc.size } : null,
      rawTransform: nc.transform ? { ...nc.transform } : null,
      rawNodeFields: kept,
      layout: savedLayout(nc),
      symbolOverrides: list(symbol?.symbolOverrides),
      componentPropAssignments: list(nc.componentPropAssignments),
      derivedSymbolData: list(nc.derivedSymbolData),
      derivedSymbolDataLayoutVersion: typeof layoutVersion === 'number' ? layoutVersion : null,
      uniformScaleFactor: symbol?.uniformScaleFactor ?? null
    }
  }
}
