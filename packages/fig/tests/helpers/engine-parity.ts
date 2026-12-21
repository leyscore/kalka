import { parseFigBuffer } from '#fig/archive'
import { nodeChangeToProps } from '#fig/node-change/index'
import { inflateSync, unzipSync } from 'fflate'

import { convertFigRecords } from '@kalka/engine'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { decompressFigKiwiData, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'

/**
 * The layer fields the engine's conversion writes so far. Each later part of the conversion
 * adds its fields here, and the parity tests then hold it to the JavaScript conversion.
 */
export const ENGINE_FIELDS = [
  // Type, name, place, flags.
  'nodeType',
  'name',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'flipX',
  'flipY',
  'opacity',
  'visible',
  'locked',
  'internalOnly',
  'blendMode',
  'booleanOperation',
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius',
  'independentCorners',
  'cornerSmoothing',
  'horizontalConstraint',
  'verticalConstraint',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'isMask',
  'maskType',
  'maskIsOutline',
  'expanded',
  'autoRename',
  'clipsContent',
  // Auto and grid layout.
  'layoutMode',
  'itemSpacing',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'primaryAxisSizing',
  'counterAxisSizing',
  'primaryAxisAlign',
  'counterAxisAlign',
  'layoutWrap',
  'counterAxisSpacing',
  'layoutPositioning',
  'layoutGrow',
  'layoutAlignSelf',
  'gridChildHorizontalAlign',
  'gridTemplateColumns',
  'gridTemplateRows',
  'gridColumnGap',
  'gridRowGap',
  'counterAxisAlignContent',
  'itemReverseZIndex',
  'strokesIncludedInLayout',
  'layoutDirection',
  'derivedLayout',
  // Layout grids and ruler guides.
  'layoutGrids',
  'guides',
  // Text, its font and its saved glyphs; text on a path grows its box to its lettering.
  'text',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'italic',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationSkipInk',
  'textUnderlineOffset',
  'leadingTrim',
  'lineHeight',
  'lineHeightUnit',
  'letterSpacing',
  'letterSpacingUnit',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'listLines',
  'maxLines',
  'fontVariations',
  'fontFeatures',
  'textTruncation',
  'textDirection',
  'derivedTextGlyphs',
  'textPathBox',
  // Paints, effects, shared styles and video playback.
  'fills',
  'strokes',
  'strokeWeight',
  'strokeAlign',
  'effects',
  'fillStyleId',
  'strokeStyleId',
  'textStyleId',
  'effectStyleId',
  'gridStyleId',
  'sharedStyleType',
  'videoPlayback',
  // Vector network, outlines and stroke shape.
  'vectorNetwork',
  'fillGeometry',
  'strokeGeometry',
  'arcData',
  'strokeCap',
  'strokeJoin',
  'dashPattern',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'independentStrokeWeights',
  'strokeMiterLimit',
  'strokeWidthProfile',
  'strokeBrush',
  // Components, component sets and instances.
  'componentId',
  'componentPropertyDefinitions',
  'componentPropertyReferences',
  'componentPropertyAssignments',
  'componentPropertyValues',
  'componentKey',
  'sourceLibraryKey',
  'publishId',
  'overrideKey',
  'sharedSymbolVersion',
  'publishedVersion',
  'isPublishable',
  'isSymbolPublishable',
  'isExposedInstance',
  'symbolDescription',
  'symbolLinks',
  'variantPropSpecs',
  // Variables.
  'boundVariables',
  'variableAssignmentScales',
  'variableBindingScales',
  'variableModes',
  // Prototype.
  'reactions',
  'overflowDirection',
  'scrollBehavior',
  'overlayPositionType',
  'overlayBackground',
  'overlayBackgroundInteraction',
  'prototypeStartingPoint',
  'prototypeDevice',
  'prototypeBackground'
] as const

/**
 * Whether two converted values are the same. Numbers may differ in their last bits, as the
 * engine's sine and arc tangent are not V8's.
 */
function same(left: unknown, right: unknown): boolean {
  // An outline's or a glyph's commands are the very blob both conversions read.
  if (left === right) return true
  if (typeof left === 'number' && typeof right === 'number') {
    if (Number.isNaN(left) || Number.isNaN(right)) return Number.isNaN(left) && Number.isNaN(right)
    return Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right))
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => same(item, right[index]))
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)])
    return [...keys].every((key) => same(Reflect.get(left, key), Reflect.get(right, key)))
  }
  return Object.is(left, right) || (left === undefined && right === undefined)
}

/** A `.fig` file's binary schema and decompressed message, as the engine takes them. */
function canvasParts(file: Uint8Array): { schema: Uint8Array; message: Uint8Array } {
  const canvas = parseFigKiwiChunks(file)
    ? file
    : Object.values(unzipSync(file, { filter: ({ name }) => name === 'canvas.fig' }))[0]
  const chunks = canvas ? parseFigKiwiChunks(canvas) : null
  if (!chunks || chunks.length < 2) throw new Error('No fig-kiwi canvas in the file')
  return { schema: inflateSync(chunks[0]), message: decompressFigKiwiData(chunks[1]) }
}

/**
 * Fields a later part of the conversion changes on some records, left out of the comparison
 * for those until the engine has that part: a text on a path that widens its box to the left or
 * top moves its outlines with it.
 */
function deferredFields(record: NodeChange): ReadonlySet<string> {
  return record.type === 'TEXT_PATH' ? new Set(['fillGeometry', 'strokeGeometry']) : new Set()
}

/** One field where the engine and the JavaScript conversion disagree. */
export interface EngineMismatch {
  record: number
  field: string
  javascript: unknown
  engine: unknown
}

/**
 * Converts every record of a `.fig` file with both conversions and lists where the engine's
 * fields differ, at most `limit` of them.
 */
export function engineMismatches(file: Uint8Array, limit = 20): EngineMismatch[] {
  const { schema, message } = canvasParts(file)
  const parsed = parseFigBuffer(file.slice().buffer)
  const converted = convertFigRecords(schema, message, parsed.blobs)
  if (!converted) throw new Error('The engine is not available')
  if (converted.length !== parsed.nodeChanges.length)
    throw new Error(`${converted.length} records converted, ${parsed.nodeChanges.length} decoded`)
  const mismatches: EngineMismatch[] = []
  for (const [index, record] of parsed.nodeChanges.entries()) {
    const expected: Record<string, unknown> = nodeChangeToProps(record, parsed.blobs)
    const actual = converted[index]
    const deferred = deferredFields(record)
    for (const field of ENGINE_FIELDS) {
      if (deferred.has(field) || same(expected[field], actual[field])) continue
      mismatches.push({ record: index, field, javascript: expected[field], engine: actual[field] })
      if (mismatches.length >= limit) return mismatches
    }
  }
  return mismatches
}
