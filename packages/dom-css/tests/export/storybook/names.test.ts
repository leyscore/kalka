import { expect, test } from 'bun:test'

import { claimName, identifierName, storyId } from '#dom-css/export/storybook/names'
import { sanitize } from 'storybook/internal/csf'

// Storybook has no function for this that a browser can load, so Kalka has its own.
test.each([
  'Library/Card',
  'library/card',
  'Library/Card 2',
  'A-B',
  'A§B',
  'Größe/Knopf',
  'Emoji 🙂/Face',
  'Lib `x` "q"/Button\'s "set"',
  '—/?'
])('the id of %j is the one that Storybook gives it', (title) => {
  expect(storyId(title)).toBe(sanitize(title))
})

test.each([
  ['Size=Small, Kind=a"b', 'SizeSmallKindAB'],
  ['Größe', 'Größe'],
  ['Kind=🙂 smile', 'KindSmile'],
  // No identifier starts with a digit, or is empty.
  ['2xl', 'Variant2Xl'],
  ['🙂', 'Variant']
])('%j is exported as %s', (name, identifier) => {
  expect(identifierName(name, 'Variant')).toBe(identifier)
})

test('a name that is taken gets a number', () => {
  const taken = new Set<string>()
  const claim = (name: string) => claimName(name, taken, { key: (each) => each.toLowerCase() })
  expect(claim('Card')).toBe('Card')
  expect(claim('card')).toBe('card2')
  expect(claim('CARD')).toBe('CARD3')
  expect(claimName('Chip', new Set(['Chip']), { separator: ' ' })).toBe('Chip 2')
})
