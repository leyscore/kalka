import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'

const settle = () => Bun.sleep(0)

/** A button component used in a card component, and a card on the page. */
function cardOnPage() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 100, height: 40 })
  const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const component = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 200 })
  const inCard = graph.createInstance(button.id, component.id)
  const card = graph.createInstance(component.id, page)
  if (!inCard || !card) throw new Error('No instance')
  const node = (id: string) => getNodeOrThrow(graph, id)
  return { editor, button, label, component, inCard, card, nestedId: card.childIds[0], node }
}

describe('detaching instances inside instances', () => {
  test('a detached card keeps its button linked to the button component', async () => {
    const { editor, button, label, inCard, card, nestedId, node } = cardOnPage()
    editor.updateNodeWithUndo(inCard.id, { opacity: 0.5 })
    await settle()
    editor.select([card.id])
    editor.detachInstance()
    expect(node(card.id).type).toBe('FRAME')
    expect(node(nestedId)).toMatchObject({ type: 'INSTANCE', componentId: button.id })

    editor.updateNodeWithUndo(label.id, { text: 'Order' })
    editor.updateNodeWithUndo(button.id, { opacity: 0.9 })
    await settle()
    expect(node(node(nestedId).childIds[0]).text).toBe('Order')
    expect(node(nestedId).opacity).toBe(0.5)
  })

  test('undo links the button to the card component again', async () => {
    const { editor, component, inCard, card, nestedId, node } = cardOnPage()
    editor.select([card.id])
    editor.detachInstance()
    editor.undoAction()
    expect(node(card.id)).toMatchObject({ type: 'INSTANCE', componentId: component.id })
    expect(node(nestedId).componentId).toBe(inCard.id)

    editor.updateNodeWithUndo(inCard.id, { opacity: 0.5 })
    await settle()
    expect(node(nestedId).opacity).toBe(0.5)
    editor.undoAction()
    editor.redoAction()
    expect(node(card.id).type).toBe('INSTANCE')
  })

  test('detaching the button detaches the card and shows it once', async () => {
    const { editor, component, card, nestedId, node } = cardOnPage()
    editor.select([nestedId])
    editor.detachInstance()
    await settle()
    editor.updateNodeWithUndo(component.id, { opacity: 0.5 })
    await settle()
    expect(node(card.id)).toMatchObject({ type: 'FRAME', childIds: [nestedId] })
    expect(node(nestedId)).toMatchObject({ type: 'FRAME', componentId: null })
    expect(node(nestedId).childIds).toHaveLength(1)

    editor.undoAction()
    editor.undoAction()
    expect(node(card.id)).toMatchObject({ type: 'INSTANCE', childIds: [nestedId] })
    expect(node(nestedId).type).toBe('INSTANCE')
  })

  test('detaching the button in the card component turns it into a frame in every card', async () => {
    const { editor, component, inCard, card, nestedId, node } = cardOnPage()
    const label = node(nestedId).childIds[0]
    editor.updateNodeWithUndo(nestedId, { opacity: 0.3 })
    editor.updateNodeWithUndo(label, { text: 'Sold' })
    await settle()
    editor.select([inCard.id])
    editor.detachInstance()
    await settle()
    expect(node(card.id)).toMatchObject({ type: 'INSTANCE', componentId: component.id })
    expect(node(nestedId)).toMatchObject({ type: 'FRAME', componentId: inCard.id })

    editor.updateNodeWithUndo(inCard.id, { opacity: 0.8, cornerRadius: 6 })
    editor.updateNodeWithUndo(node(inCard.id).childIds[0], { text: 'Order', fontSize: 30 })
    await settle()
    expect(node(nestedId)).toMatchObject({ opacity: 0.3, cornerRadius: 6 })
    expect(node(label)).toMatchObject({ text: 'Sold', fontSize: 30 })

    for (let step = 0; step < 3; step++) editor.undoAction()
    await settle()
    expect(node(nestedId)).toMatchObject({ type: 'INSTANCE', opacity: 0.3, cornerRadius: 0 })
    expect(node(label).text).toBe('Sold')
  })
})

test('Move to page leaves the layers of an instance where they are', () => {
  const { editor, card, nestedId, node } = cardOnPage()
  const other = editor.graph.addPage('Other')
  editor.select([nestedId])
  editor.moveToPage(other.id)
  expect(node(nestedId).parentId).toBe(card.id)
  expect(node(other.id).childIds).toEqual([])
})
