import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { doAndUndo } from '#core-tests/helpers/stage'
import { addVariables } from '#core-tests/helpers/variables'

import { createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'

/**
 * A row around a square of 5, drawn at a quarter of its size: its padding is a quarter of what
 * its variable says, which it takes from another one.
 */
function quarterRow(type: 'FRAME' | 'INSTANCE' = 'FRAME') {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  addVariables({ graph }, 'Spacing', ['Wide', 'Wider'], {
    Space: [10, 40],
    Padding: [{ aliasId: 'Space' }, { aliasId: 'Space' }]
  })
  const row = graph.createNode(type, page, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    paddingLeft: 2.5,
    boundVariables: { paddingLeft: 'Padding' },
    variableBindingScales: { paddingLeft: 0.25 }
  })
  const square = graph.createNode('RECTANGLE', row.id, { width: 5, height: 5 })
  const editor = createEditor({ graph })
  return {
    editor,
    graph,
    page,
    row,
    setSpace: (value: number) => editor.updateVariableValue('Space', 'Wide', value),
    /** The padding, where that puts the square, and the width that leaves the row. */
    look: () => [row.paddingLeft, square.x, row.width]
  }
}
const paddingIn = (graph: SceneGraph, id: string) => getNodeOrThrow(graph, id).paddingLeft

describe('a layer that takes a part of what its variable says', () => {
  test('is laid out again with that part, both ways', () => {
    const { editor, row, look, setSpace } = quarterRow()
    setSpace(20)
    expect(look()).toEqual([5, 5, 10])
    editor.undoAction()
    expect(look()).toEqual([2.5, 2.5, 7.5])
    editor.redoAction()
    expect(look()).toEqual([5, 5, 10])
    expect(row.variableBindingScales).toEqual({ paddingLeft: 0.25 })
  })

  test('does so as an instance read from a .fig file, whose size was saved', () => {
    const { editor, graph, row, look, setSpace } = quarterRow('INSTANCE')
    graph.setNodeFieldsRaw(row.id, { source: { ...row.source, format: 'fig' } })
    setSpace(20)
    expect(look()).toEqual([5, 5, 10])
    editor.undoAction()
    expect(look()).toEqual([2.5, 2.5, 7.5])
  })

  test('does so in the mode shown, and in the mode set on its page', () => {
    const { editor, page, look } = quarterRow()
    editor.setActiveMode('Spacing', 'Wider')
    expect(look()).toEqual([10, 10, 15])
    const setMode = () =>
      editor.updateNodeWithUndo(page, { variableModes: { Spacing: 'Wide' } }, 'Set mode')
    expect(doAndUndo(editor, look, setMode)).toEqual([2.5, 2.5, 7.5])
  })
})

test('a copy has a part of its own', () => {
  const { graph, page, row, setSpace } = quarterRow()
  const scales = (assigned: number, bound: number) => ({
    variableAssignmentScales: { paddingLeft: assigned },
    variableBindingScales: { paddingLeft: bound }
  })
  graph.setNodeFieldsRaw(row.id, scales(0.5, 0.25))
  const copy = graph.cloneTree(row.id, page)
  if (!copy) throw new Error('the row was not copied')
  expect(copy).toMatchObject(scales(0.5, 0.25))
  graph.setNodeFieldsRaw(copy.id, scales(0.75, 0.5))
  expect(row).toMatchObject(scales(0.5, 0.25))
  setSpace(20)
  expect([row.paddingLeft, copy.paddingLeft]).toEqual([5, 10])
})

test('the end of the binding ends the part too, and undo brings back both', () => {
  const { editor, row, setSpace } = quarterRow()
  const look = () => [row.boundVariables, row.variableBindingScales]
  const unbound = doAndUndo(editor, look, () => editor.unbindVariable(row.id, 'paddingLeft'))
  expect(unbound).toEqual([{}, {}])
  editor.undoAction()
  setSpace(20)
  expect(row.paddingLeft).toBe(5)
})

describe('a document sent to another thread', () => {
  function sent() {
    const all = quarterRow()
    all.graph.updateNode(all.row.id, { variableAssignmentScales: { paddingLeft: 0.5 } })
    return { ...all, data: structuredClone(serializeSceneGraph(all.graph)) }
  }

  test('keeps the parts, for the bindings there are and those made again', () => {
    const { graph, row, data } = sent()
    const received = deserializeSceneGraph(data)
    const editor = createEditor({ graph: received })
    editor.updateVariableValue('Space', 'Wide', 20)
    expect([paddingIn(received, row.id), paddingIn(graph, row.id)]).toEqual([5, 2.5])
    editor.bindVariable(row.id, 'paddingLeft', 'Space')
    expect(paddingIn(received, row.id)).toBe(10)
  })

  test('has none when it was written before there were any', () => {
    const { row, data } = sent()
    for (const [, layer] of data.nodes) {
      Reflect.deleteProperty(layer, 'variableBindingScales')
      Reflect.deleteProperty(layer, 'variableAssignmentScales')
    }
    expect(deserializeSceneGraph(data).getNode(row.id)).toMatchObject({
      variableBindingScales: {},
      variableAssignmentScales: {}
    })
  })
})
