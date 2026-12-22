import type { ByteBuffer } from './byte-buffer'
import { NATIVE_CODECS } from './natives'
import { isNativeType, typeOf, type Definition, type Field, type Schema } from './schema'
import { SchemaSkipper, unknownField } from './skip'
import type { RuntimeMessage, RuntimeValue } from './values'

/**
 * Message types decoded as headers: only the named fields are read, and the rest stay in the
 * message bytes until `decodeWhole` reads the message in full. A large message of many such
 * messages then holds a little of each rather than every value of every one.
 */
export type HeaderFields = Readonly<Record<string, readonly string[]>>

export type Read<Value = RuntimeValue> = (source: ByteBuffer) => Value

/** What reading a header whole takes: where its record lies, and how to read all of it. */
export interface HeaderOrigin {
  bytes: Uint8Array
  start: number
  whole: Read<RuntimeMessage>
}

type OnHeader = (message: RuntimeMessage, origin: HeaderOrigin) => void

/** A field of a message as reading meets it: `name` is null where the value is passed over. */
interface Slot {
  name: string | null
  read: Read<unknown>
}

function readArray(type: string, readItem: Read): Read {
  if (type === 'byte') return (source) => source.readByteArray()
  return (source) => {
    const items: RuntimeValue[] = []
    for (let left = source.readVarUint(); left > 0; left--) items.push(readItem(source))
    return items
  }
}

/**
 * Readers for a schema's types, each a function put together from those of its fields the first
 * time a value needs it. No source text is generated, so a page whose Content Security Policy
 * refuses `eval` decodes too.
 */
export class SchemaReaders {
  private readonly readers = new Map<string, Read>()
  private readonly skipper: SchemaSkipper

  /** With `headers`, messages of those types are read as headers, wherever they are. */
  constructor(
    schema: Schema,
    private readonly headers?: { fields: HeaderFields; whole: SchemaReaders; onHeader: OnHeader }
  ) {
    this.skipper = new SchemaSkipper(schema)
  }

  /** The reader of a struct or message type. */
  message(type: string) {
    return this.reader(type) as Read<RuntimeMessage>
  }

  reader(type: string): Read {
    if (isNativeType(type)) return NATIVE_CODECS[type].read
    let read = this.readers.get(type)
    if (!read) {
      read = this.definitionReader(this.skipper.definition(type))
      this.readers.set(type, read)
    }
    return read
  }

  private definitionReader(definition: Definition): Read {
    if (definition.kind === 'ENUM') {
      const names = new Map(definition.fields.map((member) => [member.value, member.name]))
      // A newer file can hold a member this schema does not know, which reads as undefined.
      return (source) => names.get(source.readVarUint()) as RuntimeValue
    }
    if (definition.kind === 'STRUCT') return this.structReader(definition)
    return this.messageReader(definition)
  }

  private fieldReader(field: Field): Read {
    const type = typeOf(field)
    return field.isArray ? readArray(type, this.reader(type)) : this.reader(type)
  }

  private slot(field: Field, keep?: ReadonlySet<string>): Slot {
    if (field.isDeprecated || (keep && !keep.has(field.name)))
      return { name: null, read: (source) => this.skipper.skipField(field, source) }
    return { name: field.name, read: this.fieldReader(field) }
  }

  private structReader({ fields }: Definition): Read<RuntimeMessage> {
    let slots: Slot[] | undefined
    return (source) => {
      slots ??= fields.map((field) => this.slot(field))
      const struct: RuntimeMessage = {}
      for (const { name, read } of slots) {
        const value = read(source) as RuntimeValue
        if (name !== null) struct[name] = value
      }
      return struct
    }
  }

  private messageReader({ name: type, fields }: Definition): Read<RuntimeMessage> {
    const names = this.headers?.fields[type]
    const keep = names && new Set(names)
    const byId = new Map(fields.map((field) => [field.value, field]))
    const slots: Array<Slot | undefined> = []
    const readFields = (source: ByteBuffer, message: RuntimeMessage): RuntimeMessage => {
      for (let id = source.readVarUint(); id !== 0; id = source.readVarUint()) {
        const slot = (slots[id] ??= this.slot(byId.get(id) ?? unknownField(), keep))
        const value = slot.read(source) as RuntimeValue
        if (slot.name !== null) message[slot.name] = value
      }
      return message
    }
    if (!keep) return (source) => readFields(source, {})

    const { onHeader } = this.headers
    const whole = this.headers.whole.message(type)
    return (source) => {
      const message: RuntimeMessage = {}
      onHeader(message, { bytes: source.bytes, start: source.offset, whole })
      return readFields(source, message)
    }
  }
}
