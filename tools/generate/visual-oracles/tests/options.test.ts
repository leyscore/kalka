import { expect, test } from 'bun:test'

import { numberOption } from '#visual/options'

test('a number option is read within its limits', () => {
  expect(numberOption('scale', '2')).toBe(2)
  expect(numberOption('scale', '8', { upTo: 8 })).toBe(8)
})

test.each(['', '0', '-1', '9', 'big'])('refuses a scale of "%s"', (value) => {
  expect(() => numberOption('scale', value, { upTo: 8 })).toThrow('--scale must be a number')
})
