import { expect, test } from 'bun:test'

import { parseCSSColor, parseCSSNumber } from '@kalka/scene-graph/css'

test('lengths are read in pixels', () => {
  const pixels = { '12': 12, '12px': 12, ' -4.5PX ': -4.5, '0.75rem': 12, '.5': 0.5 }
  for (const [value, length] of Object.entries(pixels)) expect(parseCSSNumber(value)).toBe(length)
})

test('a length that depends on more than its number is not read', () => {
  const relative = ['auto', '50%', '1.5em', '10vh', 'calc(1px + 2px)']
  for (const value of [...relative, 'abc', '', undefined]) expect(parseCSSNumber(value)).toBeNull()
})

test('a color is read unless nothing of it would show', () => {
  expect(parseCSSColor(' #ff0000 ')).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  const unseen = ['transparent', 'rgba(0, 0, 0, 0)', 'rgb(0 0 0 / 0)', '#0000']
  for (const value of [...unseen, 'nope', '', undefined]) expect(parseCSSColor(value)).toBeNull()
})
