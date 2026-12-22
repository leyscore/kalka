import { describe, expect, test } from 'bun:test'

import { createApp, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { SceneGraph, type Effect } from '@kalka/scene-graph'
import { EDITOR_KEY } from '@kalka/vue'

import { useStyleEdit } from '@/app/editor/styles/edit'

function blur(radius: number): { effects: Effect[] } {
  const color = { r: 0, g: 0, b: 0, a: 1 }
  return {
    effects: [
      { type: 'LAYER_BLUR', color, offset: { x: 0, y: 0 }, radius, spread: 0, visible: true }
    ]
  }
}

/** A page with a blur style of 30, a layer using it, one that does not, and an edit of it. */
function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const state = shallowReactive(createDefaultEditorState(page.id))
  const editor = createEditor({ graph, state })
  const style = graph.createNode('RECTANGLE', page.id, {
    name: 'Effects/Blur',
    sharedStyleType: 'EFFECT',
    internalOnly: true,
    ...blur(30)
  })
  graph.setNodeFieldsRaw(style.id, { source: { ...style.source, id: '1:100' } })
  const layer = graph.createNode('RECTANGLE', page.id, { ...blur(30), effectStyleId: '1:100' })
  const other = graph.createNode('RECTANGLE', page.id, blur(30))
  const app = createApp({ render: () => null })
  app.provide(EDITOR_KEY, editor)
  const edit = app.runWithContext(() => useStyleEdit(() => graph.getNode(style.id) ?? style))
  const radii = () => [style, layer, other].map(({ id }) => graph.getNode(id)?.effects[0]?.radius)
  return { graph, editor, edit, layer, radii }
}

describe('editing a style', () => {
  test('a drag shows on the layers using the style and is one undo step', () => {
    const { editor, edit, radii } = setup()
    edit.preview(blur(34))
    edit.preview(blur(40))
    expect(radii()).toEqual([40, 40, 30])
    expect(editor.undo.canUndo).toBe(false)

    edit.commit(blur(40))
    expect(radii()).toEqual([40, 40, 30])
    editor.undo.undo()
    expect(radii()).toEqual([30, 30, 30])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('the next edit reaches a layer that took the style since', () => {
    const { graph, editor, edit, layer, radii } = setup()
    edit.preview(blur(34))
    edit.cancel()
    expect(radii()).toEqual([30, 30, 30])

    const late = graph.createNode('RECTANGLE', layer.parentId ?? '', { effectStyleId: '1:100' })
    edit.preview(blur(36))
    expect(graph.getNode(late.id)?.effects[0]?.radius).toBe(36)
    edit.settle()
    editor.undo.undo()
    expect(radii()).toEqual([30, 30, 30])
  })

  test('a layer deleted during a drag is left alone', () => {
    const { graph, edit, layer, radii } = setup()
    edit.preview(blur(34))
    graph.deleteNode(layer.id)
    edit.preview(blur(36))
    expect(radii()).toEqual([36, undefined, 30])
  })
})
