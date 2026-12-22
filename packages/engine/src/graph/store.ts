import { engineExports, type EngineExports, lengthPrefixed, run } from '../runtime'
import type { LayerBatch } from './batch'
import { BlobTable } from './blobs'
import { type GraphKeys, type GraphValue, ValueReader, ValueWriter } from './value'

/** The fields the store keeps in number columns, in column order, as the engine lists them. */
export const GRAPH_NUMBER_FIELDS = ['x', 'y', 'width', 'height', 'rotation', 'opacity'] as const

export type GraphNumberField = (typeof GRAPH_NUMBER_FIELDS)[number]

/** The engine's "no slot", as an unsigned number: exports return u32s as signed ones. */
const NONE = 0xffff_ffff

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

/** The key table, shared by every store as the engine shares it. */
class EngineKeys implements GraphKeys {
  private readonly ids = new Map<string, number>()
  private readonly names = new Map<number, string>()

  constructor(private readonly engine: EngineExports) {}

  id(name: string): number {
    const known = this.ids.get(name)
    if (known !== undefined) return known
    const id = this.engine.engine_graph_key(writeText(this.engine, name)) >>> 0
    if (id === NONE) throw new Error(`The engine refused the key ${name}`)
    this.ids.set(name, id)
    this.names.set(id, name)
    return id
  }

  name(id: number): string {
    const known = this.names.get(id)
    if (known !== undefined) return known
    // A key the engine added itself, such as while reading a file.
    const name = textDecoder.decode(takeResult(this.engine, this.engine.engine_graph_key_name(id)))
    this.ids.set(name, id)
    this.names.set(id, name)
    return name
  }
}

let sharedKeys: { engine: EngineExports; keys: EngineKeys } | undefined

function keysFor(engine: EngineExports): EngineKeys {
  if (sharedKeys?.engine !== engine) sharedKeys = { engine, keys: new EngineKeys(engine) }
  return sharedKeys.keys
}

/** Copies `text` into the engine's scratch buffer and says how many bytes it took. */
function writeText(engine: EngineExports, text: string): number {
  const most = text.length * 3
  const ptr = engine.engine_scratch(most)
  return textEncoder.encodeInto(text, new Uint8Array(engine.memory.buffer, ptr, most)).written
}

function writeBytes(engine: EngineExports, bytes: Uint8Array): number {
  const ptr = engine.engine_scratch(bytes.length)
  new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes)
  return bytes.length
}

/** The result of the last call, copied out; throws its message when `status` is 1. */
function takeResult(engine: EngineExports, status: number): Uint8Array {
  const result = new Uint8Array(
    engine.memory.buffer,
    engine.engine_result_ptr(),
    engine.engine_result_len()
  ).slice()
  engine.engine_result_free()
  if (status === 1) throw new Error(textDecoder.decode(result))
  return result
}

function check(engine: EngineExports, status: number): void {
  if (status !== 0) takeResult(engine, status)
}

function slotList(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const slots: number[] = []
  for (let at = 0; at < bytes.length; at += 4) slots.push(view.getUint32(at, true))
  return slots
}

/** Frees the engine's side of a store nothing refers to any more. */
const forgotten = new FinalizationRegistry<{ engine: EngineExports; handle: number }>(
  ({ engine, handle }) => {
    engine.engine_graph_drop(handle)
  }
)

/**
 * One document's layers in the engine's memory. A layer is a slot number; its fields are read
 * and written one at a time, and a field set to its default costs nothing. Undefined from
 * `create` where the engine cannot run.
 */
export class GraphStore {
  private readonly keys: EngineKeys
  private readonly writer: ValueWriter
  private handle: number
  /** The byte arrays many values hold, which they name by index. */
  private readonly blobs = new BlobTable()

  private constructor(private readonly engine: EngineExports) {
    this.keys = keysFor(engine)
    this.writer = new ValueWriter(this.keys, (bytes) => this.blobs.indexOf(bytes))
    this.handle = engine.engine_graph_new()
    forgotten.register(this, { engine, handle: this.handle }, this)
  }

  static create(): GraphStore | undefined {
    const engine = engineExports()
    return engine ? new GraphStore(engine) : undefined
  }

  /** Frees the store's memory; the store cannot be used after. */
  dispose(): void {
    forgotten.unregister(this)
    this.engine.engine_graph_drop(this.handle)
    this.handle = NONE
  }

