import { beforeAll, expect, test } from 'bun:test'

import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { named, reopen, savedRecords } from './reopen'

beforeAll(initCodec)

function start() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  return {
    graph,
    /** A component with the number `id`, as one opened from Figma has. */
    component(name: string, id: string, fields: Partial<SceneNode> = {}, parentId = pageId) {
      const type = fields.type ?? 'COMPONENT'
      const node = graph.createNode(type, parentId, { ...fields, name })
      graph.setNodeFieldsRaw(node.id, { source: { ...node.source, id } })
      return node
    },
    copy(component: SceneNode, name: string, fields: Partial<SceneNode> = {}, parentId = pageId) {
      const copy = graph.createInstance(component.id, parentId, { name, ...fields })
      if (!copy) throw new Error('No copy')
      return copy
    }
  }
}

test('a component from a library reopens with its library', async () => {
  const { graph, component } = start()
  const kit = { libraryId: 'kit', revisionId: 'r1' }
  graph.enabledLibraries.set('kit', { ...kit, enabled: true })
  const librarySource = {
    identity: { ...kit, assetKey: 'switch' },
    sourceNodeId: 'original',
    readOnly: true
  }
  component('Switch', '50:1', { componentKey: 'switch', librarySource })

  const reopened = await reopen(graph)

  expect(reopened.enabledLibraries.get('kit')).toEqual({ ...kit, enabled: true })
  expect(named(reopened, 'Switch').librarySource).toEqual(librarySource)
})

test('a set reopens with its properties and which variant has which values', async () => {
  const { graph, component } = start()
  const choices = { Kind: ['Main', 'Quiet'], Size: ['S', 'L'], State: ['On', 'Off'] }
  const definitions = Object.entries(choices).map(([name, variantOptions], index) => ({
    id: `40:${index + 1}`,
    name,
    type: 'VARIANT' as const,
    defaultValue: variantOptions[0],
    variantOptions
  }))
  const set = component('Button', '40:0', {
    type: 'COMPONENT_SET',
    componentPropertyDefinitions: definitions
  })
  // Not every combination is drawn, and the reader must not invent the others.
  const variants = [
    { Kind: 'Main', Size: 'S', State: 'On' },
    { Kind: 'Main', Size: 'L', State: 'On' },
    { Kind: 'Quiet', Size: 'S', State: 'Off' }
  ]
  for (const [index, values] of variants.entries()) {
    const name = Object.entries(values)
      .map((pair) => pair.join('='))
      .join(', ')
    component(name, `40:${index + 10}`, { componentPropertyValues: values }, set.id)
  }

  const reopened = await reopen(graph)

  const { id, componentPropertyDefinitions } = named(reopened, 'Button')
  expect(componentPropertyDefinitions).toEqual(definitions)
  expect(reopened.getChildren(id).map((variant) => variant.componentPropertyValues)).toEqual(
    variants
  )
})

test('properties reopen on the component, on the layer they drive and on the copy, edits included', async () => {
  const { graph, component, copy } = start()
  const componentPropertyDefinitions: SceneNode['componentPropertyDefinitions'] = [
    { id: '30:1', name: 'Title', type: 'TEXT', defaultValue: 'Card' },
    { id: '30:2', name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' }
  ]
  const componentPropertyReferences: SceneNode['componentPropertyReferences'] = [
    { propertyId: '30:1', field: 'TEXT' },
    { propertyId: '30:2', field: 'VISIBLE' }
  ]
  const card = component('Card', '10:1', { componentPropertyDefinitions })
  component('Title', '10:2', { type: 'TEXT', text: 'Card', componentPropertyReferences }, card.id)
  copy(card, 'Copy', { componentPropertyAssignments: { '30:1': 'Ada', '30:2': 'false' } })

  const reopened = await reopen(graph)

  const again = named(reopened, 'Card')
  expect(again.componentPropertyDefinitions).toEqual(componentPropertyDefinitions)
  expect(reopened.getChildren(again.id)).toMatchObject([{ componentPropertyReferences }])
  const reopenedCopy = named(reopened, 'Copy')
  expect(reopenedCopy.componentPropertyAssignments).toEqual({ '30:1': 'Ada', '30:2': 'false' })

  const edited = { '30:1': 'Grace', '30:2': 'false' }
  reopened.updateNode(reopenedCopy.id, { componentPropertyAssignments: edited })
  expect(named(await reopen(reopened), 'Copy').componentPropertyAssignments).toEqual(edited)
})

test('a property that swaps a component reopens with its default, its suggestions and the choice made', async () => {
  const { graph, component, copy } = start()
  const [sun, moon] = ['Sun', 'Moon'].map((name, index) =>
    component(name, `60:${index + 1}`, { componentKey: `${name}-key` })
  )
  const property = { id: 'prop:icon', name: 'Icon', type: 'INSTANCE_SWAP' } as const
  const button = component('Button', '60:9', {
    componentPropertyDefinitions: [
      { ...property, defaultValue: sun.id, preferredValues: [sun.id, moon.id] }
    ]
  })
  const slot = {
    componentPropertyReferences: [{ propertyId: property.id, field: 'INSTANCE_SWAP' as const }],
    componentPropertyAssignments: { [property.id]: moon.id }
  }
  graph.updateNode(copy(sun, 'Slot', {}, button.id).id, slot)

  const reopened = await reopen(graph)

  const nameOf = (id: string | null) => reopened.getNode(id ?? '')?.name
  const [definition] = named(reopened, 'Button').componentPropertyDefinitions
  expect(definition.type).toBe('INSTANCE_SWAP')
  expect(nameOf(definition.defaultValue)).toBe('Sun')
  expect(definition.preferredValues?.toSorted()).toEqual(['Moon-key', 'Sun-key'])
  const { componentId, componentPropertyAssignments } = named(reopened, 'Slot')
  expect(nameOf(componentId)).toBe('Sun')
  expect(nameOf(componentPropertyAssignments[definition.id])).toBe('Moon')
})

test('a nested copy shown with its parent is marked the way Figma marks it', async () => {
  const { graph, component, copy } = start()
  const button = component('Button', '10:1')
  const card = component('Card', '10:2')
  copy(button, 'Shown', { isExposedInstance: true }, card.id)
  copy(button, 'Hidden', {}, card.id)

  const marks = (await savedRecords(graph)).filter(
    ({ name }) => name === 'Shown' || name === 'Hidden'
  )
  expect(marks.map(({ name, propsAreBubbled }) => [name, propsAreBubbled])).toEqual([
    ['Shown', true],
    ['Hidden', undefined]
  ])
  const reopened = await reopen(graph)
  expect(named(reopened, 'Shown').isExposedInstance).toBeTrue()
  expect(named(reopened, 'Hidden').isExposedInstance).toBeFalse()
})
