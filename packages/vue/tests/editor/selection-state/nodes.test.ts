import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import {
  computed,
  createApp,
  effectScope,
  onScopeDispose,
  ref,
  shallowReactive,
  type EffectScope
} from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { getSharedStyles, SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

import { EDITOR_KEY } from '#vue/editor/context'
import { createSelectedNodeState, useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

let fixtures = effectScope()
afterEach(() => {
  fixtures.stop()
  fixtures = effectScope()
})

/** An editor as the app makes it, with two boxes, `left` at 10 and `right` at 30. */
function open() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const editor = createEditor({ graph, state: shallowReactive(createDefaultEditorState(page)) })
  const box = (x: number, width: number) => graph.createNode('RECTANGLE', page, { x, width })
  const [left, right] = [box(10, 100), box(30, 200)]
  editor.select([left.id])
  const active = ref(true)
  const selection = createSelectedNodeState(editor, active)
  fixtures.run(() =>
    onScopeDispose(() => {
      selection.dispose()
      editor.dispose()
    })
  )
  return { editor, page, left, right, active, selection, x: () => selection.node.value?.x }
}

/** Reads fields of the selected layer, and counts how many times each had to be read again. */
function readers<Field extends keyof SceneNode>(
  { selection }: ReturnType<typeof open>,
  ...fields: Field[]
) {
  const reads = fields.map(() => 0)
  const values = fields.map((field, index) =>
    computed(() => {
      reads[index]++
      return selection.node.value?.[field]
    })
  )
  return { reads, read: () => values.map(({ value }) => value) }
}

describe('a change of the scene told by no layer', () => {
  test('reaches the copies of all the selected layers, and leaves alone what reads the same', async () => {
    const { editor, left, right, selection } = open()
    const fill = (r: number): Fill => ({
      type: 'SOLID',
      color: { r, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    })
    for (const { id } of [left, right]) editor.graph.updateNode(id, { fills: [fill(1)] })
    editor.select([left.id, right.id])
    const [first, second] = selection.nodes.value
    const [kept, before] = [first.fills, second.fills]

    editor.graph.setNodeFieldsRaw(left.id, { fills: [fill(1)] })
    editor.graph.setNodeFieldsRaw(right.id, { fills: [fill(0.5)], x: 77 })
    editor.requestRender()
    await Promise.resolve()
    expect(selection.nodes.value).toEqual([first, second])
    expect(first.fills).toBe(kept)
    expect(second.fills).not.toBe(before)
    expect(second.fills).toEqual([fill(0.5)])
    expect(second.x).toBe(77)
  })
})

describe('the copy of the selected layer', () => {
  test('is there while exactly one layer is selected', () => {
    const { editor, left, right, selection } = open()
    const widths = () => selection.nodes.value.map(({ width }) => width)
    editor.select([left.id, right.id])
    expect(selection.node.value).toBeNull()
    expect(widths()).toEqual([100, 200])
    editor.select([right.id])
    expect(selection.node.value?.id).toBe(right.id)
    editor.clearSelection()
    expect([selection.node.value, widths()]).toEqual([null, []])
  })

  test('follows edits, undo, and the end of the layer', () => {
    const { editor, left, selection, x } = open()
    expect(x()).toBe(10)
    editor.updateNodeWithUndo(left.id, { x: 40 })
    expect(x()).toBe(40)
    editor.undoAction()
    expect(x()).toBe(10)
    editor.graph.deleteNode(left.id)
    expect(selection.nodes.value).toEqual([])
  })

  test('follows previews of any selected layer, until they are canceled', () => {
    const { editor, left, right, selection } = open()
    const xs = () => selection.nodes.value.map((node) => node.x)
    editor.select([left.id, right.id])
    const preview = editor.beginNodePreview('Move')
    preview.update(right.id, { x: 80 })
    expect(xs()).toEqual([10, 80])
    preview.cancel()
    expect(xs()).toEqual([10, 30])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('follows an editor whose state is a plain object', () => {
    const editor = createEditor()
    const selection = createSelectedNodeState(editor)
    try {
      expect(selection.node.value).toBeNull()
      const box = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: 10 })
      editor.select([box.id])
      expect(selection.node.value?.x).toBe(10)
      editor.updateNode(box.id, { x: 40 })
      expect(selection.node.value?.x).toBe(40)
    } finally {
      selection.dispose()
      editor.dispose()
    }
  })

  test('is of the document that is open, and no longer hears the one before', () => {
    const { editor, left, x } = open()
    const before = editor.graph
    expect(x()).toBe(10)
    const graph = new SceneGraph()
    const box = graph.createNode('RECTANGLE', graph.getPages()[0].id, { x: 50 })
    editor.replaceGraph(graph)
    editor.select([box.id])
    before.updateNodePreview(left.id, { x: 90 })
    expect(x()).toBe(50)
    graph.updateNodePreview(box.id, { x: 60 })
    expect(x()).toBe(60)
  })

  test.each(['edited', 'previewed'])('can be written without a change to the %s layer', (how) => {
    const { editor, left, selection } = open()
    const fill: Fill = {
      type: 'SOLID',
      color: { r: 0.2, g: 0.3, b: 0.4, a: 1 },
      opacity: 1,
      visible: true
    }
    editor.updateNode(left.id, { fills: [fill] })
    const copy = selection.node.value
    if (!copy) throw new Error('Nothing is selected')
    const preview = editor.beginNodePreview('Paint')
    if (how === 'previewed') preview.update(left.id, { x: 80, fills: [{ ...fill, opacity: 0.5 }] })
    const { x } = left

    copy.x = 99
    copy.fills[0].color.r = 0.9
    copy.childIds.push('none')
    expect([left.x, left.fills[0].color.r, left.childIds]).toEqual([x, 0.2, []])
    preview.cancel()
    expect([left.x, left.fills]).toEqual([10, [fill]])
  })
})

describe('what shows the selected layer is drawn again', () => {
  test('only if a field that it reads is previewed', () => {
    const opened = open()
    const { editor, left, right, selection } = opened
    const { reads, read } = readers(opened, 'x', 'opacity')
    let listings = 0
    const app = createApp({ render: () => null })
    app.provide(EDITOR_KEY, editor)
    const styles = app.runWithContext(() =>
      useSceneComputed(() => {
        listings++
        return getSharedStyles(editor.graph, 'fill')
      })
    )
    const { value: copies } = selection.nodes
    const steps: [() => void, [x: number, opacity: number], number[]][] = [
      [() => undefined, [10, 1], [1, 1]],
      [() => editor.graph.updateNodePreview(left.id, { x: 60 }), [60, 1], [2, 1]],
      [() => editor.graph.updateNodePreview(right.id, { x: 90 }), [60, 1], [2, 1]],
      [() => editor.pan(10, 10), [60, 1], [2, 1]],
      [() => editor.graph.updateNodePreview(left.id, { opacity: 0.5 }), [60, 0.5], [2, 2]]
    ]
    for (const [change, values, count] of steps) {
      change()
      expect(read()).toEqual(values)
      expect(reads).toEqual(count)
      expect(styles.value).toEqual([])
    }
    expect(listings).toBe(1)
    expect(selection.nodes.value).toBe(copies)
  })

  test('only if a field that it reads is edited, not for each key typed or agent at work', () => {
    const opened = open()
    const { editor, left, right, selection } = opened
    const { reads, read } = readers(opened, 'x', 'width', 'name')
    read()
    const copy = selection.node.value
    editor.updateNode(left.id, { name: 'Renamed' })
    editor.updateNode(right.id, { x: 500, width: 20 })
    expect(read()).toEqual([10, 100, 'Renamed'])
    expect(reads).toEqual([1, 1, 2])
    expect(selection.node.value).toBe(copy)
  })

  test('once for all the changes of a task that no event tells of', async () => {
    const opened = open()
    const { reads, read } = readers(opened, 'x')
    read()
    // Layout, or a variable's value, moves the scene version once per layer it touches.
    opened.editor.graph.setNodeFieldsRaw(opened.left.id, { x: 25 })
    for (let layer = 0; layer < 50; layer++) opened.editor.requestRender()
    await Promise.resolve()
    expect(read()).toEqual([25])
    expect(reads).toEqual([2])
  })
})

test('the copies of a panel that rests stay as they were until it is back', () => {
  const { editor, left, right, active, selection, x } = open()
  const { value: before } = selection.nodes
  expect(x()).toBe(10)
  active.value = false
  editor.updateNode(left.id, { x: 80 })
  editor.select([right.id])
  editor.graph.updateNodePreview(right.id, { x: 130 })
  expect(selection.nodes.value).toBe(before)
  expect(x()).toBe(10)

  active.value = true
  expect(selection.node.value).toMatchObject({ id: right.id, x: 130 })
  editor.graph.updateNodePreview(right.id, { x: 160 })
  expect(x()).toBe(160)
})

test('copies let go of are never written again, even if their panel comes back', () => {
  const { editor, left, active, selection } = open()
  const copy = selection.node.value
  selection.dispose()
  active.value = false
  active.value = true
  editor.graph.updateNodePreview(left.id, { x: 200 })
  expect(copy?.x).toBe(10)
})

describe('the components of an editor', () => {
  function using() {
    const opened = open()
    const app = createApp({ render: () => null })
    app.provide(EDITOR_KEY, opened.editor)
    const use = (component: EffectScope) =>
      app.runWithContext(() => component.run(() => useSelectedNodeState()))
    return { ...opened, use }
  }

  test('share the same copies, as long as one of them is there', () => {
    const { editor, left, use } = using()
    const [first, second, later] = [effectScope(), effectScope(), effectScope()]
    const shared = use(first)
    expect(use(second)).toBe(shared)
    first.stop()
    editor.updateNode(left.id, { x: 42 })
    expect(shared?.node.value?.x).toBe(42)
    second.stop()
    expect(use(later)).not.toBe(shared)
    later.stop()
  })

  test('no longer follow previews once all are gone', () => {
    const { editor, left, use } = using()
    const component = effectScope()
    const copies = use(component)
    expect(copies?.node.value?.x).toBe(10)
    component.stop()
    editor.graph.updateNodePreview(left.id, { x: 80 })
    expect(copies?.node.value?.x).toBe(10)
  })
})

describe('a gesture that writes a large selection', () => {
  test('reaches the copies at the end of its task, and has them read once', async () => {
    const { editor, page, selection } = open()
    const boxes = Array.from({ length: 60 }, (_, x) =>
      editor.graph.createNode('RECTANGLE', page, { x })
    )
    editor.select(boxes.map(({ id }) => id))
    let reads = 0
    const places = computed(() => {
      reads++
      return selection.nodes.value.map(({ x }) => x)
    })
    expect(places.value[59]).toBe(59)

    for (const { id, x } of boxes) {
      editor.graph.updateNode(id, { x: x + 100 })
      void places.value
    }
    await Promise.resolve()
    expect(places.value).toEqual(boxes.map((_, x) => x + 100))
    expect(reads).toBe(2)
  })
})

test('a selection nothing shows is not copied, however the scene changes', async () => {
  const { editor, left, selection } = open()
  const copied = spyOn(editor, 'getSelectedNodes')
  editor.updateNode(left.id, { x: 50 })
  editor.requestRender()
  await Promise.resolve()
  expect(copied).not.toHaveBeenCalled()

  expect(selection.node.value?.x).toBe(50)
  expect(copied).toHaveBeenCalledTimes(1)
})
