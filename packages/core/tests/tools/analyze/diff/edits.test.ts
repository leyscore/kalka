import { describe, expect, test } from 'bun:test'

import { graphFromPageSnapshot, createEditor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

import { treeEdits, type TreeComparison } from '#core/tools/analyze/diff/edits'

/** A list of three rows, and the edits a change to it makes under each way of matching. */
function list() {
  const editor = createEditor()
  const pageId = editor.state.currentPageId
  const { graph } = editor
  const root = graph.createNode('FRAME', pageId, { name: 'List' })
  const rows = ['One', 'Two', 'Three'].map((name) =>
    graph.createNode('RECTANGLE', root.id, { name })
  )
  const snapshot = editor.snapshotPage(pageId)
  const editsOf = (options: TreeComparison) => {
    const start = graphFromPageSnapshot(graph, snapshot) as SceneGraph
    return treeEdits({ graph: start, id: root.id }, { graph, id: root.id }, options)
  }
  const ids = rows.map(({ id }) => id)
  return { graph, root, ids, editsOf }
}

describe('treeEdits', () => {
  test('a rename updates a layer matched by ID, and replaces one matched by path', () => {
    const { graph, root, ids, editsOf } = list()
    graph.updateNode(ids[0], { name: 'First' })
    const update = { kind: 'update', path: '/List/One', id: ids[0] }
    expect(editsOf({ match: 'id' })).toEqual([
      { ...update, removed: ['name="One"'], added: ['name="First"'] }
    ] as ReturnType<typeof editsOf>)
    expect(editsOf({ match: 'path' })).toMatchObject([
      { kind: 'add', path: '/List/First', parentId: root.id, index: 0 },
      { kind: 'remove', path: '/List/One', id: ids[0] }
    ])
  })

  test('bringing the last child first is one move', () => {
    const { graph, root, ids, editsOf } = list()
    graph.reorderChild(ids[2], root.id, 0)
    const move = { kind: 'move', path: '/List/Three', id: ids[2], index: 0 } as const
    expect(editsOf({ match: 'id' })).toEqual([move])
    expect(editsOf({ match: 'path' })).toEqual([move])
  })

  test('a moved layer still lists its own changes', () => {
    const { graph, root, ids, editsOf } = list()
    graph.reorderChild(ids[2], root.id, 0)
    graph.updateNode(ids[2], { opacity: 0.5 })
    expect(editsOf({ match: 'id' })).toMatchObject([
      { kind: 'update', id: ids[2], removed: [], added: ['opacity={0.5}'] },
      { kind: 'move', id: ids[2], index: 0 }
    ])
  })

  test('namesakes meet in order, even beside a name that looks numbered', () => {
    const { graph, root, ids, editsOf } = list()
    const start = createEditor()
    const other = start.graph.createNode('FRAME', start.state.currentPageId, { name: 'List' })
    const names = ['Row', 'Row', 'Row[2]']
    names.forEach((name, at) => graph.updateNode(ids[at], { name }))
    const twins = names.map((name) => start.graph.createNode('RECTANGLE', other.id, { name }))
    start.graph.updateNode(twins[1].id, { opacity: 0.5 })
    const from = { graph, id: root.id }
    const to = { graph: start.graph, id: other.id }
    expect(treeEdits(from, to, { match: 'path' })).toEqual([
      { kind: 'update', path: '/List/Row', id: ids[1], removed: [], added: ['opacity={0.5}'] }
    ])
    expect(editsOf({ match: 'id' })).toHaveLength(3)
  })

  test('layers past the depth limit are not looked at', () => {
    const { graph, root, ids, editsOf } = list()
    graph.updateNode(root.id, { opacity: 0.5 })
    graph.deleteNode(ids[0])
    expect(editsOf({ match: 'id', depth: 0 }).map(({ kind }) => kind)).toEqual(['update'])
    expect(editsOf({ match: 'id', depth: 1 }).map(({ kind }) => kind)).toEqual(['update', 'remove'])
  })
})
