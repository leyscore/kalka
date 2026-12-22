/** The value types Kiwi builds in, in the order the binary schema format numbers them. */
export const NATIVE_TYPES = [
  'bool',
  'byte',
  'int',
  'uint',
  'float',
  'string',
  'int64',
  'uint64'
] as const

export type NativeType = (typeof NATIVE_TYPES)[number]

/** What a schema can define, in the order the binary schema format numbers them. */
export const DEFINITION_KINDS = ['ENUM', 'STRUCT', 'MESSAGE'] as const

export type DefinitionKind = (typeof DEFINITION_KINDS)[number]

/** Where a name stands in the schema text, counted from 1; both 0 in a schema read from bytes. */
export type SchemaPosition = Record<'line' | 'column', number>

export interface Field extends SchemaPosition {
  name: string
  /** A native type or the name of a definition; null for an enum's members. */
  type: string | null
  isArray: boolean
  /** Still read past in old messages, and never written. */
  isDeprecated: boolean
  /** The ID a message writes before the field, or the number an enum member stands for. */
  value: number
}

export interface Definition extends SchemaPosition {
  name: string
  kind: DefinitionKind
  fields: Field[]
}

export interface Schema {
  package: string | null
  definitions: Definition[]
}

/** A schema that cannot be used, with the place in its text that is wrong. */
export class SchemaError extends Error {
  override name = 'SchemaError'
  readonly line: number
  readonly column: number

  constructor(message: string, at: SchemaPosition) {
    super(message)
    this.line = at.line
    this.column = at.column
  }
}

const natives: ReadonlySet<string> = new Set(NATIVE_TYPES)

export function isNativeType(type: string): type is NativeType {
  return natives.has(type)
}

export function quoted(name: string | null): string {
  return JSON.stringify(name)
}

/** The type of a field that holds a value, which every field outside an enum does. */
export function typeOf(field: Field): string {
  if (field.type !== null) return field.type
  throw new SchemaError(`Invalid type null for field ${quoted(field.name)}`, field)
}

export function definitionsByName(schema: Schema): Map<string, Definition> {
  return new Map(schema.definitions.map((definition) => [definition.name, definition]))
}
