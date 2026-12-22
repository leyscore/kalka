import { expect, test } from 'bun:test'

import { recordFor, recordsOf } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph } from '@kalka/scene-graph'

const guid = (sessionID: number, localID: number) => ({ sessionID, localID })
const typed = (dataType: string, value: object) => ({ dataType, resolvedDataType: dataType, value })

test('a published set is written with its keys, its versions, its documentation and its variants', () => {
  const same = {
    componentKey: 'set-key',
    sourceLibraryKey: 'lk-kit',
    sharedSymbolVersion: '100:200',
    publishedVersion: '300:400',
    isPublishable: true,
    isSymbolPublishable: true,
    symbolDescription: 'Turns things on',
    symbolLinks: [{ uri: 'https://example.com/switch', displayName: 'Guide' }]
  }
  const record = recordFor('COMPONENT_SET', {
    ...same,
    publishId: '12:34',
    overrideKey: '56:78',
    componentPropertyDefinitions: [
      { id: '90:1', name: 'State', type: 'VARIANT', defaultValue: 'On', variantOptions: ['On'] }
    ],
    variantPropSpecs: [{ propDefId: '90:1', value: 'On' }]
  })

  expect(record).toMatchObject({
    ...same,
    publishID: guid(12, 34),
    overrideKey: guid(56, 78)
  } as NodeChange)
  expect(record.variantPropSpecs).toEqual([{ propDefId: guid(90, 1), value: 'On' }])
  expect(record.componentPropDefs as unknown).toEqual([
    {
      id: guid(90, 1),
      name: 'State',
      type: 'VARIANT',
      initialValue: { textValue: { characters: 'On' } },
      varValue: typed('STRING', { textValue: 'On' }),
      preferredValues: { stringValues: ['On'] }
    }
  ])
})

test('properties are written with the kind of value they take, on the layer and on the copy', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const icon = graph.createNode('COMPONENT', pageId)
  graph.setNodeFieldsRaw(icon.id, { source: { ...icon.source, id: '70:1' } })
  const card = graph.createNode('COMPONENT', pageId, {
    componentPropertyDefinitions: [
      { id: '80:1', name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' },
      { id: '80:2', name: 'Title', type: 'TEXT', defaultValue: 'Card' },
      { id: '80:3', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: icon.id }
    ]
  })
  const title = graph.createNode('TEXT', card.id, {
    componentPropertyReferences: [
      { propertyId: '80:1', field: 'VISIBLE' },
      { propertyId: '80:2', field: 'TEXT' }
    ]
  })
  const copy = graph.createNode('INSTANCE', pageId, {
    componentId: card.id,
    componentPropertyAssignments: { '80:1': 'false', '80:2': 'Ada', '80:3': icon.id }
  })

  expect(recordsOf(graph, title.id)[0].componentPropRefs as unknown).toEqual([
    { defID: guid(80, 1), componentPropNodeField: 'VISIBLE' },
    { defID: guid(80, 2), componentPropNodeField: 'TEXT_DATA' }
  ])
  expect(recordsOf(graph, copy.id)[0].componentPropAssignments as unknown).toEqual([
    {
      defID: guid(80, 1),
      value: { boolValue: false },
      varValue: typed('BOOLEAN', { boolValue: false })
    },
    {
      defID: guid(80, 2),
      value: { textValue: { characters: 'Ada' } },
      varValue: typed('STRING', { textValue: 'Ada' })
    },
    {
      defID: guid(80, 3),
      value: { guidValue: guid(70, 1) },
      varValue: typed('SYMBOL_ID', { symbolIdValue: { guid: guid(70, 1) } })
    }
  ])
})
