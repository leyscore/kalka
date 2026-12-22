import { ByteBuffer } from './byte-buffer'
import { SchemaReaders, type HeaderFields, type HeaderOrigin, type Read } from './read'
import { isNativeType, quoted, SchemaError, typeOf, type Schema } from './schema'
import type { RuntimeMessage } from './values'
import { SchemaWriters } from './write'

/** Reads a message from bytes, or from where a buffer stands. */
type Decode = (source: ByteBuffer | Uint8Array) => RuntimeMessage
/** Returns the message's bytes, or nothing when it is given a buffer to append them to. */
type Encode = (message: RuntimeMessage, target?: ByteBuffer) => Uint8Array | undefined
/** An enum's numbers by name and its names by number. */
type EnumTable = Record<string, string | number>

/**
 * What a schema compiles to: `decodeX` and `encodeX` for every struct and message X, a table
 * for every enum, and the buffer class that calls given plain bytes, or no target, make. Those
 * for the types Kalka's schemas share are named, as far as a schema has them.
 */
export interface RuntimeCodec {
  ByteBuffer: typeof ByteBuffer
  decodeMessage?: Decode
  encodeMessage?: Encode
  encodeNodeChange?: Encode
  encodePaint?: Encode
  [name: string]: Decode | Encode | EnumTable | typeof ByteBuffer | undefined
}

/**
 * Where a header came from, under a hidden key: neither spreading a header nor cloning it
 * copies the key, so only the header itself reads whole.
 */
const ORIGIN = Symbol('header origin')

function setOrigin(message: object, origin: HeaderOrigin): void {
  Object.defineProperty(message, ORIGIN, { value: origin, configurable: true })
}

/** For each codec with headers, the readers of the same schema without them. */
const wholeReaders = new WeakMap<RuntimeCodec, { fields: HeaderFields; whole: SchemaReaders }>()

/**
 * A header read again in full from the bytes it came from, as a new message the caller owns,
 * or undefined for a message that was decoded whole.
 */
export function decodeWhole(message: object): RuntimeMessage | undefined {
  const origin = Reflect.get(message, ORIGIN) as HeaderOrigin | undefined
  if (!origin) return undefined
  const source = new ByteBuffer(origin.bytes)
  source.offset = origin.start
  return origin.whole(source)
}

/**
 * Makes each of `messages`, decoded from other bytes, a header of the record of `bytes` that
 * starts at its place in `starts`, as `codec` decodes its `type` headers: `decodeWhole` then
 * reads that record. For headers whose fields were found elsewhere, as the engine's compacted
 * message holds them.
 */
export function adoptHeaders(
  codec: RuntimeCodec,
  type: string,
  messages: readonly object[],
  bytes: Uint8Array,
  starts: ArrayLike<number>
): void {
  const headers = wholeReaders.get(codec)
  if (!headers || !Object.hasOwn(headers.fields, type))
    throw new Error(`The codec does not decode ${type} as headers`)
  const whole: Read<RuntimeMessage> = headers.whole.message(type)
  for (const [index, message] of messages.entries())
    setOrigin(message, { bytes, start: starts[index], whole })
}

function checkTypes({ definitions }: Schema): void {
  const defined = new Set(definitions.map((definition) => definition.name))
  for (const { kind, fields } of definitions) {
    if (kind === 'ENUM') continue
    for (const field of fields) {
      const type = typeOf(field)
      if (!isNativeType(type) && !defined.has(type))
        throw new SchemaError(`Invalid type ${quoted(type)} for field ${quoted(field.name)}`, field)
    }
  }
}

/**
 * Compiles a schema into functions that read and write its messages. Messages of the types in
 * `headers` are decoded as headers.
 */
export function compileSchema(schema: Schema, headers?: HeaderFields): RuntimeCodec {
  checkTypes(schema)
  const codec: RuntimeCodec = { ByteBuffer }
  const newBuffer = (data?: Uint8Array) => new codec.ByteBuffer(data)
  const whole = new SchemaReaders(schema)
  const writers = new SchemaWriters(schema)
  const readers = headers
    ? new SchemaReaders(schema, { fields: headers, whole, onHeader: setOrigin })
    : whole
  if (headers) wholeReaders.set(codec, { fields: headers, whole })

  for (const { name, kind, fields } of schema.definitions) {
    if (kind === 'ENUM') {
      codec[name] = Object.fromEntries(
        fields.flatMap((member): Array<[string | number, string | number]> => [
          [member.name, member.value],
          [member.value, member.name]
        ])
      )
      continue
    }

    const decode: Decode = (source) =>
      readers.message(name)(source instanceof ByteBuffer ? source : newBuffer(source))
    const encode: Encode = (message, target) => {
      const buffer = target ?? newBuffer()
      writers.writer(name)(buffer, message)
      return target ? undefined : buffer.toUint8Array()
    }
    codec[`decode${name}`] = decode
    codec[`encode${name}`] = encode
  }
  return codec
}
