import { expect, test } from 'bun:test'

import { charactersOf } from '#fig-tests/helpers/occurrences'
import { interpretInstance } from '#fig/instance-overrides/interpret'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import saved from './fixtures/saved-swap-paths.json'

// Instances of component "Source" were swapped in Figma for "Replacement", 10965:1261, and the
// file was saved from there. What each should be is what Figma showed before saving.
const read = (id: number) => interpretInstance(saved as NodeChange[], `10965:${id}`)

test.each([
  ['nothing was changed', 1263, { size: { x: 160, y: 64 } }, 'Replacement label'],
  ['size, opacity and text were', 1266, { size: { x: 120, y: 50 } }, 'Edited label']
])('a swapped instance where %s', (_what, id, properties, text) => {
  const shown = read(id)
  expect(shown.mainComponentId).toBe('10965:1261')
  expect(shown.properties).toMatchObject(properties)
  expect(shown.properties.opacity).toBeCloseTo(id === 1266 ? 0.6 : 1)
  expect(shown.children.map(charactersOf)).toEqual([text])
})

// The instance is in component "Host", where its text was changed before the swap.
test.each([
  ['has the text it had when Figma saved it for the new label', 1272, 'Inherited edit'],
  ['has the text of the new component when Figma saved none', 1276, 'Replacement label']
])('an instance swapped inside another %s', (_what, id, text) => {
  const [inner] = read(id).children
  expect(inner).toMatchObject({
    sourceId: '10965:1270',
    mainComponentId: '10965:1261',
    properties: { size: { x: 100, y: 40 } }
  })
  expect(inner.children.map(({ sourceId }) => sourceId)).toEqual(['10965:1262'])
  expect(inner.children.map(charactersOf)).toEqual([text])
})
