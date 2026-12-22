import { expect, test } from 'bun:test'

import { aliasTarget, parseTokenValueText, tokenValueText } from '@/app/editor/tokens/values'

import { RED, token } from '#tests/helpers/theme-tokens'

const gutter = { ...token('Gutter', 'FLOAT', 24), unit: 'rem' as const }

test('numbers are shown and typed in the unit of their token', () => {
  expect(tokenValueText(gutter, 24)).toBe('1.5')
  expect(tokenValueText(gutter, 10)).toBe('0.625')
  expect(parseTokenValueText(gutter, '2')).toBe(32)
})

test.each(['wide', '', '  ', 'Infinity'])('a number token refuses %p', (typed) => {
  expect(parseTokenValueText(gutter, typed)).toBeUndefined()
})

test('text is kept as typed, blank included', () => {
  const font = token('Font', 'STRING', 'Inter')
  expect(parseTokenValueText(font, ' Inter, serif')).toBe(' Inter, serif')
  expect(parseTokenValueText(font, '')).toBe('')
})

test('only an alias has a target, and what is not text has none to show', () => {
  expect(aliasTarget({ aliasId: 'gutter' })).toBe('gutter')
  expect(aliasTarget(RED)).toBeUndefined()
  expect(aliasTarget(undefined)).toBeUndefined()
  expect(tokenValueText(gutter, { aliasId: 'other' })).toBe('')
})
