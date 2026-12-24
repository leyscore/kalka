import { expect, test } from 'bun:test'

import { isWheelZoom, wheelPanDelta } from '#vue/shared/input/wheel'

const PIXELS = 0
const LINES = 1
const PAGES = 2

test.each<[string, [number, number], number, boolean, [number, number]]>([
  ['a turn goes up or down', [0, 24], PIXELS, false, [0, 24]],
  ['a touchpad goes both ways', [18, 3], PIXELS, false, [18, 3]],
  ['Shift lays a turn on its side', [0, 24], PIXELS, true, [24, 0]],
  ['Shift keeps the main direction of a turn', [2, -16], PIXELS, true, [-16, 0]],
  ['Shift leaves what already goes sideways', [20, 2], PIXELS, true, [20, 2]],
  ['Shift leaves what goes only sideways', [-12, 0], PIXELS, true, [-12, 0]],
  ['a line is 40 pixels', [0, 2], LINES, true, [80, 0]],
  ['a page is 800 pixels', [1, 0], PAGES, false, [800, 0]]
])('%s', (_, [deltaX, deltaY], deltaMode, shiftKey, [dx, dy]) => {
  expect(wheelPanDelta({ deltaX, deltaY, deltaMode, shiftKey })).toEqual({ dx, dy })
})

test('Ctrl or Command makes the wheel zoom', () => {
  expect(isWheelZoom({ ctrlKey: true, metaKey: false })).toBe(true)
  expect(isWheelZoom({ ctrlKey: false, metaKey: true })).toBe(true)
  expect(isWheelZoom({ ctrlKey: false, metaKey: false })).toBe(false)
})
