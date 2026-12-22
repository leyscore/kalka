import { describe, expect, test } from 'bun:test'

import {
  decodeBinarySchema,
  encodeBinarySchema,
  expectEnumValue,
  expectFieldNumber,
  findField,
  parseSchema,
  SchemaError,
  validateSchema
} from '../src/schema-runtime'

const TEXT = `package Shapes; // the name is optional

enum Unit { PX = 0; EM = 4; }
struct Size { float w; float h; Unit unit; }
message Shape {
  uint id = 1;
  Size[] sizes = 3;
  string old = 7 [deprecated];
}
`

/** The error a schema's text gives, as its message and where it points. */
function errorOf(text: string): unknown {
  try {
    parseSchema(text)
  } catch (error) {
    if (error instanceof SchemaError) return [error.message, error.line, error.column]
    throw error
  }
  return undefined
}

describe('schema text', () => {
  test('gives each definition its kind, its fields and their places in the text', () => {
    const schema = parseSchema(TEXT)

    expect(schema.package).toBe('Shapes')
    expect(schema.definitions.map(({ name, kind }) => `${kind} ${name}`)).toEqual([
      'ENUM Unit',
      'STRUCT Size',
      'MESSAGE Shape'
    ])
    expect(findField(schema, 'Shape', 'sizes')).toEqual({
      name: 'sizes',
      type: 'Size',
      isArray: true,
      isDeprecated: false,
      value: 3,
      line: 7,
      column: 10
    })
    expect(findField(schema, 'Shape', 'old')?.isDeprecated).toBe(true)
    expect(findField(schema, 'Size', 'h')?.value).toBe(2)
  })

  test.each([
    ['message A { uint x = 1 }', ['Expected ";" but found "}"', 1, 24]],
    ['message A {\n  uint x = 007;\n}', ['Invalid integer "007"', 2, 12]],
    ['message A { Missing x = 1; }', ['The type "Missing" is not defined for field "x"', 1, 21]],
    ['message A { uint x = 1; int y = 1; }', ['The id for field "y" is used twice', 1, 29]],
    ['message A { uint x = 0; }', ['The id for field "x" must be positive', 1, 18]],
    ['struct A { uint x [deprecated]; }', ['Cannot deprecate this field', 1, 19]],
    ['struct A { B b; }\nstruct B { A a; }', ['Recursive nesting of "A" is not allowed', 1, 8]],
    ['message uint {}', ['The type "uint" is defined twice', 1, 9]],
    ['message ByteBuffer {}', ['The type name "ByteBuffer" is reserved', 1, 9]],
    ['message A { # }', ['Syntax error "#"', 1, 13]],
    ['table A {}', ['Unexpected token "table"', 1, 1]]
  ])('says what is wrong in %p, and where', (text, error) => {
    expect(errorOf(text)).toEqual(error)
  })

  test('allows types that hold themselves where a value can still end', () => {
    expect(errorOf('message Tree { Tree child = 1; }')).toBeUndefined()
    expect(errorOf('struct Tree { Tree[] children; }')).toBeUndefined()
  })
})

test('the binary form keeps all but the positions, the package and deprecation', () => {
  const schema = parseSchema(TEXT)

  const { package: name, definitions } = decodeBinarySchema(encodeBinarySchema(schema))

  expect(name).toBeNull()
  expect(definitions).toEqual(
    schema.definitions.map((definition) => ({
      ...definition,
      line: 0,
      column: 0,
      fields: definition.fields.map((field) => ({
        ...field,
        line: 0,
        column: 0,
        isDeprecated: false
      }))
    }))
  )
})

describe('checks', () => {
  test('find names and enum values used twice', () => {
    expect(() => validateSchema(parseSchema(TEXT))).not.toThrow()
    expect(() => validateSchema(parseSchema('struct A { int x; int x; }'))).toThrow(
      'The field "x" is defined twice in "A"'
    )
    expect(() => validateSchema(parseSchema('enum A { X = 1; Y = 1; }'))).toThrow(
      'The enum value 1 is used twice in "A"'
    )
  })

  test('hold a schema to the numbers expected of it', () => {
    const schema = parseSchema(TEXT)

    expectFieldNumber(schema, 'Shape', 'sizes', 3)
    expectEnumValue(schema, 'Unit', 'EM', 4)
    expect(() => expectFieldNumber(schema, 'Shape', 'sizes', 2)).toThrow('got 3')
    expect(() => expectFieldNumber(schema, 'Shape', 'gone', 2)).toThrow('Missing field Shape.gone')
    expect(() => expectEnumValue(schema, 'Shape', 'id', 1)).toThrow('not an enum')
  })
})
