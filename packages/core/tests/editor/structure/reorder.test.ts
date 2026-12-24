import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

describe('reorderChildWithUndo', () => {
  // Figma: a layer dragged out of a frame in the layers panel stays where it was on the canvas.
  test('keeps a layer in place on the canvas when it changes parent', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const outer = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 100,
      width: 400,
      height: 400
    })
    const inner = editor.graph.createNode('FRAME', outer.id, {
      x: 50,
      y: 60,
      width: 200,
      height: 200
    })
    const rect = editor.graph.createNode('RECTANGLE', inner.id, { x: 40, y: 30 })
    const sibling = editor.graph.createNode('RECTANGLE', page, { x: 900 })

    editor.reorderChildWithUndo(rect.id, page, 0)
    expect(editor.graph.getNode(rect.id)?.parentId).toBe(page)
    expect(editor.graph.getAbsolutePosition(rect.id)).toEqual({ x: 190, y: 190 })
    expect(editor.graph.getChildren(page).map((node) => node.id)).toEqual([
      rect.id,
      outer.id,
      sibling.id
    ])

    editor.undoAction()
    expect(editor.graph.getNode(rect.id)?.parentId).toBe(inner.id)
    expect(editor.graph.getNode(rect.id)).toMatchObject({ x: 40, y: 30 })

    editor.redoAction()
    expect(editor.graph.getAbsolutePosition(rect.id)).toEqual({ x: 190, y: 190 })

    editor.reorderChildWithUndo(rect.id, inner.id, 0)
    expect(editor.graph.getNode(rect.id)).toMatchObject({ parentId: inner.id, x: 40, y: 30 })
  })

  // Dragging the card into the button in the layers panel would put the button inside itself.
  test('refuses to put a component inside itself through its instances', async () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 100, height: 40 })
    const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 200 })
    const list = graph.createNode('FRAME', page, { name: 'List', width: 300, height: 200 })
    graph.createInstance(button.id, card.id)
    graph.createInstance(card.id, list.id)

    editor.reorderChildWithUndo(card.id, button.id, 0)
    editor.reorderChildWithUndo(list.id, button.id, 0)
    await Bun.sleep(0)
    expect(graph.getNode(button.id)?.childIds).toEqual([])
    expect(graph.getNode(page)?.childIds).toEqual([button.id, card.id, list.id])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('keeps sections on the page or in another section', () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const section = graph.createNode('SECTION', page, { width: 300, height: 200 })
    const frame = graph.createNode('FRAME', page, { width: 300, height: 200 })
    const outer = graph.createNode('SECTION', page, { width: 600, height: 600 })

    editor.reorderChildWithUndo(section.id, frame.id, 0)
    expect(graph.getNode(section.id)?.parentId).toBe(page)
    editor.reorderChildWithUndo(section.id, outer.id, 0)
    expect(graph.getNode(section.id)?.parentId).toBe(outer.id)
  })
})

test('a layer dropped where it cannot go stays where it was', () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const component = graph.createNode('COMPONENT', page, { layoutMode: 'VERTICAL' }).id
  const instance = graph.createInstance(component, page)?.id ?? ''
  const section = graph.createNode('SECTION', page).id
  const before = [...(graph.getNode(page)?.childIds ?? [])]

  editor.reorderChildWithUndo(instance, component, 0)
  editor.reorderInAutoLayout(instance, component, 0)
  editor.reorderChildWithUndo(section, component, 0)
  expect(graph.getNode(component)?.childIds).toEqual([])
  expect(graph.getNode(page)?.childIds).toEqual(before)
  expect(editor.undo.canUndo).toBe(false)
})
