import { compactKiwiMessage } from '@kalka/engine'

import { adoptHeader, compileSchema, type HeaderFields, type Schema } from '../schema-runtime'
import type { FigmaMessage } from './codec'

type Codec = ReturnType<typeof compileSchema>

interface MessageDecoder {
  decodeMessage(data: Uint8Array): unknown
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
): FigmaMessage | undefined {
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
      watch: 'assetRef'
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
  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    adoptHeader(headerCodec, 'NodeChange', record, message, compacted.starts[index])
    if (compacted.watched[index] === 0)
      Reflect.defineProperty(record, NO_ASSET_REFERENCES, { value: true, enumerable: false })
  }
  return result
}
