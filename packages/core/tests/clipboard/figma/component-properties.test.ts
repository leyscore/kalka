import { beforeAll, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { buildFigmaClipboardHTML, parseFigmaClipboard } from '@kalka/core'
import { initCodec } from '@kalka/core/kiwi'
import type { ComponentPropAssignment, ComponentPropDef } from '@kalka/fig/instance-overrides'
import { SceneGraph } from '@kalka/scene-graph'

beforeAll(async () => {
  await initCodec()
})

test('a copied instance sets the properties of the component copied with it', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const button = graph.createNode('COMPONENT', page, {
    name: 'Button',
    componentPropertyDefinitions: [
      { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'OK' }
    ]
  })
  graph.createNode('TEXT', button.id, {
    text: 'OK',
    componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
  })
  const copy = expectDefined(graph.createInstance(button.id, page))
  graph.updateNode(copy.id, { componentPropertyAssignments: { 'prop:label': 'Send' } })

  const html = expectDefined(await buildFigmaClipboardHTML([copy], graph))
  const { nodes } = expectDefined(await parseFigmaClipboard(html))
  const component = expectDefined(nodes.find((record) => record.type === 'SYMBOL'))
  const instance = expectDefined(nodes.find((record) => record.type === 'INSTANCE'))
  const [label] = component.componentPropDefs as ComponentPropDef[]
  const [assigned] = instance.componentPropAssignments as ComponentPropAssignment[]

  expect(label.id).toBeDefined()
  expect(assigned.defID).toEqual(label.id)
  expect(assigned.value?.textValue).toMatchObject({ characters: 'Send' })
})
