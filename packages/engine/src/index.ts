import { run } from './runtime'

export { engineAvailable, setEngineEnabled } from './runtime'

/**
 * Inflates raw DEFLATE data (no zlib or gzip header), as `fflate.inflateSync` does. Undefined
 * when the engine is off or cannot load here; throws when the data is not valid DEFLATE.
 */
export function inflateRaw(data: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_inflate_raw', data)
}

/** Deflates to raw DEFLATE data at `level` (0 to 10), or undefined without the engine. */
export function deflateRaw(data: Uint8Array, level = 6): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_deflate_raw', data, level)
}

/** The 20-byte SHA-1 digest of `data`, or undefined without the engine. */
export function sha1(data: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_sha1', data)
}

/** What to keep of a large Kiwi message, by the names its schema gives. */
export interface KiwiCompactRequest {
  /** The binary schema the message is written in. */
  schema: Uint8Array
  message: Uint8Array
  /** The message's type, such as `Message`. */
  root: string
  /** The root's array of records, such as `nodeChanges`. */
  records: string
  /** The fields each record keeps. */
  keep: readonly string[]
  /** A field to look for anywhere inside each record, such as `assetRef`. */
  watch?: string
}

export interface KiwiCompacted {
  /** The message with every record cut to its kept fields, in the same schema. */
  message: Uint8Array<ArrayBuffer>
  /** Where each record starts in the original message. */
  starts: Uint32Array<ArrayBuffer>
  /** 1 where a record holds the watched field somewhere, 0 elsewhere. */
  watched: Uint8Array<ArrayBuffer>
}

function lengthPrefixed(part: Uint8Array): Uint8Array[] {
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, part.length, true)
  return [length, part]
}

/**
 * Copies the kept fields of every record of a Kiwi message into a much smaller message, and
 * says where each record starts in the original, so it can still be read whole later. Undefined
 * without the engine; throws when the message does not match its schema.
 */
export function compactKiwiMessage(request: KiwiCompactRequest): KiwiCompacted | undefined {
  const names = [request.root, request.records, request.watch ?? '', ...request.keep]
  if (names.some((name) => name.includes('\0'))) throw new Error('A name holds a NUL byte')
  const config = new TextEncoder().encode(names.join('\0'))
  const answer = run('engine_kiwi_compact', [
    ...lengthPrefixed(config),
    ...lengthPrefixed(request.schema),
    request.message
  ])
  if (!answer) return undefined
  const count = new DataView(answer.buffer).getUint32(0, true)
  const watchedStart = 4 + count * 4
  const messageStart = Math.ceil((watchedStart + count) / 4) * 4
  return {
    starts: new Uint32Array(answer.buffer, 4, count),
    watched: answer.subarray(watchedStart, watchedStart + count),
    message: answer.subarray(messageStart)
  }
}

/** The prefix the engine puts on a number JSON cannot hold, which no Kiwi string can start with. */
const SPECIAL = '\0'

/** The prefix the engine puts on a message blob it names by index. */
const BLOB = 'blob:'

/**
 * A reviver for `JSON.parse` of an engine answer: turns the numbers the engine writes as strings
 * back into numbers, NaN and the infinities as numbers and big integers as `bigint`s, and a blob
 * it names by index into that blob of `blobs`, the same bytes rather than a copy.
 */
export function engineJSONReviver(
  blobs: readonly Uint8Array[] = []
): (key: string, value: unknown) => unknown {
  return (_key, value) => {
    if (typeof value !== 'string' || !value.startsWith(SPECIAL)) return value
    const text = value.slice(1)
    if (text === 'NaN') return Number.NaN
    if (text === 'Infinity') return Number.POSITIVE_INFINITY
    if (text === '-Infinity') return Number.NEGATIVE_INFINITY
    if (text.startsWith(BLOB)) {
      const blob = blobs.at(Number(text.slice(BLOB.length)))
      if (!blob)
        throw new Error(`The engine named blob ${text.slice(BLOB.length)}, which is missing`)
      return blob
    }
    return BigInt(text)
  }
}

/**
 * The layer fields of every record of a decompressed `.fig` message, in record order, as the
 * engine's conversion writes them: so far the fields of a layer's type, name, place, corners,
 * constraints, size limits, mask, auto and grid layout, layout grids, guides, vector network,
 * outlines, stroke shape, text, font, saved glyphs, components, variable bindings and modes, and
 * prototype. An outline's or a glyph's commands are the message's own blob from `blobs`, the
 * message's `blobs` as `parseFigBuffer` decodes them. Undefined without the engine; throws when
 * the message does not match its schema, or with the JavaScript conversion's message where it
 * throws, such as on a variable binding it cannot read.
 */
export function convertFigRecords(
  schema: Uint8Array,
  message: Uint8Array,
  blobs: readonly Uint8Array[] = []
): Array<Record<string, unknown>> | undefined {
  const answer = run('engine_fig_convert', [...lengthPrefixed(schema), message])
  if (!answer) return undefined
  const parsed: unknown = JSON.parse(new TextDecoder().decode(answer), engineJSONReviver(blobs))
  if (!Array.isArray(parsed) || !parsed.every(isFieldRecord))
    throw new Error('The engine answered with something other than layer fields')
  return parsed
}

function isFieldRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
