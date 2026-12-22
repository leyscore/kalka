import { expect, test } from 'bun:test'

import { fuzzyFilter, fuzzySearch } from '#vue/shared/search/fuzzy'

const COMMANDS = [
  { name: 'Export selection', about: 'save a file as png or svg' },
  { name: 'Export page', about: 'save a file' },
  { name: 'Guides', about: 'rulers and layout' }
]
type Key = keyof (typeof COMMANDS)[number]

const found = (query: string, ...keys: Key[]) =>
  fuzzySearch(COMMANDS, keys, query).map(({ name }) => name)
const kept = (query: string, ...keys: Key[]) =>
  fuzzyFilter(COMMANDS, keys, query).map(({ name }) => name)

test('a search puts the closest match first', () => {
  expect(found('export page', 'name').at(0)).toBe('Export page')
})

test('a search forgives a letter left out', () => {
  expect(found('gudes', 'name')).toEqual(['Guides'])
})

test('a search looks only in the keys it is given', () => {
  expect(found('rulers', 'name')).toEqual([])
  expect(found('rulers', 'name', 'about')).toEqual(['Guides'])
})

test('a filter keeps the order of the list, and all of it until something is typed', () => {
  expect(kept('export', 'name')).toEqual(['Export selection', 'Export page'])
  expect(kept('  ', 'name')).toEqual(COMMANDS.map(({ name }) => name))
})
