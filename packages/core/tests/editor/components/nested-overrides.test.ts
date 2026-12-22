import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import type { Color } from '@kalka/scene-graph'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const solid = (color: Color) => ({
  type: 'SOLID' as const,
  color,
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL' as const
})
const RED = { r: 1, g: 0, b: 0, a: 1 }
const GREEN = { r: 0, g: 1, b: 0, a: 1 }

/** A card component holding a button instance, and one copy of the card on the page. */
function cardOnPage() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 100, height: 40 })
  const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 200 })
  const title = graph.createNode('TEXT', card.id, { name: 'Title', text: 'Card' })
  const inCard = graph.createInstance(button.id, card.id)
  const copy = graph.createInstance(card.id, page)
  if (!inCard || !copy) throw new Error('No instance')
  const nested = graph.getChildren(copy.id).find((node) => node.type === 'INSTANCE')
  if (!nested) throw new Error('No nested instance')
  const node = (id: string) => getNodeOrThrow(graph, id)
  const editCard = async () => {
    editor.updateNodeWithUndo(title.id, { text: 'Edited' })
    await settle()
  }
  return { editor, inCard, label, nested, node, editCard }
}

describe('edits to an instance inside an instance', () => {
  test('its color stays when the outer component is edited', async () => {
    const { editor, nested, node, editCard } = cardOnPage()
    editor.updateNodeWithUndo(nested.id, { fills: [solid(RED)] })
    await editCard()
    expect(node(nested.id).fills[0]).toMatchObject({ color: RED })
  })

  test('it stays hidden when the outer component is edited', async () => {
    const { editor, nested, node, editCard } = cardOnPage()
    editor.toggleNodeVisibility(nested.id)
    await editCard()
    expect(node(nested.id).visible).toBe(false)
  })

  test('it still follows what the outer component changes on it', async () => {
    const { editor, inCard, nested, node } = cardOnPage()
    editor.updateNodeWithUndo(inCard.id, { fills: [solid(RED)] })
    await settle()
    expect(node(nested.id).fills[0]).toMatchObject({ color: RED })
    editor.updateNodeWithUndo(inCard.id, { fills: [solid(GREEN)] })
    await settle()
    expect(node(nested.id).fills[0]).toMatchObject({ color: GREEN })
  })

  test('a locked layer stays locked, until undone', async () => {
    const { editor, nested, node, editCard } = cardOnPage()
    const [text] = node(nested.id).childIds
    editor.toggleNodeLock(text)
    await editCard()
    expect(node(text).locked).toBe(true)

    editor.undoAction()
    editor.undoAction()
    await editCard()
    expect(node(text).locked).toBe(false)
    expect(node(nested.id).instanceOverrides.descendants.get(text)?.has('locked') ?? false).toBe(
      false
    )
  })
})

test('a renamed layer in an instance keeps its name when the component is edited', async () => {
  const { editor, nested, node, editCard } = cardOnPage()
  const [text] = node(nested.id).childIds
  editor.renameNode(text, 'Price')
  editor.renameNode(nested.id, 'Main button')
  await editCard()
  expect([node(text).name, node(nested.id).name]).toEqual(['Price', 'Main button'])
})

test('an instance follows its component again once detaching it is undone', async () => {
  const { editor, label, inCard, node } = cardOnPage()
  editor.select([inCard.id])
  editor.detachInstance(node(inCard.id))
  editor.undoAction()
  editor.updateNodeWithUndo(label.id, { text: 'Buy now' })
  await settle()
  expect(node(node(inCard.id).childIds[0]).text).toBe('Buy now')
})
