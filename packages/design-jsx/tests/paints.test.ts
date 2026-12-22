import { describe, expect, test } from 'bun:test'

import { linearGradient, radialGradient } from '#design-jsx/index'

/** What an agent reads when it gives a gradient something else than stops. */
const mistake = (gradient: string, ...details: string[]) =>
  [
    `${gradient}() expects an array of stops, such as [['#3b82f6', 0], ['#8b5cf6', 1]]:`,
    ...details
  ].join('\n')

describe('the stops of a gradient', () => {
  test('are pairs or objects', () => {
    const { gradientStops } = linearGradient([
      { color: '#ff0000', position: 0.25 },
      ['#0000ff', 0.75]
    ])
    expect(gradientStops).toEqual([
      { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0.25 },
      { color: { r: 0, g: 0, b: 1, a: 1 }, position: 0.75 }
    ])
  })

  const itself: { itself?: object } = {}
  itself.itself = itself

  test.each([
    ['a color', '#ff0000', '"#ff0000"'],
    ['an object', { colors: [] }, 'Object'],
    ['an object that cannot be written out', itself, 'Object'],
    ['a big number', 3n, '3'],
    ['nothing', undefined, 'undefined']
  ])('are not %s', (_, stops, received) => {
    expect(() => linearGradient(stops as never)).toThrow(
      mistake('linearGradient', `× Invalid type: Expected Array but received ${received}`)
    )
  })

  test('are each whole, or the one that is not is named', () => {
    const halfWritten = [['#ff0000', 0], ['#0000ff']] as never
    expect(() => radialGradient(halfWritten)).toThrow(
      mistake(
        'radialGradient',
        '× Expected [color, position] or { color, position } but received Array',
        '  → at 1'
      )
    )
  })
})
