import { describe, expect, spyOn, test } from 'bun:test'

import {
  ByteBuffer,
  compileSchema,
  createSchemaSkipper,
  decodeWhole,
  parseSchema,
  type HeaderFields,
  type RuntimeMessage,
  type Schema
} from '../src/schema-runtime'

const schema = parseSchema(`
enum Kind { LEAF = 1; BRANCH = 5; }
struct Point { float x; float y; }
message Node {
  uint id = 1;
  Kind kind = 2;
  Point[] outline = 3;
  Node[] children = 4;
  string gone = 5 [deprecated];
  byte[] blob = 6;
  int64 stamp = 7;
  bool open = 8;
}
`)

const TREE = {
  id: 1,
  kind: 'BRANCH',
  outline: [
    { x: 0, y: -2.5 },
    { x: 8, y: 1 }
  ],
  children: [{ id: 2, kind: 'LEAF', children: [{ id: 3, open: true }] }],
  blob: Uint8Array.of(0, 255),
  stamp: -(2n ** 40n),
  open: false
}

interface NodeCodec {
  encodeNode(message: object, target?: ByteBuffer): Uint8Array
  decodeNode(source: Uint8Array | ByteBuffer): RuntimeMessage
}

function nodeCodec(headers?: HeaderFields, from: Schema = schema) {
  return compileSchema(from, headers) as ReturnType<typeof compileSchema> & NodeCodec
}

describe('a compiled schema', () => {
  test('reads back every kind of value it writes', () => {
    const codec = nodeCodec()

    expect<unknown>(codec.decodeNode(codec.encodeNode(TREE))).toEqual(TREE)
  })

  test('writes fields in the order of the schema, whatever the order they were set in', () => {
    const codec = nodeCodec()

    expect(codec.encodeNode({ open: true, id: 7, unknown: 1, kind: undefined })).toEqual(
      codec.encodeNode({ id: 7, open: true })
    )
    expect([...codec.encodeNode({ open: true, id: 7 })]).toEqual([1, 7, 8, 1, 0])
  })

  test('has each enum as names by number and numbers by name', () => {
    const codec = nodeCodec()

    expect<unknown>(codec.Kind).toEqual({ LEAF: 1, BRANCH: 5, 1: 'LEAF', 5: 'BRANCH' })
    expect(codec.encodeNode({ kind: 5 })).toEqual(codec.encodeNode({ kind: 'BRANCH' }))
    expect(() => codec.encodeNode({ kind: 'ROOT' })).toThrow('Invalid value "ROOT" for enum "Kind"')
  })

  test('passes over deprecated fields and says when a struct lacks one', () => {
    const newer = parseSchema('message Node { string gone = 5; uint id = 1; }')
    const bytes = nodeCodec(undefined, newer).encodeNode({ gone: 'old', id: 4 })

    expect(nodeCodec().decodeNode(bytes)).toEqual({ id: 4 })
    expect(() => nodeCodec().encodeNode({ outline: [{ x: 1 }] })).toThrow(
      'Missing required field "y"'
    )
  })

  test('refuses a message with a field the schema does not have', () => {
    expect(() => nodeCodec().decodeNode(Uint8Array.of(99, 0))).toThrow()
  })

  test('appends to a buffer, and reads from where one stands', () => {
    const codec = nodeCodec()
    const buffer = new ByteBuffer()

    expect(codec.encodeNode({ id: 1 }, buffer)).toBeUndefined()
    codec.encodeNode({ id: 2 }, buffer)

    expect([codec.decodeNode(buffer), codec.decodeNode(buffer)]).toEqual([{ id: 1 }, { id: 2 }])
  })

  test('makes its buffers from the class set on it', () => {
    let made = 0
    const codec = nodeCodec()
    codec.ByteBuffer = class extends ByteBuffer {
      constructor(data?: Uint8Array) {
        super(data)
        made++
      }
    }

    codec.decodeNode(codec.encodeNode({ id: 1 }))

    expect(made).toBe(2)
  })

  test('works where a page forbids making code from text', () => {
    const original = globalThis.Function
    const refuse = () => {
      throw new EvalError('unsafe-eval')
    }
    globalThis.Function = new Proxy(original, { construct: refuse, apply: refuse })
    const evaluate = spyOn(globalThis, 'eval').mockImplementation(refuse)
    try {
      const codec = nodeCodec()
      expect<unknown>(codec.decodeNode(codec.encodeNode(TREE))).toEqual(TREE)
    } finally {
      globalThis.Function = original
      evaluate.mockRestore()
    }
  })

  test.each(['Missing', 'constructor'])('refuses a field of the undefined type %s', (type) => {
    const [, point, node] = schema.definitions
    const broken = { ...node.fields[0], name: 'value', type, line: 5, column: 3 }
    const compile = () =>
      compileSchema({ package: null, definitions: [point, { ...node, fields: [broken] }] })

    expect(compile).toThrow(`Invalid type "${type}" for field "value"`)
    expect(compile).toThrow(expect.objectContaining({ line: 5, column: 3 }))
  })
})

test('a skipper stops where a decoder would', () => {
  const bytes = nodeCodec().encodeNode(TREE)
  const source = new ByteBuffer(bytes)

  createSchemaSkipper(schema).skipValue('Node', source)

  expect(source.offset).toBe(bytes.length)
})

describe('headers', () => {
  const HEADERS = { Node: ['id', 'children'] }
  const decode = (headers?: HeaderFields) =>
    nodeCodec(headers).decodeNode(nodeCodec().encodeNode(TREE))

  test('hold the named fields, at every depth', () => {
    expect<unknown>(decode(HEADERS)).toEqual({
      id: 1,
      children: [{ id: 2, children: [{ id: 3 }] }]
    })
  })

  test('read whole into a new message each time, all the way down', () => {
    const header = decode(HEADERS)

    expect<unknown>(decodeWhole(header)).toEqual(TREE)
    expect(decodeWhole(header)).not.toBe(decodeWhole(header))
  })

  test('are only what was decoded as one, not a copy of it', () => {
    const header = decode(HEADERS)

    for (const other of [decode(), { ...header }, structuredClone(header)])
      expect(decodeWhole(other)).toBeUndefined()
  })
})
