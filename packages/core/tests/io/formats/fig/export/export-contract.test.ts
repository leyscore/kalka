import { expect, test } from 'bun:test'

import { materializeDocument } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { savedRecords } from '../roundtrip/reopen'
import fixture from './export-contract.json'

/** A component made in Figma, whose label is shown by a property, and an instance hiding it. */
function openFixture() {
  const { graph, sources } = materializeDocument(
    fixture.records as NodeChange[],
    fixture.blobs.map((blob) => Uint8Array.fromBase64(blob))
  )
  const layer = (role: 'component' | 'text' | 'instance') => {
    const node = graph.getNode(sources.get(fixture.ids[role]) ?? '')
    if (!node) throw new Error(`The fixture has no ${role}`)
    return node
  }
  return { graph, layer }
}

test('a property that shows a layer is read as Figma writes it now', () => {
  const { graph, layer } = openFixture()
  const [property] = layer('component').componentPropertyDefinitions
  expect(property.defaultValue).toBe('true')
  const references = [{ propertyId: '292486:0', field: 'VISIBLE' }]
  expect(layer('text').componentPropertyReferences).toMatchObject(references)
  expect(graph.getChildren(layer('instance').id)[0].visible).toBe(false)
})

test('and it is written that way too', async () => {
  const saved = await savedRecords(openFixture().graph)
  const label = saved.find(({ type, name }) => type === 'TEXT' && name === 'Styled label')
  const variableData = {
    dataType: 'PROP_REF',
    resolvedDataType: 'BOOLEAN',
    value: { propRefValue: { defId: { sessionID: 292486, localID: 0 } } }
  }
  const entries = [{ variableField: 'VISIBLE', variableData }]
  expect<unknown>(label?.parameterConsumptionMap).toEqual({ entries })
})
