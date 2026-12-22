import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { documentOf, idOf, instanceOf, layer, openLayers } from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'
import { collectSceneDependencies } from '#fig/document/dependency-closure'
import { createSourceIndex } from '#fig/instance-overrides/source-index'

const hidden = (...children: Layer[]) => layer('CANVAS', { internalOnly: true }, children)

/** What has to be read of a document to show the pages that are not hidden. */
function neededFor(layers: Layer[]) {
  const records = documentOf(layers)
  const needed = collectSceneDependencies(records, undefined, createSourceIndex(records))
  expect(needed.missingIds).toEqual(new Set())
  return needed
}

test('a hidden page is read for the components in use, and not for all that is on it', () => {
  const used = layer('SYMBOL', { name: 'Used' })
  const broken = instanceOf(layer('SYMBOL'), { name: 'Broken' })
  const shelf = layer('FRAME', { name: 'Shelf' }, [used, broken])
  const placed = instanceOf(used)
  const layers = [placed, hidden(shelf)]

  const { contentIds, ancestorIds } = neededFor(layers)
  expect([used, placed].every((each) => contentIds.has(idOf(each)))).toBe(true)
  // Those two, and the page.
  expect(contentIds.size).toBe(3)
  expect(ancestorIds).toContain(idOf(shelf))

  const { at } = openLayers(layers)
  expect(at(used).parentId).toBe(at(shelf).id)
  expect(() => at(broken)).toThrow('No layer at Broken')
})

test('a component that is not in the file is missed for what it is', () => {
  const gone = layer('SYMBOL')
  expect(neededFor([instanceOf(gone)]).missingComponentIds).toEqual(new Set([idOf(gone)]))
})

test('of the components that a swap prefers, those of other files are not needed', () => {
  const local = layer('SYMBOL', { key: 'local' })
  const swap = {
    id: guid(90),
    type: 'INSTANCE_SWAP',
    initialValue: { guidValue: local.record.guid },
    preferredValues: { instanceSwapValues: [{ key: 'elsewhere' }, { key: 'local' }] }
  }
  const { contentIds, externalPreferredKeys } = neededFor([
    layer('SYMBOL', { componentPropDefs: [swap] }),
    hidden(local)
  ])
  expect(contentIds).toContain(idOf(local))
  expect(externalPreferredKeys).toEqual(new Set(['elsewhere']))
})
