import { compactKiwiMessage } from '@kalka/engine'

import { adoptHeader, compileSchema, type HeaderFields, type Schema } from '../schema-runtime'
import type { FigmaMessage } from './codec'

type Codec = ReturnType<typeof compileSchema>

interface MessageDecoder {
  decodeMessage(data: Uint8Array): unknown
}

/**
 * Fields that tie a record to more than itself: to a component, a shared style, a variable, its
 * grid, an image in the message's blobs, or the document's comments. A record holding none of
 * them anywhere is a layer as its own fields say.
 */
const LINKED_FIELDS = [
  'annotations',
  'assetRef',
  'colorVar',
  'componentPropAssignments',
  'componentPropDefs',
  'componentPropRefs',
  'dataBlob',
  'derivedSymbolData',
  'gridColumnAnchor',
  'gridColumns',
  'gridRowAnchor',
  'gridRows',
  'isSlotContent',
  'isStateGroup',
  'measurements',
  'parameterConsumptionMap',
  'prototypeStartNodeID',
  'sectionStatusInfo',
  'stateGroupPropertyValueOrders',
  'styleIdForEffect',
  'styleIdForFill',
  'styleIdForGrid',
  'styleIdForStrokeFill',
  'styleIdForText',
  'styleType',
  'symbolData',
  'variableConsumptionMap',
  'variantPropSpecs'
] as const

const HOLDS_ASSET_REFERENCE = 1
const HOLDS_LINK = 2

/** A message's records as bytes, for the engine to convert without decoding them. */
export interface FigRecordBytes {
  /** The binary schema the message is written in. */
  schema: Uint8Array
  message: Uint8Array
  /** Where the record starts in the message, by its index in `nodeChanges`. */
  start(index: number): number
  /** Whether the record at an index is a layer as its own fields say, tied to nothing else. */
  standsAlone(index: number): boolean
}

/** Set on a record header the engine read whole and found no library asset reference in. */
const NO_ASSET_REFERENCES = Symbol('no asset references')

/**
 * Whether a record may name a library asset (an `assetRef` anywhere inside it). False only for a
 * header the engine read and found none in, so a caller can skip decoding it whole to look.
 */
export function mayHoldAssetReferences(record: object): boolean {
  return Reflect.get(record, NO_ASSET_REFERENCES) !== true
}

/**
 * The message's record headers as `headerCodec` would decode them, built from the engine's
 * compacted copy of the message: the engine walks every record in Rust and copies only the kept
 * fields, so JavaScript decodes a message about a tenth the size and never skips the rest.
 * Each header still reads its whole record from `message` through `decodeWhole`.
 *
 * Undefined where the engine cannot run or cannot read the message, and for headers of any
 * type but the canvas's `NodeChange` records: the caller then decodes as it would without it.
 */
export function decodeCompactedHeaders(
  schema: Schema,
  schemaBytes: Uint8Array,
  message: Uint8Array,
  headers: HeaderFields,
  headerCodec: Codec
): { message: FigmaMessage; records: FigRecordBytes } | undefined {
  if (Object.keys(headers).length !== 1 || !Object.hasOwn(headers, 'NodeChange')) return undefined
  const keep = headers.NodeChange
  let compacted: ReturnType<typeof compactKiwiMessage>
  try {
    compacted = compactKiwiMessage({
      schema: schemaBytes,
      message,
      root: 'Message',
      records: 'nodeChanges',
      keep,
      watch: [['assetRef'], LINKED_FIELDS]
    })
  } catch {
    // A message the engine cannot read goes to the JavaScript decoder, which says why.
    return undefined
  }
  if (!compacted) return undefined
  const codec = compileSchema(schema) as MessageDecoder
  const result = codec.decodeMessage(compacted.message) as FigmaMessage
  const records = result.nodeChanges ?? []
  if (records.length !== compacted.starts.length) return undefined
  // Copies: the answer they are views of also holds the compacted message.
  const starts = compacted.starts.slice()
  const watched = compacted.watched.slice()
  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    adoptHeader(headerCodec, 'NodeChange', record, message, starts[index])
    if ((watched[index] & HOLDS_ASSET_REFERENCE) === 0)
      Reflect.defineProperty(record, NO_ASSET_REFERENCES, { value: true, enumerable: false })
  }
  return {
    message: result,
    records: {
      schema: schemaBytes,
      message,
      start: (index) => starts[index],
      standsAlone: (index) => (watched[index] & HOLDS_LINK) === 0
    }
  }
}
