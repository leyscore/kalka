import { expect, test } from 'bun:test'

import { instanceSlotFrames, type ComponentPropertyDefinition } from '@kalka/scene-graph'
import { slotInstanceOptions, slotLimits } from '@kalka/vue'

import { componentLibrary } from './library'

/** A card with one slot, for one or two of the library's list items. */
function cardWithSlot() {
  const library = componentLibrary()
  const item = library.component('Item', { componentKey: 'item-key' })
  library.component('Avatar')
  const slot: ComponentPropertyDefinition = {
    id: 'card:body',
    name: 'Body',
    type: 'SLOT',
    defaultValue: '',
    preferredValues: ['item-key'],
    slotSettings: {
      minChildren: 1,
      maxChildren: 2,
      allowPreferredValuesOnly: true,
      displayEmptyByDefault: false,
      stretchChildOnInsert: false
    }
  }
  const card = library.component('Card', { componentPropertyDefinitions: [slot] })
  const references = [{ propertyId: slot.id, field: 'SLOT_CONTENT' as const }]
  const body = library.frame('Body', { componentPropertyReferences: references }, card.id)
  return { ...library, item, slot, card, body }
}

test('an instance of the card has the frame of its slot', () => {
  const { graph, use, card } = cardWithSlot()
  const [frame, another] = instanceSlotFrames(graph, use(card))
  expect(frame?.name).toBe('Body')
  expect(another).toBeUndefined()
})

test('the limits tell which hold, and which layers are not preferred', () => {
  const { graph, use, text, item, slot, body } = cardWithSlot()
  const note = text('Note', {}, body.id)
  use(item, body.id)
  const check = () => slotLimits(graph, slot, graph.getChildren(body.id))
  expect(check()).toEqual({
    limits: [
      { kind: 'minimum', count: 1, met: true },
      { kind: 'maximum', count: 2, met: true },
      { kind: 'preferred', met: false, offending: 1 }
    ],
    offendingIds: [note.id]
  })

  graph.deleteNode(note.id)
  use(item, body.id)
  use(item, body.id)
  expect(check().limits.map(({ met }) => met)).toEqual([true, false, true])
  expect(slotLimits(graph, slot, []).limits[0]).toMatchObject({ kind: 'minimum', met: false })
})

test('the picker offers preferred components before the others', () => {
  const { graph, slot } = cardWithSlot()
  const offered = slotInstanceOptions(graph, slot)
  expect(offered.map(({ name }) => name)).toEqual(['Item', 'Avatar', 'Card'])
  expect(offered.filter(({ preferred }) => preferred).map(({ name }) => name)).toEqual(['Item'])
})
