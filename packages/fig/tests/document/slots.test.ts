import { beforeAll, describe, expect, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import { readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'
import { guid } from '#fig-tests/helpers/guid'
import { idOf, instanceOf, layer, openLayers } from '#fig-tests/helpers/records'
import { materializeFigArchive } from '#fig/document/materialize'
import { DEFAULT_SLOT_CONTENT } from '#fig/instance-overrides/types'

import type { GUID } from '@kalka/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** The frame of a component, or of an instance of it, that is its slot. */
function slotOf(graph: SceneGraph, { id, name }: SceneNode): SceneNode {
  const slot = graph
    .getChildren(id)
    .find(({ componentPropertyReferences }) =>
      componentPropertyReferences.some(({ field }) => field === 'SLOT_CONTENT')
    )
  if (!slot) throw new Error(`"${name}" has no slot`)
  return slot
}

// The file was made with the plugin API of Figma. What each slot has here is what Figma said was
// in it (`SlotNode.children`) when the file was saved.
describe('a file with slots', () => {
  let graph: SceneGraph
  beforeAll(() => {
    graph = materializeFigArchive(readFixtureArrayBuffer('slots.fig')).graph
  })

  function onPage(name: string): SceneNode {
    const page = graph.getPages().find((candidate) => candidate.name === 'Slots fixture')
    const layers = page ? graph.getChildren(page.id) : []
    const found = layers.find((candidate) => candidate.name === name)
    if (!found) throw new Error(`No "${name}" on the page`)
    return found
  }
  const contentOf = (node: SceneNode) => graph.getChildren(slotOf(graph, node).id)
  const namesIn = (node: SceneNode) => contentOf(node).map(({ name }) => name)

  test('has a property for the slot of a component, and one for that of each variant', () => {
    const card = onPage('Card empty slot')
    expect(card.componentPropertyDefinitions[0]).toMatchObject({ name: 'Content', type: 'SLOT' })

    const panel = onPage('Panel')
    expect(panel.componentPropertyDefinitions).toMatchObject([
      { name: 'Content', type: 'SLOT' },
      { name: 'Size', type: 'VARIANT' }
    ])
    const variants = graph.getChildren(panel.id)
    expect(variants).not.toBeEmpty()
    for (const component of [card, ...variants]) {
      const [{ id: propertyId, type }] = component.componentPropertyDefinitions
      expect(type).toBe('SLOT')
      const references = [{ propertyId, field: 'SLOT_CONTENT' }]
      expect(slotOf(graph, component).componentPropertyReferences).toMatchObject(references)
    }
  })

  test('has what a slot is for and what it takes', () => {
    expect(onPage('List').componentPropertyDefinitions[0]).toMatchObject({
      type: 'SLOT',
      name: 'Items',
      description: 'Put list items here',
      preferredValues: ['dd573203ee6ffb4302ba13e151f637f67afdcd94'],
      slotSettings: {
        allowPreferredValuesOnly: true,
        displayEmptyByDefault: true,
        minChildren: 1,
        maxChildren: 3,
        stretchChildOnInsert: true
      }
    })
  })

  test.each([
    ['A untouched', []],
    ['A filled', ['Added text', 'Added rectangle']],
    ['B untouched', ['Default body', 'Default image']],
    ['B reset', ['Default body', 'Default image']],
    ['B modified', ['Inserted first', 'Default image', 'Added after default']],
    ['B cleared', []],
    ['Panel small filled', ['Slot content']],
    // It was filled while it showed the other variant.
    ['Panel switched to large', ['Survives variant switch?']]
  ])('has in the slot of "%s" what Figma shows there', (name, content) => {
    expect(namesIn(onPage(name))).toEqual(content)
  })

  test('ties to an instance what was put in it, and to no layer of its component', () => {
    expect(onPage('B untouched').componentPropertyAssignments).toEqual({})
    const [{ id }] = onPage('Card default content').componentPropertyDefinitions
    const modified = onPage('B modified')
    expect(Object.keys(modified.componentPropertyAssignments)).toEqual([id])
    const copied = contentOf(modified).filter(({ componentId }) => componentId !== null)
    expect(copied).toEqual([])
  })

  test('has instances in slots, with slots of their own', () => {
    const items = contentOf(onPage('D violations'))
    expect(items.map(({ type, componentId }) => [type, componentId])).toEqual([
      ...Array.from({ length: 4 }, () => ['INSTANCE', onPage('Item').id]),
      ['ROUNDED_RECTANGLE', null]
    ])
    const [card] = contentOf(onPage('A nested'))
    expect(card.name).toBe('Card default content')
    expect(namesIn(card)).toEqual(['Default body', 'Default image', 'Inner added'])
  })

  test('shows no slot content on the internal page, where Figma keeps it', () => {
    const internal = graph.getPages(true).filter(({ internalOnly }) => internalOnly)
    expect(internal.map(({ childIds }) => childIds)).toEqual([[]])
  })
})

describe('an instance whose slot content is gone from the file', () => {
  const GONE = guid(99, 9)

  function drawCard() {
    const property = guid(1, 3)
    const content = (frame: GUID) => ({
      dataType: 'SLOT_CONTENT_ID',
      resolvedDataType: 'SLOT_CONTENT_ID',
      value: { slotContentIdValue: { guid: frame } }
    })
    const slot = layer('FRAME', propertyBinding(property, 'SLOT_CONTENT_ID'), [
      layer('TEXT', { name: 'Default' })
    ])
    const varValue = content(DEFAULT_SLOT_CONTENT)
    const definition = { id: property, name: 'Content', type: 'SLOT', varValue }
    const card = layer('SYMBOL', { componentPropDefs: [definition] }, [slot])
    const assigned = [{ defID: property, varValue: content(GONE) }]
    return { card, slot, placed: instanceOf(card, { componentPropAssignments: assigned }) }
  }

  test('cannot be read when nobody is told', () => {
    const { card, placed } = drawCard()
    expect(() => openLayers([card, placed])).toThrow('Missing slot content')
  })

  test('has the content of its component, and goes on following it', () => {
    const { card, slot, placed } = drawCard()
    const missing: unknown[] = []
    const { graph, at, namesIn } = openLayers([card, placed], {
      onMissingSlotContent: (slotContent) => void missing.push(slotContent)
    })
    expect(namesIn(slotOf(graph, at(placed)))).toEqual(['Default'])
    expect(at(placed).componentPropertyAssignments).toEqual({})
    expect(missing).toEqual([{ slotId: idOf(slot), slotContentId: '9:99' }])
  })
})
