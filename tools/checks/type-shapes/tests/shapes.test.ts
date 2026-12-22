import { expect, test } from 'bun:test'

import { duplicatesAmong, shapesIn } from '../src/shapes.ts'

function duplicates(...types: string[]): string[] {
  const shapes = types.flatMap((type, index) => shapesIn(`${index}.ts`, type))
  return duplicatesAmong(shapes).map((group) =>
    group.map(({ file, line, name }) => `${file}:${line} ${name}`).join(' = ')
  )
}

test.each([
  [
    'members in another order',
    'interface A { x: number; y: string }',
    'type B = { y: string; x: number }'
  ],
  [
    'unions in another order, and parentheses',
    "interface A { x: 'a' | 2 | null; y: Array<string> }",
    "interface B { x: null | 2 | ('a'); y: Array<string> }"
  ],
  [
    'one member with several of its own',
    'interface A { x: { y: 1; z: 2 } }',
    'type B = { x: { z: 2; y: 1 } }'
  ],
  [
    'nested objects and indexes',
    'interface A { x: { b: A.B; a?: 1 }; [key: string]: unknown }',
    "interface B { [name: string]: unknown; 'x': { a?: 1, b: A.B } }"
  ]
])('%s are the same shape', (_case, one, other) => {
  expect(duplicates(one, other)).toEqual(['0.ts:1 A = 1.ts:1 B'])
})

test.each([
  ['an optional member', '{ x: number; y: string }', '{ x?: number; y: string }'],
  ['another type', '{ x: number; y: string }', '{ x: number; y: number }'],
  ['another literal', '{ x: 1; y: string }', '{ x: "1"; y: string }'],
  ['true and false', '{ x: true; y: string }', '{ x: false; y: string }'],
  ['another parameter', '{ x: Set<string>; y: string }', '{ x: Set<number>; y: string }'],
  ['an array', '{ x: string[]; y: string }', '{ x: string; y: string }'],
  ['a single member', '{ x: number }', '{ x: number }'],
  ['methods only', '{ x(): void; y(): void }', '{ x(): void; y(): void }']
])('%s does not make a duplicate', (_case, one, other) => {
  expect(duplicates(`type A = ${one}`, `type B = ${other}`)).toEqual([])
})

test('types are found inside functions and named with their line', () => {
  const nested = 'function f() {\n\n  /** Notes. */\n  interface Inner { x: 1; y: 2 }\n}'
  expect(duplicates(nested, 'export type Outer = { x: 1; y: 2 }')).toEqual([
    '0.ts:4 Inner = 1.ts:1 Outer'
  ])
})
