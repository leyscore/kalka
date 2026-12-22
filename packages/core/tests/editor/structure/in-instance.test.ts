import { describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor, layerTypeOptions } from '@kalka/core/editor'

/** Component sync runs after the edit, in a microtask. */
const synced = () => Promise.resolve()

/** A Card with a Body frame, a Slot frame and two shapes, and an instance of it. */
function cards() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const size = { width: 40, height: 40 }
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 200 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', ...size })
  graph.createNode('TEXT', body.id, { name: 'Label', text: 'Hello' })
  const slot = graph.createNode('FRAME', card.id, { name: 'Slot', ...size })
  for (const x of [0, 20]) graph.createNode('RECTANGLE', slot.id, { x, ...size })
  for (const x of [0, 20]) graph.createNode('ELLIPSE', card.id, { x, y: 100, ...size })
  editor.convertToSlot(slot.id)
  const instance = graph.createInstance(card.id, page)
  if (!instance) throw new Error('No instance')
  const [bodyCopy, slotCopy, ...shapes] = graph.getChildren(instance.id)
  const typeOf = (id: string) => graph.getNode(id)?.type
  const reopened = async () => {
    const opened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
    return opened.getChildren(instance.id).map(({ type }) => type)
  }
  return { editor, graph, body, slot, instance, bodyCopy, slotCopy, shapes, typeOf, reopened }
}

describe('commands on the layers of an instance', () => {
  test('a frame turned into a group in the component is one in the instance too', async () => {
    const { editor, body, bodyCopy, typeOf, reopened } = cards()
    editor.convertLayerType(body.id, 'GROUP')
    await synced()
    expect(typeOf(bodyCopy.id)).toBe('GROUP')
    expect(await reopened()).toEqual(['GROUP', 'FRAME', 'ELLIPSE', 'ELLIPSE'])
    editor.undo.undo()
    await synced()
    expect(typeOf(bodyCopy.id)).toBe('FRAME')
  })

  test('the type of a layer that comes from the component stays', () => {
    const { editor, graph, bodyCopy, typeOf } = cards()
    expect(layerTypeOptions(graph, bodyCopy)).toEqual({
      FRAME: false,
      GROUP: false,
      SECTION: false
    })
    editor.convertLayerType(bodyCopy.id, 'GROUP')
    expect(typeOf(bodyCopy.id)).toBe('FRAME')
  })

  test('a slot stays a frame', () => {
    const { editor, slot, typeOf } = cards()
    editor.convertLayerType(slot.id, 'GROUP')
    expect(typeOf(slot.id)).toBe('FRAME')
  })

  test('shapes that come from the component cannot be combined', async () => {
    const { editor, graph, instance, shapes, reopened } = cards()
    editor.select(shapes.map(({ id }) => id))
    expect(editor.booleanOperationSelected('UNION')).toBeNull()
    expect(graph.getChildren(instance.id)).toHaveLength(4)
    expect(await reopened()).toHaveLength(4)
  })

  test('shapes in a slot can, and undo gives the slot back in one step', async () => {
    const { editor, graph, instance, slotCopy, reopened } = cards()
    const before = [...slotCopy.childIds]
    editor.select(before)
    expect(editor.booleanOperationSelected('UNION')).not.toBeNull()
    expect(
      Object.keys(graph.getNode(instance.id)?.componentPropertyAssignments ?? {})
    ).toHaveLength(1)
    expect(await reopened()).toHaveLength(4)
    editor.undo.undo()
    expect(graph.getNode(slotCopy.id)?.childIds).toEqual(before)
    expect(graph.getNode(instance.id)?.componentPropertyAssignments).toEqual({})
  })
})
