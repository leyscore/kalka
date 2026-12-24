import { sumBy } from 'es-toolkit/math'
import { inflateSync } from 'fflate'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  ByteBuffer,
  compileSchema,
  createSchemaSkipper,
  decodeBinarySchema,
  decodeWhole,
  type RuntimeCodec
} from '@kalka/kiwi/schema-runtime'

import { headOf, mergeRecords, type FigRecordPatch } from './merge'

const RECORD = 'NodeChange'

/** One of the message's lists, with each of its items as the bytes the archive holds. */
interface EncodedList {
  /** The ID and item type its field has in the archive's schema. */
  id: number
  type: string
  items: Uint8Array[]
}

/** An encoded message taken apart far enough to replace some of its records. */
interface OpenedMessage {
  codec: RuntimeCodec
  /** Each of `records.items` read as a header, with the fields asked for. */
  headers: NodeChange[]
  records: EncodedList
  /** Absent when the archive's schema has none. */
  blobs: EncodedList | undefined
  /** The message's fields in the order they were written, the lists above among them. */
  fields: Array<Uint8Array | EncodedList>
}

/**
 * Opens an archive's message without decoding it: records have no lengths, so each is read past,
 * keeping only the fields in `headerFields`.
 */
function openMessage(
  schemaDeflated: Uint8Array,
  data: Uint8Array,
  headerFields: ReadonlyArray<keyof NodeChange & string>
): OpenedMessage {
  const schema = decodeBinarySchema(new ByteBuffer(inflateSync(schemaDeflated)))
  const codec = compileSchema(schema, { [RECORD]: headerFields })
  const skipper = createSchemaSkipper(schema)
  const messageFields = skipper.definition('Message').fields
  const listNamed = (name: string): EncodedList | undefined => {
    const field = messageFields.find((candidate) => candidate.name === name && candidate.isArray)
    return field?.type ? { id: field.value, type: field.type, items: [] } : undefined
  }
  const records = listNamed('nodeChanges')
  if (!records) throw new Error('No nodes found in .fig file')
  const opened: OpenedMessage = {
    codec,
    headers: [],
    records,
    blobs: listNamed('blobs'),
    fields: []
  }

  const lists = [records, opened.blobs]
  const source = new ByteBuffer(data)
  let start = 0
  for (let id = source.readVarUint(); id !== 0; id = source.readVarUint()) {
    const list = lists.find((candidate) => candidate?.id === id)
    if (list) {
      for (let left = source.readVarUint(); left > 0; left--) {
        const from = source.offset
        if (list === records) opened.headers.push(decoderOf(codec, list.type)(source))
        else skipper.skipValue(list.type, source)
        list.items.push(data.subarray(from, source.offset))
      }
      opened.fields.push(list)
    } else {
      const field = skipper.fieldsById('Message').get(id)
      if (!field) throw new Error('Attempted to parse invalid message')
      skipper.skipField(field, source)
      opened.fields.push(data.subarray(start, source.offset))
    }
    start = source.offset
  }
  if (opened.headers.length === 0) throw new Error('No nodes found in .fig file')
  return opened
}

function decoderOf(codec: RuntimeCodec, type: string) {
  const decode = codec[`decode${type}`]
  if (typeof decode !== 'function') throw new Error(`No Kiwi decoder for ${type}`)
  return decode as (source: ByteBuffer) => NodeChange
}

function encoderOf(codec: RuntimeCodec, type: string) {
  const encode = codec[`encode${type}`]
  if (typeof encode !== 'function') throw new Error(`No Kiwi encoder for ${type}`)
  return encode as (value: object) => Uint8Array
}

function varUints(...values: number[]): Uint8Array {
  const buffer = new ByteBuffer()
  for (const value of values) buffer.writeVarUint(value)
  return buffer.toUint8Array()
}

function joined(chunks: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(sumBy(chunks, (chunk) => chunk.byteLength))
  let end = 0
  for (const chunk of chunks) {
    bytes.set(chunk, end)
    end += chunk.byteLength
  }
  return bytes
}

/**
 * Patches a message without decoding it. What the patch leaves alone is copied over as bytes, which
 * keeps a small edit fast in a large file.
 */
export function patchFigMessage(
  schemaDeflated: Uint8Array,
  dataRaw: Uint8Array,
  patch: FigRecordPatch
): Uint8Array {
  const message = openMessage(schemaDeflated, dataRaw, ['guid', 'parentIndex', 'type'])
  const { codec, headers, records, blobs, fields } = message
  const encodeRecord = encoderOf(codec, records.type)
  const merged = mergeRecords(
    headers.map((header, index) => ({ ...headOf(header), saved: index })),
    patch,
    (index) => decodeWhole(headers[index]) as NodeChange
  )
  const lists: WrittenLists = new Map([
    [
      records,
      merged.map((entry) =>
        entry.record ? encodeRecord(entry.record) : records.items[entry.saved]
      )
    ]
  ])
  if (patch.blobs.length > 0) {
    if (!blobs) throw new Error('The archive schema has no blobs')
    const encodeBlob = encoderOf(codec, blobs.type)
    lists.set(blobs, [...blobs.items, ...patch.blobs.map((bytes) => encodeBlob({ bytes }))])
    if (!fields.includes(blobs)) fields.push(blobs)
  }
  return joinedMessage(fields, lists)
}

/** The items to write in place of those a list was read with. */
type WrittenLists = Map<EncodedList, Uint8Array[]>

function joinedMessage(fields: OpenedMessage['fields'], lists: WrittenLists): Uint8Array {
  const chunks: Uint8Array[] = []
  for (const field of fields) {
    if (field instanceof Uint8Array) chunks.push(field)
    else {
      const items = lists.get(field) ?? field.items
      chunks.push(varUints(field.id, items.length))
      // `push(...items)` would overflow the stack with the records of a large document.
      for (const item of items) chunks.push(item)
    }
  }
  return joined([...chunks, varUints(0)])
}

/**
 * A message with some of its records changed and the rest as it was, or null when none change.
 * `change` alters a record in place and tells whether it did. It is given every record with only
 * the fields in `reads`, and those it changes once more whole.
 */
export function rewriteFigRecords(
  schemaDeflated: Uint8Array,
  dataRaw: Uint8Array,
  reads: ReadonlyArray<keyof NodeChange & string>,
  change: (record: NodeChange) => boolean
): Uint8Array | null {
  const { codec, headers, records, fields } = openMessage(schemaDeflated, dataRaw, reads)
  const encodeRecord = encoderOf(codec, records.type)
  const changed = new Map<number, Uint8Array>()
  for (const [index, header] of headers.entries()) {
    if (!change(header)) continue
    const whole = decodeWhole(header) as NodeChange
    change(whole)
    changed.set(index, encodeRecord(whole))
  }
  if (changed.size === 0) return null
  const items = records.items.map((item, index) => changed.get(index) ?? item)
  return joinedMessage(fields, new Map([[records, items]]))
}

/** The identity, place and type of each record of an encoded message, and what instances show. */
export function readRecordUses(schemaDeflated: Uint8Array, dataRaw: Uint8Array): NodeChange[] {
  return openMessage(schemaDeflated, dataRaw, ['guid', 'parentIndex', 'type', 'symbolData']).headers
}
