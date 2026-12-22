import { describe, expect, test } from 'bun:test'

import { at, box, component, doAndUndo, frame, stage, words } from '#core-tests/helpers/stage'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** What the editor told of one layer. */
interface Told {
  id: string
  changes: Partial<SceneNode>
  byLayout: boolean
}

function watched(...drawn: Parameters<typeof stage>) {
  const all = stage(...drawn)
  const { editor } = all
  const told: Told[] = []
  editor.onEditorEvent('node:updated', (id, changes) => {
    told.push({ id, changes, byLayout: editor.graph.isApplyingLayout })
  })
  return { ...all, told, about: (name: string) => told.filter(({ id }) => id === all.id(name)) }
}

describe('a value being dragged', () => {
  test('is told once it is let go, with what layout moved, as one step', () => {
    const { editor, id, each, told, about } = watched([
      frame(
        'Row',
        {
          ...at(0, 0, 200, 100),
          layoutMode: 'HORIZONTAL',
          primaryAxisSizing: 'FIXED',
          counterAxisSizing: 'FIXED'
        },
        box('Filling', { layoutGrow: 1, height: 20 })
      )
    ])
    editor.runLayoutForNode(id('Row'))
    told.length = 0
    const widths = () => each('width', 'Row', 'Filling')
    const busy: boolean[] = []
    const ended = doAndUndo(editor, widths, () => {
      const drag = editor.beginNodePreview('Resize')
      busy.push(editor.isInteractiveEditing())
      for (const width of [320, 340]) drag.update(id('Row'), { width })
      expect(told).toEqual([])
      busy.push(editor.isInteractiveEditing())
      drag.commit()
      busy.push(editor.isInteractiveEditing())
      expect(about('Filling')).toMatchObject([{ changes: { width: 340 }, byLayout: true }])
      expect(about('Row')).toMatchObject([{ changes: { width: 340 }, byLayout: false }])
    })
    expect(ended).toEqual([340, 340])
    expect(busy).toEqual([false, true, false])
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })

  test('takes along what it implies: the style let go and the drawing to redo', () => {
    const before = {
      fontSize: 16,
      textStyleId: 'linked-style',
      derivedTextGlyphs: [],
      textPicture: new Uint8Array([1, 2, 3])
    }
    const { editor, id, layer, told } = watched([words('Title', { text: 'Preview', ...before })])
    const drag = editor.beginNodePreview('Font size')
    drag.update(id('Title'), { fontSize: 32 })
    expect(layer('Title').textStyleId).toBeNull()
    expect(told).toEqual([])
    drag.commit()
    const after = { fontSize: 32, textStyleId: null, derivedTextGlyphs: null, textPicture: null }
    expect(told[0].changes).toMatchObject(after)
    editor.undoAction()
    expect(layer('Title')).toMatchObject(before)

    const count = told.length
    const dropped = editor.beginNodePreview()
    dropped.update(id('Title'), { fontSize: 48 })
    dropped.cancel()
    expect(told).toHaveLength(count)
    expect(layer('Title')).toMatchObject(before)
  })

  test('leaves nothing to undo when it ends where it began', () => {
    const { editor, id, layer } = stage([box('A', { x: 10, opacity: 1 })])
    const drag = editor.beginNodePreview()
    for (const x of [40, 10]) drag.update(id('A'), { x })
    drag.commit()
    editor.commitNodeUpdate(id('A'), { opacity: 1 })
    expect(layer('A').x).toBe(10)
    expect([drag.closed, editor.undo.canUndo]).toEqual([true, false])
    expect(editor.isInteractiveEditing()).toBe(false)
  })
})

describe('a drag is given up', () => {
  type Editor = ReturnType<typeof stage>['editor']
  test.each<[string, (editor: Editor, id: string) => void]>([
    ['another layer is selected', (editor, id) => editor.select([id])],
    ['another document is opened', (editor) => editor.replaceGraph(new SceneGraph())],
    ['the editor closes', (editor) => editor.dispose()],
    ['another drag begins', (editor) => editor.beginNodePreview()]
  ])('when %s, and what still comes from it is ignored', (_what, interrupt) => {
    const { editor, id, layer } = stage([box('A', { x: 10 })])
    const node = layer('A')
    const drag = editor.beginNodePreview()
    drag.update(id('A'), { x: 50 })
    interrupt(editor, id('A'))
    expect([drag.closed, node.x]).toEqual([true, 10])
    drag.update(id('A'), { x: 90 })
    drag.commit()
    expect(node.x).toBe(10)
    expect([editor.undo.canUndo, editor.isInteractiveEditing()]).toEqual([false, false])
  })

  test('when one of its layers is deleted, even one it had not changed', () => {
    const { editor, id, stack, layer } = stage([box('A', { x: 10 }), box('B', { x: 20 })])
    const drag = editor.beginNodePreview()
    drag.update(id('A'), { x: 10 })
    drag.update(id('B'), { x: 30 })
    editor.graph.deleteNode(id('A'))
    expect([drag.closed, stack(), layer('B').x]).toEqual([true, ['B'], 20])
    expect(editor.isInteractiveEditing()).toBe(false)
  })

  test('when the layer belongs to a library', () => {
    const { editor, id, layer } = stage([
      component('Button', {
        x: 10,
        librarySource: {
          identity: { libraryId: 'design-system', assetKey: 'button', revisionId: 'r1' },
          sourceNodeId: 'source',
          readOnly: true
        }
      })
    ])
    const drag = editor.beginNodePreview()
    expect(() => drag.update(id('Button'), { x: 30 })).toThrow('Edit the source library')
    expect([drag.closed, layer('Button').x]).toEqual([true, 10])
    expect(editor.isInteractiveEditing()).toBe(false)
  })
})

test('someone is editing until every edit they began is over, and only then', () => {
  const { editor } = stage([])
  editor.undo.beginBatch('Work of a script')
  const seen = [editor.isInteractiveEditing()]
  const [first, second] = [editor.beginInteractiveEdit(), editor.beginInteractiveEdit()]
  for (const end of [first, first, second]) {
    end()
    seen.push(editor.isInteractiveEditing())
  }
  expect(seen).toEqual([false, true, true, false])
})

test('who follows previews of a graph hears of nested ones, and no more once they fail', () => {
  const graph = new SceneGraph()
  const { id } = graph.createNode('RECTANGLE', graph.getPages()[0].id, { x: 10 })
  const move = (x: number) => () => graph.updateNode(id, { x })
  const heard: number[] = []
  const interrupted = () => {
    graph.runPreviewUpdates(move(20))
    throw new Error('Interrupted')
  }
  expect(() => graph.runPreviewUpdates(interrupted, (before) => void heard.push(before.x))).toThrow(
    'Interrupted'
  )
  graph.runPreviewUpdates(move(30))
  expect(heard).toEqual([10])
})
