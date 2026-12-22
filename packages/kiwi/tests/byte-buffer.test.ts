import { expect, test } from 'bun:test'

import { ByteBuffer } from '../src/schema-runtime'

/** The bytes a write makes, and what the matching read then finds in them. */
function roundTrip<Value>(
  value: Value,
  write: (target: ByteBuffer, value: Value) => void,
  read: (source: ByteBuffer) => unknown
) {
  const target = new ByteBuffer()
  write(target, value)
  const source = new ByteBuffer(target.toUint8Array())
  const found = read(source)
  expect(source.offset).toBe(target.length)
  return { bytes: [...target.toUint8Array()], found }
}

test.each([
  [0, [0]],
  [127, [0x7f]],
  [128, [0x80, 1]],
  [2 ** 32 - 1, [0xff, 0xff, 0xff, 0xff, 0x0f]]
])('writes the unsigned integer %d seven bits at a time', (value, bytes) => {
  const result = roundTrip(
    value,
    (target, uint) => target.writeVarUint(uint),
    (source) => source.readVarUint()
  )
  expect(result).toEqual({ bytes, found: value })
})

test.each([
  [0, [0]],
  [-1, [1]],
  [1, [2]],
  [-(2 ** 31), [0xff, 0xff, 0xff, 0xff, 0x0f]]
])('writes the integer %d with its sign in the lowest bit', (value, bytes) => {
  const result = roundTrip(
    value,
    (target, int) => target.writeVarInt(int),
    (source) => source.readVarInt()
  )
  expect(result).toEqual({ bytes, found: value })
})

test('writes a float in four bytes, and zero or a denormal in one', () => {
  const write = (target: ByteBuffer, value: number) => target.writeVarFloat(value)
  const read = (source: ByteBuffer) => source.readVarFloat()

  expect(roundTrip(0, write, read)).toEqual({ bytes: [0], found: 0 })
  expect(roundTrip(1e-40, write, read)).toEqual({ bytes: [0], found: 0 })
  expect(roundTrip(1, write, read)).toEqual({ bytes: [0x7f, 0, 0, 0], found: 1 })
  expect(roundTrip(-0.1, write, read).found).toBe(Math.fround(-0.1))
  expect(roundTrip(Infinity, write, read).found).toBe(Infinity)
  expect(roundTrip(Number.NaN, write, read).found).toBeNaN()
})

test('keeps every bit of a 64-bit integer, with a whole ninth byte', () => {
  for (const value of [0n, 127n, 2n ** 53n + 1n, 2n ** 56n, 2n ** 64n - 1n]) {
    const { bytes, found } = roundTrip(
      value,
      (target, long) => target.writeVarUint64(long),
      (source) => source.readVarUint64()
    )
    expect(found).toBe(value)
    expect(bytes.length).toBeLessThanOrEqual(9)
  }
  for (const value of [-1n, 2n ** 63n - 1n, -(2n ** 63n)])
    expect(
      roundTrip(
        value,
        (target, long) => target.writeVarInt64(long),
        (source) => source.readVarInt64()
      ).found
    ).toBe(value)
})

test.each(['', 'plain', 'é', '日本語', '👩‍👩‍👧', `${'long '.repeat(20)}é`])(
  'keeps the string %p',
  (value) => {
    const { bytes, found } = roundTrip(
      value,
      (target, text) => target.writeString(text),
      (source) => source.readString()
    )
    expect(found).toBe(value)
    expect(bytes).toEqual([...new TextEncoder().encode(value), 0])
  }
)

test('passes over a value exactly as far as reading it goes', () => {
  const target = new ByteBuffer()
  target.writeVarFloat(0)
  target.writeVarFloat(2.5)
  target.writeVarInt64(-(2n ** 62n))
  target.writeString('text')
  target.writeByteArray(Uint8Array.of(1, 2, 3))
  const source = new ByteBuffer(target.toUint8Array())

  source.skipVarFloat()
  source.skipVarFloat()
  source.skipVarInt64()
  source.skipString()
  source.skipByteArray()

  expect(source.offset).toBe(target.length)
})

test('refuses values their type cannot hold, and writes nothing for them', () => {
  const target = new ByteBuffer()

  expect(() => target.writeVarUint(-1)).toThrow('Outside uint range')
  expect(() => target.writeVarInt(2 ** 31)).toThrow('Outside int range')
  expect(() => target.writeVarUint64(-1n)).toThrow('Outside uint64 range')
  expect(() => target.writeVarInt64(2n ** 63n)).toThrow('Outside int64 range')
  expect(() => Reflect.apply(target.writeByteArray, target, [{ 0: 42 }])).toThrow(
    'Expected byte array'
  )
  expect(target.length).toBe(0)
})

test('leaves the null characters of a string out, so that what follows still reads', () => {
  const target = new ByteBuffer()
  for (const text of ['pas\0ted\0', '\0é\0à', '\0']) target.writeString(text)
  const source = new ByteBuffer(target.toUint8Array())

  expect([source.readString(), source.readString(), source.readString()]).toEqual([
    'pasted',
    'éà',
    ''
  ])
  expect(source.offset).toBe(target.length)
})

test('says when a string or a 64-bit integer is cut short', () => {
  expect(() => new ByteBuffer(Uint8Array.of(0x61)).readString()).toThrow('Unterminated string')
  expect(() => new ByteBuffer(Uint8Array.of(0x80)).readVarUint64()).toThrow('Unterminated 64-bit')
  expect(() => new ByteBuffer(Uint8Array.of(0x80)).skipVarInt64()).toThrow('Unterminated 64-bit')
})

test('bytes read from a Node Buffer are copies too', () => {
  const file = Buffer.from([2, 7, 8])

  const bytes = new ByteBuffer(file).readByteArray()
  file.fill(0)

  expect(bytes.constructor).toBe(Uint8Array)
  expect(bytes).toEqual(Uint8Array.of(7, 8))
})
