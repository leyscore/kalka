import { describe, expect, test } from 'bun:test'

import { followed, outline, outlines, reopened } from '#core-tests/helpers/followed'
import { component, frame, stage, words } from '#core-tests/helpers/stage'

import { createBreakpoint } from '@kalka/scene-graph'

/** A page 1440 wide that shows a card, whose component has a slot, and its phone version. */
async function setup() {
  const slot = frame('Body', { width: 200, height: 100 }, words('Hint', { text: 'Hint' }))
  const { editor, layer: drawn } = stage([
    component('Card', { width: 200, height: 200 }, words('Title', { text: 'Hi' }), slot),
    component('Button', { width: 80, height: 40 }, words('Label', { text: 'Buy' })),
    frame('Desktop', { width: 1440, height: 900 })
  ])
  const { graph } = editor
  const [card, button, desktop] = ['Card', 'Button', 'Desktop'].map(drawn)
  editor.convertToSlot(drawn('Body').id)
  graph.createInstance(card.id, desktop.id)
  const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
  if (!phone) throw new Error('No phone version')
  await followed()

  const layer = (artboardId: string, name: string) => {
    for (const node of graph.getAllNodes())
      if (node.name === name && graph.isDescendant(node.id, artboardId)) return node
    throw new Error(`No ${name}`)
  }
  return { editor, graph, card, button, desktop, phone, layer }
}

describe('instances in a page with a phone version', () => {
  test('a layer added to the component comes once, and the file saves', async () => {
    const { graph, card, desktop, phone } = await setup()
    graph.createNode('RECTANGLE', card.id, { name: 'Badge', width: 10, height: 10 })
    await followed()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint) Badge))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint) Badge))')
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })

  test('a layer added to what a slot of the component shows comes once', async () => {
    const { graph, card, desktop, phone, layer } = await setup()
    graph.createNode('RECTANGLE', layer(card.id, 'Body').id, { name: 'Badge' })
    await followed()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint Badge)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint Badge)))')
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })

  test('instances still follow the component once a layer of its slot was moved or deleted', async () => {
    const { editor, graph, card, desktop, phone, layer } = await setup()
    const body = layer(card.id, 'Body')
    const badge = graph.createNode('RECTANGLE', body.id, { name: 'Badge', width: 10, height: 10 })
    await followed()
    graph.reorderChild(badge.id, body.id, 0)
    await followed()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Badge Hint)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge Hint)))')

    editor.select([layer(card.id, 'Hint').id])
    editor.deleteSelected()
    await followed()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Badge)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge)))')

    editor.undoAction()
    await followed()
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge Hint)))')
    editor.redoAction()
    await followed()
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge)))')
    editor.undoAction()
    await followed()
    graph.createNode('RECTANGLE', body.id, { name: 'Last', width: 10, height: 10 })
    await followed()
    for (const artboard of [desktop, phone]) {
      expect(outline(graph, artboard.id)).toEndWith('(Card(Title Body(Badge Hint Last)))')
      expect(layer(artboard.id, 'Card').componentPropertyAssignments).toEqual({})
    }
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })

  test('what is put in a slot, on either page, is in both, and the file saves', async () => {
    const { editor, graph, desktop, phone, layer } = await setup()
    for (const [artboard, name] of [
      [desktop, 'Wide'],
      [phone, 'Narrow']
    ] as const) {
      const slot = layer(artboard.id, 'Body')
      const made = editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id)
      graph.updateNode(made, { name })
      await followed()
    }
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint Wide Narrow)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint Wide Narrow)))')
    expect(outlines(await reopened(graph))).toEqual(outlines(graph))
  })

  test('an instance swapped on the phone leaves the one of the wide page whole', async () => {
    const { graph, button, desktop, phone, layer } = await setup()
    graph.swapInstanceComponent(layer(phone.id, 'Card').id, button.id)
    await followed()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint)))')
    expect(outline(graph, phone.id)).toBe('Phone(Button(Label))')
  })
})
