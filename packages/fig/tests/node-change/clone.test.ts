import { expect, test } from 'bun:test'

import { cloneRecord } from '#fig/node-change/clone'

/** Every object in a value, itself included. */
function* objectsIn(value: unknown): Generator<object> {
  if (typeof value !== 'object' || value === null) return
  yield value
  if (ArrayBuffer.isView(value) || value instanceof Date) return
  const inner = value instanceof Map ? value.values() : Object.values(value)
  for (const each of inner) yield* objectsIn(each)
}

test('a copy of a record is the same, and has nothing in common with it', () => {
  const record = {
    name: 'Card',
    size: { x: 1, y: 2 },
    fillPaints: [{ color: { r: 1, g: 0, b: 0, a: 1 }, stops: [{ position: 0 }] }],
    textData: { characters: 'Hello', styleOverrideTable: [{ fontSize: 12 }] },
    bytes: Uint8Array.of(1, 2, 3),
    empty: { null: null, undefined, zero: 0, text: '', no: false },
    // Not what a record is made of, but nothing says so.
    others: { date: new Date(0), map: new Map([['a', { b: 1 }]]) }
  }
  const copy = cloneRecord(record)
  expect(copy).toStrictEqual(record)
  const originals = new Set(objectsIn(record))
  const shared = [...objectsIn(copy)].filter((each) => originals.has(each))
  expect(shared).toEqual([])
  expect(originals.size).toBeGreaterThan(10)

  copy.bytes[0] = 9
  expect(record.bytes[0]).toBe(1)
})
