import {
  definitionsByName,
  quoted,
  SchemaError,
  type Definition,
  type DefinitionKind,
  type Field,
  type Schema
} from './schema'

export function findDefinition(schema: Schema, name: string): Definition | null {
  return definitionsByName(schema).get(name) ?? null
}

export function findField(schema: Schema, type: string, name: string): Field | null {
  return findDefinition(schema, type)?.fields.find((field) => field.name === name) ?? null
}

/** The first field whose `key` another field before it has. */
function repeated({ fields }: Definition, key: 'name' | 'value'): Field | undefined {
  const seen = new Set<string | number>()
  return fields.find((field) => seen.size === seen.add(field[key]).size)
}

/** Checks what a schema read from bytes, or built by hand, can still get wrong. */
export function validateSchema(schema: Schema): void {
  for (const definition of schema.definitions) {
    const within = quoted(definition.name)
    const name = repeated(definition, 'name')
    if (name)
      throw new SchemaError(`The field ${quoted(name.name)} is defined twice in ${within}`, name)
    const value = definition.kind === 'ENUM' ? repeated(definition, 'value') : undefined
    if (value)
      throw new SchemaError(`The enum value ${value.value} is used twice in ${within}`, value)
  }
}

function expectNumber(
  schema: Schema,
  path: readonly [type: string, name: string],
  number: number,
  expected: { enum: boolean; called: string }
): void {
  const label = path.join('.')
  const kind: DefinitionKind | undefined = findDefinition(schema, path[0])?.kind
  if (expected.enum && kind !== undefined && kind !== 'ENUM')
    throw new Error(`${path[0]} is a ${kind}, not an enum`)
  const field = findField(schema, ...path)
  if (!field) throw new Error(`Missing ${expected.called} ${label}`)
  if (field.value !== number)
    throw new Error(`Expected ${label} to be number ${number}, got ${field.value}`)
}

/** Throws unless a message's field has this ID, so a schema update cannot renumber it unseen. */
export function expectFieldNumber(schema: Schema, type: string, field: string, id: number): void {
  expectNumber(schema, [type, field], id, { enum: false, called: 'field' })
}

/** Throws unless an enum's member stands for this number. */
export function expectEnumValue(schema: Schema, type: string, member: string, value: number): void {
  expectNumber(schema, [type, member], value, { enum: true, called: 'enum member' })
}
