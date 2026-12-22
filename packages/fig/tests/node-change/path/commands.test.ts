import { describe, expect, test } from 'bun:test'

import { encodePathCommandsBlob, type OutlineCommand } from '@kalka/fig/node-change'

/** The bytes of an outline in a file: for each command its number, then its 32-bit coordinates. */
function packed(...commands: Array<[code: number, ...coordinates: number[]]>): Uint8Array {
  return Uint8Array.from(
    commands.flatMap(([code, ...coordinates]) => {
      const view = new DataView(new ArrayBuffer(coordinates.length * 4))
      for (const [index, value] of coordinates.entries()) view.setFloat32(index * 4, value, true)
      return [code, ...new Uint8Array(view.buffer)]
    })
  )
}

const LEAF: OutlineCommand[] = [
  { type: 'M', x: 2, y: 4 },
  { type: 'L', x: 6, y: -8 },
  { type: 'C', x1: 2, y1: -4, x2: 6, y2: 8, x: 10, y: 12 },
  { type: 'Q', x1: 16, y1: 18, x: 22, y: 24 },
  { type: 'Z' }
]
// At half the size, with y going up. The curve with one handle is written as one with two.
const LEAF_BYTES = packed(
  [1, 1, -2],
  [2, 3, 4],
  [4, 1, 2, 3, -4, 5, -6],
  [4, 7, -8, 9, -10, 11, -12],
  [0]
)

describe('the outline of a letter in a file', () => {
  test('is for a font size of 1', () => {
    expect(encodePathCommandsBlob(LEAF, 2)).toEqual(LEAF_BYTES)
  })

  test('has zeros for the coordinates that are missing', () => {
    const bare = ['M', 'C', 'Q', 'Z'].map((type) => ({ type }))
    expect(encodePathCommandsBlob(bare, 2)).toEqual(
      packed([1, 0, 0], [4, 0, 0, 0, 0, 0, 0], [4, 0, -0, 0, -0, 0, -0], [0])
    )
  })

  test('is without the commands that a file cannot have', () => {
    expect(encodePathCommandsBlob([])).toEqual(packed())
    expect(encodePathCommandsBlob([{ type: 'arc' }])).toEqual(packed())
    // This one is before a curve, which starts from where the command before ended.
    const withArc = LEAF.toSpliced(3, 0, { type: 'arc', x: 999 })
    expect(encodePathCommandsBlob(withArc, 2)).toEqual(LEAF_BYTES)
  })

  test('can be long, and is not written over by the next', () => {
    const times = 1000
    const long = encodePathCommandsBlob(Array.from({ length: times }, () => LEAF).flat(), 2)
    encodePathCommandsBlob(LEAF, 2).fill(0)
    const expected = new Uint8Array(LEAF_BYTES.length * times)
    for (let index = 0; index < times; index++) expected.set(LEAF_BYTES, index * LEAF_BYTES.length)
    expect(long).toEqual(expected)
  })
})
