import type { ByteBuffer } from './byte-buffer'
import { NATIVE_CODECS } from './natives'
import {
  definitionsByName,
  isNativeType,
  quoted,
  typeOf,
  type Definition,
  type Field,
  type Schema
} from './schema'
import type { RuntimeMessage } from './values'

type Write = (target: ByteBuffer, value: unknown) => void

function writeArray(type: string, writeItem: Write): Write {
  if (type === 'byte') return (target, value) => target.writeByteArray(value as Uint8Array)
  return (target, value) => {
    const items = value as readonly unknown[]
    target.writeVarUint(items.length)
    for (const item of items) writeItem(target, item)
  }
}

/**
 * The places in the schema of the fields a message sets, in schema order. A decoded message
 * lists its fields in that order already, so it is only sorted when it does not.
 */
function placesSet(message: object, places: ReadonlyMap<string, number>): number[] {
  const found: number[] = []
  let last = -1
  let inOrder = true
  for (const name of Object.keys(message)) {
    const place = places.get(name)
    if (place === undefined) continue
    inOrder &&= place > last
    last = place
    found.push(place)
  }
  return inOrder ? found : found.sort((a, b) => a - b)
}

/** Writers for a schema's types, put together like the readers, when a value first needs one. */
export class SchemaWriters {
  private readonly definitions: ReadonlyMap<string, Definition>
  private readonly writers = new Map<string, Write>()

  constructor(schema: Schema) {
    this.definitions = definitionsByName(schema)
  }

  writer(type: string): Write {
    if (isNativeType(type)) return NATIVE_CODECS[type].write as Write
    let write = this.writers.get(type)
    if (!write) {
      const definition = this.definitions.get(type)
      if (!definition) throw new Error(`Invalid type ${quoted(type)}`)
      write = this.definitionWriter(definition)
      this.writers.set(type, write)
    }
    return write
  }

  private fieldWriter(field: Field): Write {
    const type = typeOf(field)
    return field.isArray ? writeArray(type, this.writer(type)) : this.writer(type)
  }

  private definitionWriter(definition: Definition): Write {
    if (definition.kind === 'ENUM') return this.enumWriter(definition)
    const fields = definition.fields.filter((field) => !field.isDeprecated)
    return definition.kind === 'STRUCT' ? this.structWriter(fields) : this.messageWriter(fields)
  }

  private enumWriter({ name, fields }: Definition): Write {
    // A member can be given by its name or by its number.
    const values = new Map<unknown, number>(
      fields.flatMap(({ name: member, value }) => [
        [member, value],
        [value, value]
      ])
    )
    return (target, value) => {
      const number = values.get(value)
      if (number === undefined)
        throw new Error(`Invalid value ${JSON.stringify(value)} for enum ${quoted(name)}`)
      target.writeVarUint(number)
    }
  }

  private structWriter(fields: readonly Field[]): Write {
    const writes: Write[] = []
    return (target, value) => {
      const struct = value as Partial<RuntimeMessage>
      for (const [place, field] of fields.entries()) {
        const member = struct[field.name]
        if (member == null) throw new Error(`Missing required field ${quoted(field.name)}`)
        const write = (writes[place] ??= this.fieldWriter(field))
        write(target, member)
      }
    }
  }

  private messageWriter(fields: readonly Field[]): Write {
    const places = new Map(fields.map((field, place) => [field.name, place]))
    const writes: Write[] = []
    return (target, value) => {
      const message = value as Partial<RuntimeMessage>
      // A record has hundreds of possible fields and sets a few, so what it sets leads.
      for (const place of placesSet(message, places)) {
        const field = fields[place]
        const member = message[field.name]
        if (member == null) continue
        const write = (writes[place] ??= this.fieldWriter(field))
        target.writeVarUint(field.value)
        write(target, member)
      }
      target.writeVarUint(0)
    }
  }
}
