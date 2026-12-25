import { expect, test } from 'bun:test'

import { COLOR_VISIONS, colorVisionMatrix } from '@/app/editor/canvas/color-vision'

/** What a color of linear light becomes, by the rows of a filter's matrix. */
function seen(vision: (typeof COLOR_VISIONS)[number], color: number[]): number[] {
  const values = colorVisionMatrix(vision).split(' ').map(Number)
  expect(values).toHaveLength(20)
  return [0, 5, 10].map((row) =>
    color.reduce((sum, light, column) => sum + light * values[row + column], 0)
  )
}

test('white and greys stay what they are, whoever looks', () => {
  for (const vision of COLOR_VISIONS)
    for (const grey of [1, 0.4])
      for (const light of seen(vision, [grey, grey, grey])) expect(light).toBeCloseTo(grey, 3)
})

test('nothing is left of a color without any cone', () => {
  const [red, green, blue] = seen('achromatopsia', [1, 0, 0])
  expect([green, blue]).toEqual([red, red])
})
