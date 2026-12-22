import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { box, component, frame, stage, words } from '#core-tests/helpers/stage'

import { ownsSlotContent, slotPropertyId } from '@kalka/scene-graph'

const SLOT = 'card:body'

/** An instance of a card with a title and a slot, an item to put in it, and a layer outside. */
function card() {
  const drawn = stage([
    component(
      'Card',
      {
        componentPropertyDefinitions: [{ id: SLOT, name: 'Body', type: 'SLOT', defaultValue: '' }]
      },
      words('Title'),
      frame(
        'Body',
        { componentPropertyReferences: [{ propertyId: SLOT, field: 'SLOT_CONTENT' }] },
        words('Default')
      )
    ),
    component('Item'),
    box('Free')
  ])
  const { editor, page, id, place } = drawn
  const { graph } = editor
  const placed = place('Card', 'Placed').id
  // Undo makes the layers of an instance again, so they are found each time.
  const part = (match: Parameters<ReturnType<typeof graph.getChildren>['find']>[0]) =>
    expectDefined(graph.getChildren(placed).find(match), 'the part of the instance').id
  const slot = () => part((layer) => slotPropertyId(layer) === SLOT)
  return {
    ...drawn,
    graph,
    placed,
    slot,
    title: part(({ name }) => name === 'Title'),
    /** What the slot holds, whether the instance owns that, and where the free layer is. */
    look: () => ({
      holds: graph.getChildren(slot()).map(({ name }) => name),
      owned: ownsSlotContent(graph, getNodeOrThrow(graph, slot()), SLOT),
      given: { ...graph.getNode(placed)?.componentPropertyAssignments },
      free: graph.getNode(id('Free'))?.parentId === page
    }),
    holding: (...holds: string[]) => ({ holds, owned: true, given: { [SLOT]: '' }, free: true })
  }
}
const UNTOUCHED = { holds: ['Default'], owned: false, given: {}, free: true }

describe('the slot of an instance becomes its own', () => {
  type Card = ReturnType<typeof card>
  const ways: [string, holds: string[], (on: Card) => unknown][] = [
    [
      'when a shape is drawn in it',
      ['Default', 'Drawn'],
      ({ editor, slot }) => editor.createShape('RECTANGLE', 0, 0, 10, 10, slot(), 'Drawn')
    ],
    ['when it is emptied', [], ({ editor, slot }) => editor.clearSlot(slot())],
    [
      'when what it holds is deleted',
      [],
      ({ editor, graph, slot }) => {
        editor.select(graph.getChildren(slot()).map((layer) => layer.id))
        editor.deleteSelected()
      }
    ],
    [
      'when an instance is added to it',
      ['Default', 'Item'],
      ({ editor, id, slot }) => editor.addInstanceToSlot(slot(), id('Item'))
    ],
    [
      'when what it holds is duplicated',
      ['Default', 'Default'],
      ({ editor, graph, slot }) => {
        editor.select(graph.getChildren(slot()).map((layer) => layer.id))
        editor.duplicateSelected()
      }
    ]
  ]
  test.each(ways)('%s, until that is undone', (_, holds, act) => {
    const on = card()
    expect(on.look()).toEqual(UNTOUCHED)
    act(on)
    expect(on.look()).toEqual(on.holding(...holds))
    while (on.editor.undo.canUndo) on.editor.undoAction()
    expect(on.look()).toEqual(UNTOUCHED)
  })

  test('when a layer is dropped in it, in the same step', () => {
    const { editor, page, id, slot, look, holding } = card()
    // The canvas moves the layer as it is dropped, then notes where it was.
    editor.undo.runBatch('Move', () => {
      editor.reparentNodes([id('Free')], slot())
      editor.commitMoveWithReparent(new Map([[id('Free'), { x: 0, y: 0, parentId: page }]]))
    })
    expect(look()).toEqual({ ...holding('Default', 'Free'), free: false })
    editor.undoAction()
    expect(look()).toEqual(UNTOUCHED)
  })

  test('and is given back by a reset, each a step', () => {
    const { editor, id, slot, look, holding } = card()
    editor.clearSlot(slot())
    editor.addInstanceToSlot(slot(), id('Item'))
    editor.resetSlot(slot())
    expect(look()).toEqual(UNTOUCHED)
    editor.undoAction()
    expect(look()).toEqual(holding('Item'))
    editor.undoAction()
    expect(look()).toEqual(holding())
  })

  test('and an instance it holds still follows its component, with its own changes', async () => {
    const { editor, graph, id, placed, slot, look } = card()
    const label = graph.createNode('TEXT', id('Item'), { name: 'Label', text: 'One' })
    graph.createInstance(id('Item'), id('Body'))
    graph.syncInstance(placed)
    const inside = () => graph.getChildren(graph.getChildren(slot())[1].id)
    editor.updateNodeWithUndo(inside()[0].id, { opacity: 0.5 })
    editor.createShape('RECTANGLE', 0, 0, 10, 10, slot(), 'Drawn')
    expect(look()).toMatchObject({ holds: ['Default', 'Item', 'Drawn'], owned: true })

    editor.updateNodeWithUndo(label.id, { text: 'Two' })
    editor.createShape('ELLIPSE', 0, 0, 10, 10, id('Item'), 'Dot')
    // Instances catch up with their component once the current work is done.
    await Promise.resolve()
    expect(inside()).toMatchObject([
      { name: 'Label', text: 'Two', opacity: 0.5 },
      { name: 'Dot', type: 'ELLIPSE' }
    ])
  })
})

