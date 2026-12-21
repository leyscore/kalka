import { expect, test } from 'bun:test'

import {
  choicesHold,
  collectionChoice,
  modeTarget,
  targetKey
} from '@/app/editor/tokens/import-choices'

import { themeWith } from '#tests/helpers/theme-tokens'

const readMode = (name: string) => ({ name, tokens: [], isDefault: false, condition: undefined })
const read = {
  name: 'Colors',
  modeAttribute: undefined,
  modes: [readMode('Base'), readMode('Dark')]
}

test('a collection that exists is matched to its modes by name', () => {
  const { graph } = themeWith()
  expect(collectionChoice(graph, 'existing:theme', read)).toEqual({
    target: { kind: 'existing', collectionId: 'theme' },
    modes: [
      { kind: 'existing', modeId: 'base' },
      { kind: 'new', name: 'Dark' }
    ]
  })
})

test('a new or skipped collection has new modes', () => {
  const { graph } = themeWith()
  const modes = [
    { kind: 'new', name: 'Base' },
    { kind: 'new', name: 'Dark' }
  ] as const
  expect(collectionChoice(graph, 'new', read)).toEqual({
    target: { kind: 'new', name: 'Colors' },
    modes: [...modes]
  })
  expect(collectionChoice(graph, 'skip', read)).toEqual({
    target: { kind: 'skip' },
    modes: [...modes]
  })
})

test.each(['new', 'skip', 'existing:dark'])('%s survives a round trip through a select', (key) => {
  expect(targetKey(modeTarget(key, 'Dark'))).toBe(key)
})

test('choices hold until what they name is gone from the document', () => {
  const { graph } = themeWith()
  const options = {
    collections: [collectionChoice(graph, 'existing:theme', read)],
    addMissing: true,
    styles: true
  }
  expect(choicesHold(graph, options)).toBe(true)

  const theme = graph.variableCollections.get('theme')
  if (theme) theme.modes = [{ modeId: 'other', name: 'Other' }]
  expect(choicesHold(graph, options)).toBe(false)

  graph.variableCollections.delete('theme')
  expect(choicesHold(graph, options)).toBe(false)
})
