import { describe, expect, test } from 'bun:test'

import { layOut, type Box } from '#core-tests/helpers/laid-out'

const PADDING = { paddingTop: 1, paddingRight: 20, paddingBottom: 300, paddingLeft: 4000 }

describe('one after the other', () => {
  const steps: Box[] = [
    [30, 10],
    [50, 20],
    [70, 30]
  ]

  test('in a row or in a column, with the item spacing between them', () => {
    expect(layOut([400, 200], steps).places.map(([x, y]) => [x, y])).toEqual([
      [0, 0],
      [30, 0],
      [80, 0]
    ])
    const column = { layoutMode: 'VERTICAL', itemSpacing: 5 } as const
    expect(layOut([200, 400, column], steps).places.map(([x, y]) => [x, y])).toEqual([
      [0, 0],
      [0, 15],
      [0, 40]
    ])
  })

  test('after the padding, where spacing between lines means nothing', () => {
    const { places } = layOut(
      [5000, 400, { ...PADDING, itemSpacing: 6, counterAxisSpacing: 90 }],
      steps
    )
    expect(places.map(([x, y]) => [x, y])).toEqual([
      [4000, 1],
      [4036, 1],
      [4092, 1]
    ])
  })
})

describe('on lines', () => {
  const wrap = { layoutWrap: 'WRAP' } as const
  const tile: Box = [45, 30]

  test('a layer that does not fit starts the next one', () => {
    expect(layOut([100, 200, wrap], [tile, tile, tile]).places).toEqual([
      [0, 0, 45, 30],
      [45, 0, 45, 30],
      [0, 30, 45, 30]
    ])
    // With 11 between them, two tiles are a pixel too wide.
    const tight = layOut([100, 200, { ...wrap, itemSpacing: 11 }], [tile, tile])
    expect(tight.places[1]).toEqual([0, 30, 45, 30])
  })

  test('item spacing is along a line, the other spacing between lines', () => {
    const gaps = { ...wrap, itemSpacing: 4, counterAxisSpacing: 13 }
    expect(
      layOut([100, 200, gaps], [tile, tile, tile, tile]).places.map(([x, y]) => [x, y])
    ).toEqual([
      [0, 0],
      [49, 0],
      [0, 43],
      [49, 43]
    ])
    const columns = layOut([200, 70, { ...gaps, layoutMode: 'VERTICAL' }], [tile, tile, tile, tile])
    expect(columns.places.map(([x, y]) => [x, y])).toEqual([
      [0, 0],
      [0, 34],
      [58, 0],
      [58, 34]
    ])
  })

  test.each([
    ['AUTO', [0, 20, 40]],
    ['SPACE_BETWEEN', [0, 140, 280]]
  ] as const)('%s puts three lines at %p', (counterAxisAlignContent, tops) => {
    const line: Box = [80, 20]
    const { places } = layOut([100, 300, { ...wrap, counterAxisAlignContent }], [line, line, line])
    expect(places.map(([, y]) => y)).toEqual([...tops])
  })
})
