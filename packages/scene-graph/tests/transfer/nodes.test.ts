import { expect, test } from 'bun:test'

import {
  type NodeTransferReferences,
  prepareNodeTransfer,
  type SceneNode
} from '@kalka/scene-graph'

import { assigns, defines } from '../helpers/properties'
import { stage } from '../helpers/stage'

/** The new ids of what goes along with the layer: `new icon` for `icon`. */
const renamed = (...ids: string[]) => new Map(ids.map((id) => [id, `new ${id}`]))
const REFERENCES: NodeTransferReferences = {
  nodes: renamed('icon'),
  variables: renamed('gap'),
  collections: renamed('sizes'),
  modes: renamed('compact'),
  styles: renamed('brand'),
  properties: renamed('swap', 'label'),
  propertyTypes: new Map([
    ['swap', 'INSTANCE_SWAP'],
    ['label', 'TEXT']
  ])
}

function instanceWith(fields: Partial<SceneNode>) {
  const { graph, page } = stage()
  const node = graph.createNode('INSTANCE', page, fields)
  graph.setNodeFieldsRaw(node.id, { source: { ...node.source, id: 'icon' } })
  return node
}

test('a copied layer refers to what was copied along, by its new ids', () => {
  const node = instanceWith({
    componentId: 'icon',
    text: 'icon',
    fillStyleId: 'brand',
    boundVariables: { paddingLeft: 'gap' },
    variableModes: { sizes: 'compact' },
    ...assigns({ swap: 'icon', label: 'icon' }),
    ...defines(['swap', 'INSTANCE_SWAP', 'icon'])
  })
  const before = structuredClone(node)
  const copy = prepareNodeTransfer(node, REFERENCES)

  expect(copy).toMatchObject({
    componentId: 'new icon',
    fillStyleId: 'new brand'
  })
  expect(copy.boundVariables).toEqual({ paddingLeft: 'new gap' })
  expect(copy.variableModes).toEqual({ 'new sizes': 'new compact' })
  expect(copy.componentPropertyAssignments).toEqual({ 'new swap': 'new icon', 'new label': 'icon' })
  expect(copy.componentPropertyDefinitions?.[0].defaultValue).toBe('new icon')
  // These only look like the id of a layer.
  expect([copy.text, copy.source?.id]).toEqual(['icon', 'icon'])
  expect(node).toEqual(before)
  expect(copy.source).not.toBe(node.source)
})

test('a layer that refers to something left behind is not copied', () => {
  const node = instanceWith({ componentId: 'missing' })
  expect(() => prepareNodeTransfer(node, REFERENCES)).toThrow('Missing node transfer mapping')
})
