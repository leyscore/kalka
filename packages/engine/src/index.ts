import { toUint8Array } from 'js-base64'

import { lengthPrefixed, run } from './runtime'

export { engineAvailable, setEngineEnabled } from './runtime'
export {
  HTMLSource,
  type HTMLEdit,
  type HTMLEditRefusal,
  type HTMLRoom,
  type HTMLElementNode,
  type HTMLNode,
  type HTMLDeclaration,
  type HTMLState,
  type NewHTMLState,
  type HTMLRule,
  type LetterStyle
} from './html-source'
export { SpatialIndex, SPATIAL_RECORD } from './spatial'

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
  /** Up to eight groups of fields to look for anywhere inside each record, such as `assetRef`. */
  watch?: ReadonlyArray<readonly string[]>
  /**
   * Picks the records whose enum `field` holds one of the members `values`, and leaves out
   * everything else, the root's other fields included.
   */
  only?: { field: string; values: readonly string[] }
}

export interface KiwiCompacted {
  /** The message with each record cut to its kept fields, in the same schema. */
  message: Uint8Array<ArrayBuffer>
  /** Where each record of the answer starts in the original message. */
  starts: Uint32Array<ArrayBuffer>
  /**
   * Per record of the answer, a bit for each watched group it holds a field of, the first
   * group's lowest.
   */
  watched: Uint8Array<ArrayBuffer>
}

/** Names as the engine reads a list of them, with a NUL byte between each. */
function nameList(names: readonly string[]): Uint8Array {
  if (names.some((name) => name.includes('\0'))) throw new Error('A name holds a NUL byte')
  return new TextEncoder().encode(names.join('\0'))
}

/**
 * Copies the kept fields of every record of a Kiwi message into a much smaller message, and
 * says where each record starts in the original, so it can still be read whole later. Undefined
 * without the engine; throws when the message does not match its schema.
 */
export function compactKiwiMessage(request: KiwiCompactRequest): KiwiCompacted | undefined {
  const watch = (request.watch ?? []).map((group) => group.join(',')).join(';')
  const names = [request.root, request.records, watch, ...request.keep]
  const only = request.only ? [request.only.field, ...request.only.values] : []
  const answer = run('engine_kiwi_compact', [
    ...lengthPrefixed(nameList(names)),
    ...lengthPrefixed(nameList(only)),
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

/** The prefix the engine puts on a value JSON cannot hold, which no Kiwi string can start with. */
const SPECIAL = '\0'

const BYTES = 'b64:'

/** The prefix the engine puts on a message blob it names by index. */
const BLOB = 'blob:'

/**
 * Turns the values the engine writes as strings back into what they stand for: NaN and the
 * infinities as numbers, big integers as `bigint`s, bytes as a `Uint8Array`. A reviver for
 * `JSON.parse` of an engine answer that names no blob; see {@link engineJSONReviver}.
 */
export function reviveEngineJSON(_key: string, value: unknown): unknown {
  if (typeof value !== 'string' || !value.startsWith(SPECIAL)) return value
  const text = value.slice(1)
  if (text === 'NaN') return Number.NaN
  if (text === 'Infinity') return Number.POSITIVE_INFINITY
  if (text === '-Infinity') return Number.NEGATIVE_INFINITY
  if (text.startsWith(BYTES)) return toUint8Array(text.slice(BYTES.length))
  return BigInt(text)
}

/**
 * A reviver for `JSON.parse` of an engine answer that may name a `.fig` message's blobs by
 * index: each becomes that blob of `blobs`, the same bytes rather than a copy, as the JavaScript
 * conversion shares one `Uint8Array` per blob. Other values revive as {@link reviveEngineJSON}.
 */
export function engineJSONReviver(
  blobs: readonly Uint8Array[] = []
): (key: string, value: unknown) => unknown {
  return (key, value) => {
    if (typeof value !== 'string' || !value.startsWith(SPECIAL + BLOB))
      return reviveEngineJSON(key, value)
    const index = value.slice(SPECIAL.length + BLOB.length)
    const blob = blobs.at(Number(index))
    if (!blob) throw new Error(`The engine named blob ${index}, which is missing`)
    return blob
  }
}

/** Which records of a message to convert: `count` of them from index `first`. */
export interface FigRecordRange {
  first: number
  count: number
}

/**
 * The layer fields of the records of a decompressed `.fig` message, in record order, as the
 * engine's conversion writes them: so far the fields of a layer's type, name, place, corners,
 * constraints, size limits, mask, auto and grid layout, layout grids, guides, vector network,
 * outlines, stroke shape, text, font, saved glyphs, components, variable bindings and modes,
 * prototype, plugin data, export settings, dev resources and source metadata. An outline's or a
 * glyph's commands are the message's own blob from `blobs`, the message's `blobs` as
 * `parseFigBuffer` decodes them. Every record without `range`; a large file's records are better
 * asked for in parts, as one answer for all of them can pass the longest string JavaScript holds.
 * Undefined without the engine; throws when the message does not match its schema, or with the
 * JavaScript conversion's message where it throws, such as on a variable binding it cannot read.
 */
export function convertFigRecords(
  schema: Uint8Array,
  message: Uint8Array,
  blobs: readonly Uint8Array[] = [],
  range: FigRecordRange = { first: 0, count: 0xffff_ffff }
): Array<Record<string, unknown>> | undefined {
  const bounds = new Uint8Array(8)
  const view = new DataView(bounds.buffer)
  view.setUint32(0, range.first, true)
  view.setUint32(4, Math.min(range.count, 0xffff_ffff), true)
  const answer = run('engine_fig_convert', [
    ...lengthPrefixed(schema),
    ...lengthPrefixed(bounds),
    message
  ])
  if (!answer) return undefined
  const parsed: unknown = JSON.parse(new TextDecoder().decode(answer), engineJSONReviver(blobs))
  if (!Array.isArray(parsed) || !parsed.every(isFieldRecord))
    throw new Error('The engine answered with something other than layer fields')
  return parsed
}

/** What tells a layer's element from markup a Kalka page keeps as written. */
export interface KalkaPageNames {
  /** The attribute naming a layer's type, such as `data-kalka-type`. */
  type: string
  /** The attribute holding a layer's id. */
  id: string
  /** The attribute of a `<template>` that holds a layer's children. */
  childrenOf: string
  /** The attribute holding a layer's saved fields as JSON, handed over parsed. */
  props: string
  /** Every type a layer can have, in capitals. */
  layerTypes: readonly string[]
}

/**
 * A Kalka page's HTML parsed as a browser parses it, as the JSON value the engine answers with:
 * `{ head, body }`, each element with its attributes, its `style` read into declarations, its
 * children, its comments apart and, where the page keeps it as written, its markup.
 * `parseKalkaPage` in `@kalka/core` describes the shape and checks it. Undefined without the
 * engine.
 */
export function parseKalkaPage(html: Uint8Array, names: KalkaPageNames): unknown {
  const list = [names.type, names.id, names.childrenOf, names.props, ...names.layerTypes]
  const answer = run('engine_page_parse', [...lengthPrefixed(nameList(list)), html])
  if (!answer) return undefined
  return JSON.parse(new TextDecoder().decode(answer))
}

function isFieldRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export { GRAPH_NUMBER_FIELDS, GraphStore, type GraphNumberField } from './graph/store'
export { type LayerBatch, LayerBatchWriter } from './graph/batch'
export { FigReader, type FigReaderInput, type FigLayerPlace, type FigLayers } from './fig-reader'
export type { GraphValue } from './graph/value'
