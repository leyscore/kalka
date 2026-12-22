import { ByteBuffer } from './byte-buffer'
import {
  DEFINITION_KINDS,
  isNativeType,
  NATIVE_TYPES,
  quoted,
  SchemaError,
  typeOf,
  type Definition,
  type Field,
  type Schema
} from './schema'

/** A schema read from bytes has no text for its names to stand in. */
const NOWHERE = { line: 0, column: 0 }

/**
 * The type a number stands for: a definition by its place in the schema, or, as the complement
 * of its place in the list, a native type.
 */
function typeNamed(code: number, names: readonly string[]): string {
  const name = code < 0 ? NATIVE_TYPES.at(~code) : names.at(code)
  if (name === undefined) throw new Error(`Invalid type ${code}`)
  return name
}

/** Reads the binary form of a schema, which a `.fig` file carries for its own message. */
export function decodeBinarySchema(buffer: Uint8Array | ByteBuffer): Schema {
  const source = buffer instanceof ByteBuffer ? buffer : new ByteBuffer(buffer)
  // A field can name a definition that comes later, so types are named once all are read.
  const coded: Array<[field: Field, code: number]> = []
  const readField = (inEnum: boolean): Field => {
    const name = source.readString()
    const code = source.readVarInt()
    const isArray = (source.readByte() & 1) === 1
    const value = source.readVarUint()
    const field: Field = { ...NOWHERE, name, type: null, isArray, isDeprecated: false, value }
    if (!inEnum) coded.push([field, code])
    return field
  }

  const definitions: Definition[] = []
  for (let left = source.readVarUint(); left > 0; left--) {
    const name = source.readString()
    const kind = DEFINITION_KINDS[source.readByte()]
    const fields: Field[] = []
    for (let more = source.readVarUint(); more > 0; more--) fields.push(readField(kind === 'ENUM'))
    definitions.push({ ...NOWHERE, name, kind, fields })
  }

  const names = definitions.map((definition) => definition.name)
  for (const [field, code] of coded) field.type = typeNamed(code, names)
  return { package: null, definitions }
}

export function encodeBinarySchema(schema: Schema): Uint8Array {
  const target = new ByteBuffer()
  const places = new Map(schema.definitions.map(({ name }, place) => [name, place]))
  const codeOf = (field: Field, inEnum: boolean): number => {
    // An enum's members have no type; readers ignore the number written for them.
    if (inEnum) return 0
    const type = typeOf(field)
    if (isNativeType(type)) return ~NATIVE_TYPES.indexOf(type)
    const place = places.get(type)
    if (place === undefined)
      throw new SchemaError(`Invalid type ${quoted(type)} for field ${quoted(field.name)}`, field)
    return place
  }

  target.writeVarUint(schema.definitions.length)
  for (const { name, kind, fields } of schema.definitions) {
    target.writeString(name)
    target.writeByte(DEFINITION_KINDS.indexOf(kind))
    target.writeVarUint(fields.length)
    for (const field of fields) {
      target.writeString(field.name)
      target.writeVarInt(codeOf(field, kind === 'ENUM'))
      target.writeByte(Number(field.isArray))
      target.writeVarUint(field.value)
    }
  }
  return target.toUint8Array()
}
