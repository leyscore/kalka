import { expect, test } from 'bun:test'

import { frame, line, rectangle, size, solid } from '#dom-css-tests/drawing'
import { exported } from '#dom-css-tests/export/exported'

/** The color of the outline of a card, when it is not the plain one of its stroke. */
function mixedColor(weight: number, hairlineScale?: number | string): string | undefined {
  const strokes = [line(weight, solid(0.5, 0.32, 0.51))]
  const card = rectangle('Card', { ...size(100, 40), strokes, strokeWeight: weight })
  const board = exported(frame('Board', size(200, 200), card), { hairlineScale })
  return board.at('Card').inlineStyle?.['outline-color']
}

test('a stroke thinner than a pixel of the screen has as much color as it covers, as in Figma', () => {
  // A browser draws at least a whole pixel of the screen, in full color.
  expect(mixedColor(0.25, 1)).toMatch(/^color-mix\(in srgb.*25%/)
  // With four of them to a pixel of CSS, the stroke covers a whole one.
  expect(mixedColor(0.25, 4)).toBeUndefined()
  expect(mixedColor(1, 1)).toBeUndefined()
})

test('its scale can be one that the page sets, as the zoom of the canvas', () => {
  const scale = 'var(--kalka-device-scale, 1)'
  expect(mixedColor(0.5, scale)).toContain(scale)
})

test('it has its full color when the scale is not known', () => {
  expect(mixedColor(0.25)).toBeUndefined()
})
