import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { documentOf, idOf, layer } from '#fig-tests/helpers/records'
import { materializeDocument } from '#fig/document/materialize'
import { createDocumentReader } from '#fig/document/read'

import type { NodeChange, VariableDataEntry } from '@kalka/kiwi/fig/codec'

test('a document has its own copy of the images of the file', () => {
  const picture = Uint8Array.of(1, 2, 3)
  const { graph } = materializeDocument([], [], { images: new Map([['picture', picture]]) })
  picture.fill(9)
  expect(graph.images.get('picture')).toEqual(Uint8Array.of(1, 2, 3))
})

test('variables that are false, zero or empty have that value', () => {
  const modeID = guid(10)
  const set = layer('VARIABLE_SET', { variableSetModes: [{ id: modeID, name: 'Default' }] })
  const values: VariableDataEntry[] = [
    { dataType: 'BOOLEAN', value: { boolValue: false } },
    { dataType: 'FLOAT', value: { floatValue: 0 } },
    { dataType: 'STRING', value: { textValue: '' } }
  ]
  const variables = values.map((variableData) =>
    layer('VARIABLE', {
      variableResolvedType: variableData.dataType as NodeChange['variableResolvedType'],
      variableSetID: { guid: set.record.guid },
      variableDataValues: { entries: [{ modeID, variableData }] }
    })
  )
  const records = [set, ...variables].map(({ record }) => record)
  const { graph } = materializeDocument(records)
  const { variableIds } = graph.variableCollections.get(idOf(set)) ?? {}
  expect(variableIds).toEqual(variables.map(idOf))
  const read = variables.map((each) => graph.variables.get(idOf(each))?.valuesByMode['1:10'])
  expect(read).toEqual([false, 0, ''])
})

test('variables are no layers, even on a page, and none is left out unsaid', () => {
  // Neither has what it takes to be read.
  const set = layer('VARIABLE_SET', {}, [layer('VARIABLE')])
  const page = layer('CANVAS', {}, [set])
  const records = documentOf([page])
  const reader = createDocumentReader(records)
  expect(reader.resources.map(({ type }) => type)).toEqual(['VARIABLE_SET', 'VARIABLE'])
  expect(reader.readPage(idOf(page)).children).toEqual([])

  expect(() => materializeDocument(records)).toThrow('Unsupported document resource')
  const refused: unknown[] = []
  const { graph } = materializeDocument(records, [], {
    onUnsupportedResource: ({ type }) => void refused.push(type)
  })
  expect(refused.toSorted()).toEqual(['VARIABLE', 'VARIABLE_SET'])
  expect(graph.getPages().flatMap(({ childIds }) => childIds)).toEqual([])
})