  /** The key the store uses for a field name or an object key. */
  key(name: string): number {
    return this.keys.id(name)
  }

  private encode(value: GraphValue): number {
    this.writer.reset()
    this.writer.write(value)
    return writeBytes(this.engine, this.writer.view())
  }

  /** The value a field reads as on a layer that does not set it. */
  setDefault(field: string, value: GraphValue): void {
    const key = this.key(field)
    check(this.engine, this.engine.engine_graph_set_default(this.handle, key, this.encode(value)))
  }

  /** Adds a layer with every field at its default and no parent; throws on a taken id. */
  create(id: string): number {
    const slot = this.engine.engine_graph_create(this.handle, writeText(this.engine, id)) >>> 0
    if (slot === NONE) takeResult(this.engine, 1)
    return slot
  }

  slotOf(id: string): number | undefined {
    const slot = this.engine.engine_graph_slot(this.handle, writeText(this.engine, id)) >>> 0
    return slot === NONE ? undefined : slot
  }

  idOf(slot: number): string {
    return textDecoder.decode(
      takeResult(this.engine, this.engine.engine_graph_id(this.handle, slot))
    )
  }

  delete(slot: number): void {
    check(this.engine, this.engine.engine_graph_delete(this.handle, slot))
  }

  /** A number column's value, read without encoding. */
  number(slot: number, field: GraphNumberField): number {
    return this.engine.engine_graph_number(this.handle, slot, GRAPH_NUMBER_FIELDS.indexOf(field))
  }

  setNumber(slot: number, field: GraphNumberField, value: number): void {
    const column = GRAPH_NUMBER_FIELDS.indexOf(field)
    check(this.engine, this.engine.engine_graph_set_number(this.handle, slot, column, value))
  }

  /** A field's value; undefined when neither the layer nor the field's default has one. */
  get(slot: number, field: string): GraphValue {
    const status = this.engine.engine_graph_get(this.handle, slot, this.key(field))
    const bytes = takeResult(this.engine, status)
    return status === 2 ? undefined : new ValueReader(bytes, this.keys, this.blobs.list).read()
  }

  set(slot: number, field: string, value: GraphValue): void {
    const key = this.key(field)
    check(this.engine, this.engine.engine_graph_set(this.handle, slot, key, this.encode(value)))
  }

  /** Sets several fields in one call into the engine, as `set` sets each. */
  setFields(slot: number, fields: Readonly<Record<string, GraphValue>>): void {
    this.writer.reset()
    for (const [field, value] of Object.entries(fields)) {
      this.writer.writeKey(this.key(field))
      this.writer.write(value)
    }
    const length = writeBytes(this.engine, this.writer.view())
    check(this.engine, this.engine.engine_graph_set_many(this.handle, slot, length))
  }

  /** Makes a field take its default again. */
  clear(slot: number, field: string): void {
    check(this.engine, this.engine.engine_graph_clear(this.handle, slot, this.key(field)))
  }

  /** Every field the layer sets itself, number columns left out. */
  ownFields(slot: number): Record<string, GraphValue> {
    const bytes = takeResult(this.engine, this.engine.engine_graph_own_fields(this.handle, slot))
    const reader = new ValueReader(bytes, this.keys, this.blobs.list)
    const fields: Record<string, GraphValue> = {}
    while (reader.at < bytes.length) fields[this.keys.name(reader.varint())] = reader.read()
    return fields
  }

  /**
   * `fields` of each of `slots`, number columns included, in one call into the engine: much
   * cheaper than `ownFields` for a few fields of many layers. A field with no value is left out.
   */
  readFields(slots: readonly number[], fields: readonly string[]): Record<string, GraphValue>[] {
    const keys = fields.map((field) => this.key(field))
    this.writer.reset()
    for (const number of keys) this.writer.writeCount(number)
    for (const slot of slots) this.writer.writeCount(slot)
    const length = writeBytes(this.engine, this.writer.view())
    const bytes = takeResult(
      this.engine,
      this.engine.engine_graph_read(this.handle, keys.length, length)
    )
    const reader = new ValueReader(bytes, this.keys, this.blobs.list)
    return slots.map(() => {
      const values: Record<string, GraphValue> = {}
      for (const field of fields) if (!reader.skipUnset()) values[field] = reader.read()
      return values
    })
  }

