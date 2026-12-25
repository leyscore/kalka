import { afterEach, expect, test } from 'bun:test'

import { chosenStyle, inStyle } from '@/app/editor/generate/styles'

afterEach(() => {
  chosenStyle.value = 'auto'
})

test('words sent as typed get the usual choices of the style, after what they say', () => {
  const sent = inStyle('product', 'A red kettle on a stove')
  expect(sent).toStartWith('A high-resolution studio product photograph. A red kettle on a stove')
  expect(sent).toContain('Where this leaves it open: ')
  expect(sent).toContain('100mm lens')
  expect(inStyle('auto', 'A red kettle on a stove')).toBe('A red kettle on a stove')
})

test('a style that no longer exists is left to Kalka', () => {
  chosenStyle.value = 'film'
  expect(chosenStyle.value).toBe('film')
  chosenStyle.value = 'toString'
  expect(chosenStyle.value).toBe('auto')
})
