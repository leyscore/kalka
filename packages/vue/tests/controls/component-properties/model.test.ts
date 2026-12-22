import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import {
  compatibleComponentPropertyDefinitions,
  instanceSwapOptions,
  mergedComponentPropertyValue,
  MIXED
} from '@kalka/vue'

afterEach(strikeStages)

test('components share their properties only if they have the same ones, of the same types', () => {
  const label = { id: '1:1', name: 'Label', type: 'TEXT' as const, defaultValue: 'Save' }
  const shown = { id: '1:2', name: 'Shown', type: 'BOOLEAN' as const, defaultValue: 'true' }
  const shared = (other: (typeof label | typeof shown)[]) =>
    compatibleComponentPropertyDefinitions([[label, shown], other])
  expect(shared([{ ...label }, { ...shown }])).toEqual([label, shown])
  expect(shared([{ ...shown, id: label.id }])).toEqual([])
})

test('a property has the value of all instances, or a mixed one', () => {
  expect(mergedComponentPropertyValue(['A', 'A'])).toBe('A')
  expect(mergedComponentPropertyValue(['A', 'B'])).toBe(MIXED)
})

test('an instance is swapped for a preferred component first; a missing one is listed too', () => {
  const s = setStage({
    plain: ['COMPONENT', [0, 0, 50, 50], { name: 'Plain' }],
    star: ['COMPONENT', [0, 0, 50, 50], { name: 'Star', componentKey: 'star-key' }]
  })
  const property = {
    id: '1:3',
    name: 'Icon',
    type: 'INSTANCE_SWAP' as const,
    defaultValue: s.id('plain'),
    preferredValues: ['star-key']
  }
  const components = [s.layer('plain'), s.layer('star')]
  expect(instanceSwapOptions(s.editor.graph, components, property, 'gone')).toEqual([
    { value: s.id('star'), label: 'Star', preferred: true },
    { value: s.id('plain'), label: 'Plain', preferred: false },
    { value: 'gone', label: 'gone', missing: true }
  ])
})
