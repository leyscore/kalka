import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor, type Editor } from '@kalka/core/editor'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const solid = (r: number) => ({
  type: 'SOLID' as const,
  color: { r, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL' as const
})

/** A button component used in a card component, and a card on the page. */
function cardOnPage() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 100, height: 40 })
  const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 200 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 200, height: 100 })
  const inCard = graph.createInstance(button.id, body.id)
  if (!inCard) throw new Error('No instance')
  const placeCard = () => {
    const copy = graph.createInstance(card.id, page)
    if (!copy) throw new Error('No instance')
    const [bodyCopy] = copy.childIds
    return { bodyCopy, nested: getNodeOrThrow(graph, bodyCopy).childIds[0] }
  }
  return { editor, button, label, inCard, placeCard }
}

async function copyPaste(editor: Editor, id: string) {
  editor.select([id])
  const { snapshot } = await editor.prepareCopy({})
  if (!snapshot) throw new Error('Nothing copied')
  await editor.pasteSnapshot(snapshot)
  return getNodeOrThrow(editor.graph, [...editor.state.selectedIds][0])
}

describe('copying an instance out of another instance', () => {
  test('pastes an instance that follows its own component', async () => {
    const { editor, button, label, placeCard } = cardOnPage()
    const pasted = await copyPaste(editor, placeCard().nested)
    expect(pasted.type).toBe('INSTANCE')
    expect(pasted.componentId).toBe(button.id)

    editor.updateNodeWithUndo(label.id, { text: 'Buy now' })
    await settle()
    expect(getNodeOrThrow(editor.graph, pasted.childIds[0]).text).toBe('Buy now')
  })

  test('works when it is in a copied frame', async () => {
    const { editor, button, placeCard } = cardOnPage()
    const pasted = await copyPaste(editor, placeCard().bodyCopy)
    expect(getNodeOrThrow(editor.graph, pasted.childIds[0]).componentId).toBe(button.id)
  })

  test('keeps what the card component changed on it', async () => {
    const { editor, button, inCard, placeCard } = cardOnPage()
    editor.updateNodeWithUndo(inCard.id, { fills: [solid(1)] })
    editor.updateNodeWithUndo(inCard.childIds[0], { text: 'Order' })
    await settle()
    const pasted = await copyPaste(editor, placeCard().nested)

    editor.updateNodeWithUndo(button.id, { fills: [solid(0.5)], opacity: 0.9 })
    await settle()
    const kept = getNodeOrThrow(editor.graph, pasted.id)
    expect(kept.opacity).toBe(0.9)
    expect(kept.fills[0]).toMatchObject({ color: { r: 1 } })
    expect(getNodeOrThrow(editor.graph, kept.childIds[0]).text).toBe('Order')
  })
})
