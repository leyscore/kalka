import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

// Recorded in Figma desktop 126 with Create component from the canvas.

const WHITE = { r: 1, g: 1, b: 1, a: 1 }

function setup() {
  const editor = createEditor()
  const pageId = editor.state.currentPageId
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name, i) =>
    editor.graph.createNode('RECTANGLE', pageId, { name, x: i * 100, width: 50, height: 50 })
  )
  const order = () => editor.graph.getChildren(pageId).map((node) => node.name)
  const created = () => editor.graph.getNode([...editor.state.selectedIds][0] ?? '')
  return { editor, a, b, c, d, order, created }
}

describe('createComponentFromSelection', () => {
  test('wraps one layer in a white component named after it, in its place', () => {
    const { editor, b, order, created } = setup()
    editor.select([b.id])
    editor.createComponentFromSelection()
    const component = created()
    expect(component?.type).toBe('COMPONENT')
    expect(component?.name).toBe('b')
    expect(component?.fills.map((fill) => fill.color)).toEqual([WHITE])
    expect(component?.childIds).toEqual([b.id])
    expect(order()).toEqual(['a', 'b', 'c', 'd'])
  })

  test('wraps several layers in a white component in the topmost one’s place', () => {
    const { editor, a, c, order, created } = setup()
    editor.select([a.id, c.id])
    editor.createComponentFromSelection()
    const component = created()
    expect(component?.name).toBe('Component 1')
    expect(component?.fills.map((fill) => fill.color)).toEqual([WHITE])
    expect(order()).toEqual(['b', 'Component 1', 'd'])
  })

  test('turns a group into the component in place, keeping its look', () => {
    const { editor, b, c, order, created } = setup()
    editor.select([b.id, c.id])
    editor.groupSelected()
    editor.createComponentFromSelection()
    const component = created()
    expect(component?.type).toBe('COMPONENT')
    expect(component?.fills).toEqual([])
    expect(component?.childIds).toEqual([b.id, c.id])
    expect(order()).toEqual(['a', 'Group 1', 'd'])
  })
})

describe('making components of layers in an instance', () => {
  function inInstance() {
    const editor = createEditor()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 90, height: 90 })
    const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 50, height: 50 })
    graph.createNode('FRAME', body.id, { name: 'Media', width: 20, height: 20 })
    const place = () => {
      const copy = graph.getChildren(graph.createInstance(card.id, pageId)?.id ?? '').at(0)
      if (!copy) throw new Error('No copy')
      return copy
    }
    return { editor, graph, body, place }
  }

  test('leaves the layers that come from the component as they are', () => {
    const { editor, graph, place } = inInstance()
    const copy = place()
    editor.select([copy.id])
    editor.createComponentFromSelection()
    expect(editor.createMultipleComponents()).toEqual([])
    expect(graph.getNode(copy.id)?.type).toBe('FRAME')
    expect(editor.undo.canUndo).toBe(false)
    expect([...editor.state.selectedIds]).toEqual([copy.id])
  })

  test('turns a frame in a slot into a component of the instance’s own, through undo', () => {
    const { editor, graph, body, place } = inInstance()
    editor.select([body.id])
    editor.createSlot()
    const slot = place()
    const frame = graph.getNode(slot.childIds[0])
    editor.select(slot.childIds)
    editor.createComponentFromSelection()
    expect(frame).toMatchObject({ type: 'COMPONENT', componentId: null })
    editor.undoAction()
    expect(graph.getChildren(slot.id).at(0)).toMatchObject({
      type: 'FRAME',
      componentId: body.childIds[0]
    })
  })
})
