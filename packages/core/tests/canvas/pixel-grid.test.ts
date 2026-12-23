import { expect, test } from 'bun:test'

import { pixelGridVisible } from '#core/canvas/overlays/pixel-grid'

// Checked in Figma desktop 126: the grid appears at 8 device pixels to a document pixel.
test.each([
  { density: 1, from: 8 },
  { density: 2, from: 4 }
])('at $density× density the pixel grid shows from a zoom of $from', ({ density, from }) => {
  const zooms = [from - 0.1, from]
  expect(zooms.map((zoom) => pixelGridVisible(zoom, density))).toEqual([false, true])
})
