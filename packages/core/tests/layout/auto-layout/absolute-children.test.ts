import { expect, test } from 'bun:test'

import { layOut } from '#core-tests/helpers/laid-out'

test('a row lays its layers out as if those out of it were not there', () => {
  const hug = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
  const { size, places } = layOut(
    [400, 200, hug],
    [
      [50, 40],
      [100, 100, { layoutPositioning: 'ABSOLUTE', x: 300, y: 150 }],
      [60, 30]
    ]
  )
  expect(size).toEqual([110, 40])
  expect(places).toEqual([
    [0, 0, 50, 40],
    [300, 150, 100, 100],
    [50, 0, 60, 30]
  ])
})

test('a layer out of a row that has a size and a gap stays where it is', () => {
  const { places } = layOut(
    [400, 200, { itemSpacing: 10 }],
    [
      [50, 50],
      [80, 40, { layoutPositioning: 'ABSOLUTE', x: 200, y: 100 }]
    ]
  )
  expect(places).toEqual([
    [0, 0, 50, 50],
    [200, 100, 80, 40]
  ])
})
