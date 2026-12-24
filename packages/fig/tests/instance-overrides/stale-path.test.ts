import { describe, expect, test } from 'bun:test'

import { expectPathError } from '#fig-tests/helpers/errors'
import { guid } from '#fig-tests/helpers/guid'
import {
  assign,
  charactersOf,
  shownBy,
  swappedFor,
  tiedTo,
  written,
  type Property
} from '#fig-tests/helpers/occurrences'
import { idOf, instanceOf, layer, override } from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'
import { interpretInstance } from '#fig/instance-overrides/interpret'
import type { InterpretInstanceOptions } from '#fig/instance-overrides/occurrence/types'
import { symbolDataOf } from '#fig/instance-overrides/types'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import chevron from './fixtures/stale-chevron-override.json'

// Files keep changes made to layers that are gone since. Each is an error, unless who reads the
// file asks to be told. It is never taken for another layer, however alike.

const GONE = layer('FRAME', { name: 'Gone' })

function told() {
  const heard: unknown[] = []
  const hear = (diagnostic: unknown) => void heard.push(diagnostic)
  return { heard, hear }
}

// From the shadcn/ui kit: instance 7:95 has a colour for layer 7:93, and its component 7:94 has a
// single layer, 94:5438.
describe('a colour kept for a layer that a component no longer has', () => {
  const records = () => structuredClone(chevron) as NodeChange[]
  const missing = {
    ownerId: '7:95',
    mainComponentId: '7:94',
    path: [guid(93, 7)],
    reason: 'missing-target'
  }

  test('is told, and not given to the layer there is', () => {
    const { heard, hear } = told()
    const { children } = interpretInstance(records(), '7:95', { onUnresolvedProperty: hear })
    expect(heard).toEqual([missing])
    expect(children.map(({ sourceId }) => sourceId)).toEqual(['94:5438'])
    expect(children[0].properties.strokePaints).toBeUndefined()
  })

  test('is an error that names the instance and the path when nobody asked', () => {
    expect(() => interpretInstance(records(), '7:95')).toThrow(
      'Override declared by 7:95, path [7:93]: Expected one instance-path target for 7:93; found 0'
    )
  })

  test('is not all that asking about colours covers: a swap there is an error', () => {
    const changed = records()
    const owner = changed.find(({ type }) => type === 'INSTANCE')
    const data = owner && symbolDataOf(owner)
    if (!data) throw new Error('The records have no instance')
    data.symbolOverrides = [{ guidPath: { guids: [guid(93, 7)] }, overriddenSymbolID: guid(94, 7) }]
    const { heard, hear } = told()
    const read = () => interpretInstance(changed, '7:95', { onUnresolvedProperty: hear })
    expectPathError(read, 'missing-target')
    expect(heard).toEqual([])
  })
})

describe('a layer that is gone', () => {
  const property: Property = { id: guid(90, 3), type: 'TEXT', initialValue: {} }
  const label = layer('TEXT', { name: 'Label', ...written('Unchanged') })
  const component = layer('SYMBOL', {}, [label])
  const read = (fields: object, options?: InterpretInstanceOptions) => {
    const placed = instanceOf(component, {}, [override([GONE], fields)])
    const other = layer('SYMBOL')
    return { placed, shown: () => shownBy(placed, [component, other, placed], options) }
  }

  test('can have had a property set, which is told', () => {
    const values = assign([property, { textValue: 'Lost' }])
    expectPathError(read(values).shown, 'missing-target')

    const { heard, hear } = told()
    const { placed, shown } = read(values, { onUnresolvedAssignment: hear })
    expect(shown().children.map(charactersOf)).toEqual(['Unchanged'])
    expect(heard).toEqual([
      {
        ownerId: idOf(placed),
        mainComponentId: idOf(component),
        path: [GONE.record.guid],
        reason: 'missing-target',
        assignments: values.componentPropAssignments
      }
    ])
  })

  // The navigation bar of the Preline kit has such a swap, and Figma opens it.
  test('can have been swapped, which is told', () => {
    const replacement = layer('SYMBOL')
    const { heard, hear } = told()
    const placed = instanceOf(component, {}, [override([GONE], swappedFor(replacement))])
    const { children } = shownBy(placed, [component, replacement, placed], {
      onUnresolvedAssignment: hear
    })
    expect(children.map(({ properties }) => properties.name)).toEqual(['Label'])
    expect(heard).toEqual([expect.objectContaining({ reason: 'missing-target' })])
  })

  test('is not one of two layers with its key, which is an error even when asked', () => {
    const overrideKey = guid(7, 3)
    const twins = layer(
      'SYMBOL',
      {},
      ['One', 'Other'].map((name) => layer('FRAME', { name, overrideKey }))
    )
    const replacement = layer('SYMBOL')
    const swap = { guidPath: { guids: [overrideKey] }, ...swappedFor(replacement) }
    const placed = instanceOf(twins, {}, [swap])
    const options = { onUnresolvedAssignment: () => undefined }
    expect(() => shownBy(placed, [twins, replacement, placed], options)).toThrow('found 2')
  })

  const box = layer('FRAME')
  test.each<[string, Layer[], object]>([
    ['is given the same value', [GONE], override([box], { opacity: 0.5 })],
    ['has the same field changed', [GONE], override([box], { opacity: 1 })],
    ['ends the same path', [GONE, box], override([box, box], { opacity: 0.5 })]
  ])('is not another one that %s', (_likeness, path, alike) => {
    const holder = layer('SYMBOL', {}, [box])
    const placed = instanceOf(holder, {}, [override(path, { opacity: 0.5 }), alike])
    expectPathError(() => shownBy(placed, [holder, placed]), 'missing-target')
  })

  // The frame says which component it was detached from, and that one has an icon tied to the same
  // property. That is no reason to think that the change was for the icon.
  test('is not guessed from the component that a frame was detached from', () => {
    const icon: Property = { id: guid(1, 3), type: 'INSTANCE_SWAP', initialValue: {} }
    const [star, heart] = [layer('SYMBOL'), layer('SYMBOL')]
    const source = layer('SYMBOL', {}, [instanceOf(star, tiedTo(icon))])
    const detached = { detachedSymbolId: { guid: source.record.guid } }
    const frame = layer('FRAME', detached, [instanceOf(star, tiedTo(icon))])
    const holder = layer('SYMBOL', {}, [frame])
    const values = assign([icon, { guidValue: heart.record.guid }])
    const placed = instanceOf(holder, {}, [override([GONE], values)])
    expect(() => shownBy(placed, [star, heart, source, holder, placed])).toThrow(
      'Expected one instance-path target'
    )
  })
})