test('an instance added to a slot is selected, and undo selects what was before', () => {
  const { editor, id, select, slot, graph } = card()
  select('Free')
  const added = expectDefined(editor.addInstanceToSlot(slot(), id('Item')), 'the item')
  expect(graph.getNode(added)?.componentId).toBe(id('Item'))
  const selection = () => [...editor.state.selectedIds]
  expect(selection()).toEqual([added])
  editor.undoAction()
  expect(selection()).toEqual([id('Free')])
  editor.redoAction()
  expect(selection()).toEqual([added])
})

describe('the rest of an instance', () => {
  test('takes no layer, drawn or moved, and says which parent would', () => {
    const { editor, page, id, graph, placed, title } = card()
    const before = structuredClone(graph.copyNodeMap())
    expect(() => editor.createShape('RECTANGLE', 0, 0, 10, 10, placed)).toThrow()
    expect(editor.reparentNodes([id('Free')], placed)).toBe(false)
    expect(graph.copyNodeMap()).toEqual(before)
    expect([editor.acceptsChildren(placed), editor.acceptsChildren(page)]).toEqual([false, true])
    expect(editor.acceptingParent(title)).toBe(page)
  })

  test('is not deleted, grouped or wrapped piece by piece', () => {
    const { editor, graph, title, placed } = card()
    const before = graph.getNode(placed)?.childIds
    for (const act of ['deleteSelected', 'groupSelected', 'wrapInAutoLayout'] as const) {
      editor.select([title])
      editor[act]()
      expect(graph.getNode(title)?.parentId).toBe(placed)
      expect(graph.getNode(placed)?.childIds).toEqual(before)
    }
  })
})

test('a paste goes beside a selected instance, and into a selected slot', async () => {
  const { editor, select, stack, slot, look } = card()
  select('Free')
  const copied = expectDefined((await editor.prepareCopy()).snapshot, 'what was copied')
  select('Placed')
  await editor.pasteSnapshot(copied)
  expect(stack().filter((name) => name === 'Free')).toHaveLength(2)
  expect(look().holds).toEqual(['Default'])
  editor.select([slot()])
  await editor.pasteSnapshot(copied)
  expect(look().holds).toEqual(['Default', 'Free'])
})
