import { describe, expect, test } from 'bun:test'

import { randomHex, randomIndex, randomInt } from '@kalka/scene-graph/random'

describe('random values', () => {
  test('have the size that is asked for', () => {
    expect(randomHex(0)).toBeEmpty()
    expect(randomHex(8)).toMatch(/^[\da-f]{16}$/)
    expect(randomInt()).toBeInteger()
    const indexes = Array.from({ length: 100 }, () => randomIndex(10))
    for (const index of indexes) expect(index).toBeInteger()
    expect(indexes.filter((index) => index < 0 || index > 9)).toEqual([])
  })

  test.each([
    ['bytes', randomHex, [-1, 1.5]],
    ['items to choose from', randomIndex, [0, -1, 1.5]]
  ])('are refused for an impossible number of %s', (_, make, counts) => {
    for (const count of counts) expect(() => make(count)).toThrow(RangeError)
  })
})
