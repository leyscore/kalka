import { expect, test } from 'bun:test'

import { colorToDisplayCSS, resolveRGBAForPreview } from '#scene-graph/color'

test('a color of a Display P3 document is written with its own components', () => {
  const green = { r: 0, g: 1, b: 0, a: 0.5 }
  const spaces = { documentColorSpace: 'display-p3', colorSpace: 'display-p3' } as const
  expect(colorToDisplayCSS(green, spaces)).toBe('color(display-p3 0 1 0 / 0.5)')
})

test('a color of an sRGB document is converted once for a Display P3 screen', () => {
  const green = { r: 0, g: 1, b: 0, a: 1 }
  const { r, g, b } = resolveRGBAForPreview(green, { colorSpace: 'display-p3' }).color
  expect(g).toBeLessThan(1)
  expect(colorToDisplayCSS(green, { colorSpace: 'display-p3' })).toBe(
    `color(display-p3 ${r} ${g} ${b})`
  )
})