  /** The slots of the layers that set at least one of `fields` themselves. */
  slotsSetting(fields: readonly string[]): number[] {
    const keys = fields.map((field) => this.key(field))
    this.writer.reset()
    for (const key of keys) this.writer.writeKey(key)
    const length = writeBytes(this.engine, this.writer.view())
    return slotList(
      takeResult(this.engine, this.engine.engine_graph_slots_setting(this.handle, length))
    )
  }

  /** The slots of the layers that set `field` to one of `values`. */
  slotsEqual(field: string, values: readonly GraphValue[]): number[] {
    const key = this.key(field)
    this.writer.reset()
    for (const value of values) this.writer.write(value)
    const length = writeBytes(this.engine, this.writer.view())
    return slotList(
      takeResult(this.engine, this.engine.engine_graph_slots_equal(this.handle, key, length))
    )
  }

  /** The slots of the layers that set `field` to a text starting with `prefix`. */
  slotsStarting(field: string, prefix: string): number[] {
    const key = this.key(field)
    const length = writeText(this.engine, prefix)
    return slotList(
      takeResult(this.engine, this.engine.engine_graph_slots_starting(this.handle, key, length))
    )
  }

  /**
   * The slots of the layers with the text `text` somewhere in `field`, at any depth. A few more
   * may be among them, so look at what each holds.
   */
  slotsHolding(field: string, text: string): number[] {
    const key = this.key(field)
    const length = writeText(this.engine, text)
    return slotList(
      takeResult(this.engine, this.engine.engine_graph_slots_holding(this.handle, key, length))
    )
  }

  parent(slot: number): number | undefined {
    const parent = this.engine.engine_graph_parent(this.handle, slot) >>> 0
    return parent === NONE ? undefined : parent
  }

  children(slot: number): number[] {
    return slotList(takeResult(this.engine, this.engine.engine_graph_children(this.handle, slot)))
  }

  /** Puts a layer among `parent`'s children at `position` (last when past the end). */
  insertChild(parent: number, slot: number, position = NONE): void {
    check(
      this.engine,
      this.engine.engine_graph_insert_child(this.handle, parent, slot, Math.min(position, NONE))
    )
  }

  detach(slot: number): void {
    check(this.engine, this.engine.engine_graph_detach(this.handle, slot))
  }

  get size(): number {
    return this.engine.engine_graph_len(this.handle)
  }

  slots(): number[] {
    return slotList(takeResult(this.engine, this.engine.engine_graph_slots(this.handle)))
  }

  /**
   * Converts records of a decompressed `.fig` message into layers of this store, `count` of
   * them from `first`: one layer per record, its id the record's GUID, its fields as
   * `convertFigRecords` gives them but `source`, and no parent. Each record's slot, in record
   * order; undefined for a record without a GUID or whose GUID a layer already has. `blobs`
   * become the store's, which the layers' outlines and glyphs name.
   */
  loadFig(
    schema: Uint8Array,
    message: Uint8Array,
    blobs: readonly Uint8Array[],
    range = { first: 0, count: 0xffff_ffff }
  ): Array<number | undefined> {
    const bounds = new Uint8Array(8)
    const view = new DataView(bounds.buffer)
    view.setUint32(0, range.first, true)
    view.setUint32(4, Math.min(range.count, 0xffff_ffff), true)
    const answer = run(
      'engine_graph_load_fig',
      [...lengthPrefixed(schema), ...lengthPrefixed(bounds), message],
      this.handle
    )
    if (!answer) throw new Error('The engine is not available')
    this.blobs.replace(blobs)
    return slotList(answer).map((slot) => (slot === NONE ? undefined : slot))
  }

  /**
   * Adds the layers of a batch another thread wrote, each without a parent, and gives their
   * slots in batch order. Throws, and adds none, when the store has one of their ids.
   */
  loadBatch({ keys, blobs, layers }: LayerBatch): number[] {
    const numbers = new DataView(new ArrayBuffer(keys.length * 4 + 8))
    numbers.setUint32(0, keys.length, true)
    for (const [index, key] of keys.entries()) numbers.setUint32(4 + index * 4, this.key(key), true)
    numbers.setUint32(4 + keys.length * 4, this.blobs.list.length, true)
    const header = new Uint8Array(numbers.buffer)
    const answer = run('engine_graph_load_batch', [header, layers], this.handle)
    if (!answer) throw new Error('The engine is not available')
    this.blobs.append(blobs)
    return slotList(answer)
  }

  /** Bytes the layers take in the engine's memory. */
  get byteSize(): number {
    return this.engine.engine_graph_byte_size(this.handle)
  }
}
