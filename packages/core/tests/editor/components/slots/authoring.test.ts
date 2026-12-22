import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { component, frame, stage, words } from '#core-tests/helpers/stage'

import { instanceSlotFrames, slotPropertyId } from '@kalka/scene-graph'

/** Instances are brought in step once the edit is over. */
const settled = () => Promise.resolve()

/** A card with a title and a body to turn into a slot, and an instance of it. */
function card() {
  const drawn = stage([component('Card', {}, words('Title'), frame('Body', {}, words('Default')))])
  const { editor, id, layer, place } = drawn
  const { id: placedId } = place('Card', 'Placed')
  const placed = () => getNodeOrThrow(editor.graph, placedId)
  return {
    ...drawn,
    placed,
    convert: () => editor.convertToSlot(id('Body')) ?? 'the body did not become a slot',
    definitions: () => layer('Card').componentPropertyDefinitions,
    /** The slots of the instance, with the names of what is in them. */
    slots: () =>
      instanceSlotFrames(editor.graph, placed()).map((slot) => [
        slot.name,
        editor.graph.getChildren(slot.id).map(({ name }) => name)
      ])
  }
}

describe('making a slot', () => {
  test('of a frame gives it to the instances there are, until it is undone', async () => {
    const { editor, layer, convert, definitions, slots } = card()
    const slotId = convert()
    await settled()
    expect(definitions()).toMatchObject([{ id: slotId, name: 'Body', type: 'SLOT' }])
    expect(slotPropertyId(layer('Body'))).toBe(slotId)
    expect(slots()).toEqual([['Body', ['Default']]])
    editor.undoAction()
    await settled()
    expect([definitions(), slots()]).toEqual([[], []])
  })

  test('of any other layer puts it in a frame first, in the same step', () => {
    const { editor, page, id, layer, select, stack, definitions } = card()
    const before = stack(page)
    select('Title')
    const slotId = editor.createSlot()
    const holder = getNodeOrThrow(editor.graph, layer('Title').parentId ?? '')
    expect(holder).toMatchObject({ name: 'Slot', parentId: id('Card'), type: 'FRAME' })
    expect(slotPropertyId(holder)).toBe(slotId ?? 'no slot was made')
    editor.undoAction()
    expect(stack(page)).toEqual(before)
    expect(definitions()).toEqual([])
  })

  test('is for main components, and not for an instance or what is in it', () => {
    const { editor, select, placed } = card()
    select('Placed')
    expect(editor.createSlot()).toBeNull()
    const body = editor.graph.getChildren(placed().id).find(({ type }) => type === 'FRAME')
    expect(editor.convertToSlot(body?.id ?? 'the instance has no body')).toBeNull()
  })

  test('a copy of a slot frame is a plain frame, one cut and pasted back stays the slot', async () => {
    const { editor, page, id, select, convert } = card()
    const { graph } = editor
    convert()
    await settled()
    const slotsIn = (of: string) => graph.getChildren(of).filter(slotPropertyId)
    const slotIds = () => slotsIn(id('Card')).map((each) => each.id)
    select('Body')
    editor.duplicateSelected()
    await settled()
    expect(graph.getChildren(id('Card'))).toHaveLength(3)
    expect(slotIds()).toEqual([id('Body')])
    editor.undoAction()

    select('Body')
    const { snapshot } = await editor.prepareCopy()
    editor.deleteSelected()
    expect(slotIds()).toEqual([])
    select('Card')
    await editor.pasteSnapshot(expectDefined(snapshot, 'the copy'))
    expect(slotsIn(id('Card')).map(({ name }) => name)).toEqual(['Body'])

    const clone = expectDefined(graph.cloneTree(id('Card'), page), 'the clone')
    expect(slotsIn(clone.id)).toHaveLength(1)
  })

  test('a copy of a slot frame made a component is no second slot', async () => {
    const { editor, card, body } = setup()
    editor.convertToSlot(body.id)
    editor.graph.updateNode(body.id, { type: 'COMPONENT' })
    editor.select([body.id])
    const { snapshot } = await editor.prepareCopy()
    if (!snapshot) throw new Error('Nothing copied')
    editor.select([card.id])
    await editor.pasteSnapshot(snapshot)
    const bodies = editor.graph.getChildren(card.id).filter(({ name }) => name === 'Body')
    expect(bodies).toHaveLength(2)
    expect(bodies.filter(slotPropertyId).map(({ id }) => id)).toEqual([body.id])
  })

  test('a slot frame belongs to its component: an instance keeps it', async () => {
    const { editor, placed, convert, slots } = card()
    convert()
    await settled()
    const [slot] = instanceSlotFrames(editor.graph, placed())
    const before = [...placed().childIds]
    editor.select([slot.id])
    editor.removeFrameSelected()
    editor.ungroupSelected()
    expect(placed().childIds).toEqual(before)
    expect(slots()).toEqual([['Body', ['Default']]])
  })
})

test('a slot is renamed and limited in one step', () => {
  const { editor, id, convert, definitions } = card()
  const slotId = convert()
  const slotSettings = { maxChildren: 2, allowPreferredValuesOnly: true }
  editor.updateSlot(id('Card'), slotId, { name: 'Content', slotSettings })
  expect(definitions()).toMatchObject([{ name: 'Content', slotSettings }])
  editor.undoAction()
  const [before] = definitions()
  expect(before).toMatchObject({ name: 'Body', slotSettings: { allowPreferredValuesOnly: false } })
  expect(before.slotSettings?.maxChildren).toBeUndefined()
})

test('removing a slot gives instances the default content, and undo what they had in it', async () => {
  const { editor, id, layer, placed, convert, definitions, slots } = card()
  const slotId = convert()
  await settled()
  const [slot] = instanceSlotFrames(editor.graph, placed())
  editor.clearSlot(slot.id)
  const emptied = () => [placed().componentPropertyAssignments, slots()]
  expect(emptied()).toEqual([{ [slotId]: '' }, [['Body', []]]])

  editor.removeSlot(id('Card'), slotId)
  await settled()
  expect(definitions()).toEqual([])
  expect(slotPropertyId(layer('Body'))).toBeUndefined()
  expect(emptied()).toEqual([{}, []])

  editor.undoAction()
  await settled()
  expect(emptied()).toEqual([{ [slotId]: '' }, [['Body', []]]])
})
