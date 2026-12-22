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

type Skip = (source: ByteBuffer) => void

export function unknownField(): never {
  throw new Error('Attempted to parse invalid message')
}

/** The length of an array of `byte` counts bytes, so it is passed in one step. */
function skipArray(type: string, skipItem: Skip): Skip {
  if (type === 'byte') return (source) => source.skipByteArray()
  return (source) => {
    for (let left = source.readVarUint(); left > 0; left--) skipItem(source)
  }
}

/**
 * Moves a buffer past encoded values without building them, so a reader can find where each
 * value of a large message lies and copy the bytes of those it leaves alone. The way past each
 * type is worked out the first time it is met.
 */
export class SchemaSkipper {
  private readonly definitions: ReadonlyMap<string, Definition>
  private readonly fieldMaps = new Map<string, ReadonlyMap<number, Field>>()
  private readonly typeSkips = new Map<string, Skip>()
  private readonly fieldSkips = new WeakMap<Field, Skip>()

  constructor(schema: Schema) {
    this.definitions = definitionsByName(schema)
  }

  definition(name: string) {
    const found = this.definitions.get(name)
    if (!found) throw new Error(`Invalid type ${quoted(name)}`)
    return found
  }

  /** A definition's fields by the IDs a message writes before them. */
  fieldsById(name: string) {
    let fields = this.fieldMaps.get(name)
    if (!fields) {
      fields = new Map(this.definition(name).fields.map((field) => [field.value, field]))
      this.fieldMaps.set(name, fields)
    }
    return fields
  }

  /** Past one value of a type: a native type, an enum, a struct or a message. */
  skipValue(type: string, source: ByteBuffer) {
    this.pastType(type)(source)
  }

  /** Past a field's value, which for an array is all of its items. */
  skipField(field: Field, source: ByteBuffer) {
    this.pastField(field)(source)
  }

  private pastType(type: string): Skip {
    if (isNativeType(type)) return NATIVE_CODECS[type].skip
    let skip = this.typeSkips.get(type)
    if (!skip) {
      skip = this.pastDefinition(this.definition(type))
      this.typeSkips.set(type, skip)
    }
    return skip
  }

  private pastField(field: Field): Skip {
    let skip = this.fieldSkips.get(field)
    if (!skip) {
      const type = typeOf(field)
      skip = field.isArray ? skipArray(type, this.pastType(type)) : this.pastType(type)
      this.fieldSkips.set(field, skip)
    }
    return skip
  }

  /** Fields are looked up as they are met, since a definition can hold values of its own type. */
  private pastDefinition({ name, kind, fields }: Definition): Skip {
    if (kind === 'ENUM') return NATIVE_CODECS.uint.skip
    if (kind === 'STRUCT')
      return (source) => {
        for (const field of fields) this.skipField(field, source)
      }
    const skips: Array<Skip | undefined> = []
    return (source) => {
      for (let id = source.readVarUint(); id !== 0; id = source.readVarUint()) {
        const skip = (skips[id] ??= this.pastField(this.fieldsById(name).get(id) ?? unknownField()))
        skip(source)
      }
    }
  }
}

export function createSchemaSkipper(schema: Schema) {
  return new SchemaSkipper(schema)
}
