import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import { createBreakpoint, type SceneGraph } from '@kalka/scene-graph'

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

/** What a page shows: each layer's name, with those inside it. */
function outline(graph: SceneGraph, id: string): string {
  const { name, childIds } = graph.getNode(id) ?? { name: '', childIds: [] }
  const inside = childIds.map((child) => outline(graph, child)).join(' ')
  return inside ? `${name}(${inside})` : name
}

/** A page 1440 wide that shows a card, whose component has a slot, and its phone version. */
async function setup() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 200, height: 200 })
  graph.createNode('TEXT', card.id, { name: 'Title', text: 'Hi' })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 200, height: 100 })
  graph.createNode('TEXT', body.id, { name: 'Hint', text: 'Hint' })
  editor.convertToSlot(body.id)
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button', width: 80, height: 40 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const desktop = graph.createNode('FRAME', pageId, { name: 'Desktop', width: 1440, height: 900 })
  const shown = graph.createInstance(card.id, desktop.id)
  const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
  if (!shown || !phone) throw new Error('No phone version')
  await settle()

  const layer = (artboardId: string, name: string) => {
    const found = Array.from(graph.getAllNodes()).find(
      (node) => node.name === name && graph.isDescendant(node.id, artboardId)
    )
    if (!found) throw new Error(`No ${name}`)
    return found
  }
  const pages = (from: SceneGraph) =>
    from.getPages().map(({ id }) => from.getChildren(id).map((node) => outline(from, node.id)))
  const reopened = async () => {
    const file = await exportFigFile(graph)
    return pages(await parseFigFile(file.slice().buffer, { populate: 'all' }))
  }
  return { editor, graph, card, button, desktop, phone, layer, pages, reopened }
}

describe('instances in a page with a phone version', () => {
  test('a layer added to the component comes once, and the file saves', async () => {
    const { graph, card, desktop, phone, pages, reopened } = await setup()
    graph.createNode('RECTANGLE', card.id, { name: 'Badge', width: 10, height: 10 })
    await settle()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint) Badge))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint) Badge))')
    expect(await reopened()).toEqual(pages(graph))
  })

  test('a layer added to what a slot of the component shows comes once', async () => {
    const { graph, card, desktop, phone, layer, pages, reopened } = await setup()
    graph.createNode('RECTANGLE', layer(card.id, 'Body').id, { name: 'Badge' })
    await settle()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint Badge)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint Badge)))')
    expect(await reopened()).toEqual(pages(graph))
  })

  test('instances still follow the component once a layer of its slot was moved or deleted', async () => {
    const { editor, graph, card, desktop, phone, layer, pages, reopened } = await setup()
    const body = layer(card.id, 'Body')
    const badge = graph.createNode('RECTANGLE', body.id, { name: 'Badge', width: 10, height: 10 })
    await settle()
    graph.reorderChild(badge.id, body.id, 0)
    await settle()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Badge Hint)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge Hint)))')

    editor.select([layer(card.id, 'Hint').id])
    editor.deleteSelected()
    await settle()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Badge)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge)))')

    editor.undoAction()
    await settle()
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge Hint)))')
    editor.redoAction()
    await settle()
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Badge)))')
    editor.undoAction()
    await settle()
    graph.createNode('RECTANGLE', body.id, { name: 'Last', width: 10, height: 10 })
    await settle()
    for (const artboard of [desktop, phone]) {
      expect(outline(graph, artboard.id)).toEndWith('(Card(Title Body(Badge Hint Last)))')
      expect(layer(artboard.id, 'Card').componentPropertyAssignments).toEqual({})
    }
    expect(await reopened()).toEqual(pages(graph))
  })

  test('what is put in a slot, on either page, is in both, and the file saves', async () => {
    const { editor, graph, desktop, phone, layer, pages, reopened } = await setup()
    for (const [artboard, name] of [
      [desktop, 'Wide'],
      [phone, 'Narrow']
    ] as const) {
      const slot = layer(artboard.id, 'Body')
      const made = editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id)
      graph.updateNode(made, { name })
      await settle()
    }
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint Wide Narrow)))')
    expect(outline(graph, phone.id)).toBe('Phone(Card(Title Body(Hint Wide Narrow)))')
    expect(await reopened()).toEqual(pages(graph))
  })

  test('an instance swapped on the phone leaves the one of the wide page whole', async () => {
    const { graph, button, desktop, phone, layer } = await setup()
    graph.swapInstanceComponent(layer(phone.id, 'Card').id, button.id)
    await settle()
    expect(outline(graph, desktop.id)).toBe('Desktop(Card(Title Body(Hint)))')
    expect(outline(graph, phone.id)).toBe('Phone(Button(Label))')
  })
})
