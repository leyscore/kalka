import { describe, expect, test } from 'bun:test'

import { at, box, doAndUndo, frame, oval, stage } from '#core-tests/helpers/stage'

import type { Editor } from '@kalka/core/editor'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'

/** The commands that put the selection in a new layer, with how Figma desktop 126 names it. */
const WRAPS: [type: string, name: string, wrap: (editor: Editor) => unknown][] = [
  ['GROUP', 'Group 1', (editor) => editor.groupSelected()],
  ['FRAME', 'Frame 1', (editor) => editor.frameSelection()],
  ['BOOLEAN_OPERATION', 'Union', (editor) => editor.booleanOperationSelected('UNION')]
]

describe.each(WRAPS)('putting layers in a %s', (type, name, wrap) => {
  test('takes the place of the topmost, around them all, and is undone at once', () => {
    const { editor, select, stack, selected, result, layer } = stage([
      box('A', at(20, 30, 40, 50)),
      box('B'),
      box('C', at(100, 120, 30, 20)),
      box('D')
    ])
    // Selected top first: the order they are drawn in is the one kept.
    select('C', 'A')
    const seen = () => [stack(), new Set(selected())]
    expect(doAndUndo(editor, seen, () => wrap(editor))).toEqual([
      ['B', [name, ['A', 'C']], 'D'],
      new Set([name])
    ])
    expect(result()).toMatchObject({ type, ...at(20, 30, 110, 110) })
    expect(editor.graph.getAbsolutePosition(layer('A').id)).toEqual({ x: 20, y: 30 })
    expect(editor.graph.getAbsolutePosition(layer('C').id)).toEqual({ x: 100, y: 120 })
  })

  test('in a turned frame, follows the axes of the frame and leaves the layers where seen', () => {
    const { editor, select, result, layer } = stage([
      frame(
        'Turned',
        { ...at(100, 200, 300, 300), rotation: 90 },
        box('A', at(10, 20, 30, 30)),
        box('B', at(60, 70, 20, 20))
      )
    ])
    const seen = () =>
      ['A', 'B'].map((each) => {
        const { x, y } = getAxisAlignedWorldBounds(layer(each), editor.graph)
        return [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]
      })
    const before = seen()
    select('A', 'B')
    wrap(editor)
    expect(seen()).toEqual(before)
    const made = result()
    for (const [field, value] of Object.entries(at(10, 20, 70, 70)))
      expect(made[field as 'x']).toBeCloseTo(value, 6)
  })
})

test('a frame around the selection has no fill and does not clip', () => {
  // Recorded in Figma desktop 126.
  const { editor, select, result } = stage([box('A'), oval('B')])
  select('A', 'B')
  editor.frameSelection()
  expect(result()).toMatchObject({ fills: [], clipsContent: false })
})

test('ungrouping puts the layers where the group was', () => {
  const { editor, select, stack } = stage([...'ABCD'].map((name) => box(name)))
  select('A', 'C')
  editor.groupSelected()
  expect(doAndUndo(editor, stack, () => editor.ungroupSelected())).toEqual(['B', 'A', 'C', 'D'])
})

// Recorded in Figma desktop 126: a layer made on the canvas is numbered one past the highest
// number any layer on the page has with its name, whatever that layer is; booleans are not.
describe('the number after the name', () => {
  test('goes up for each kind of layer drawn', () => {
    const { editor, page, stack } = stage([])
    for (const type of ['RECTANGLE', 'RECTANGLE', 'FRAME', 'ELLIPSE', 'SECTION'] as const)
      editor.createShape(type, 0, 0, 10, 10, page)
    expect(stack()).toEqual(['Rectangle 1', 'Rectangle 2', 'Frame 1', 'Ellipse 1', 'Section 1'])
  })

  test('is past the highest there is, even on a layer of another kind inside a frame', () => {
    const { editor, select, result } = stage([
      frame('Other', {}, box('Group 9'), box('Component 4')),
      ...'ABCD'.split('').map((name) => box(name))
    ])
    const made = [
      ['A', 'B', editor.groupSelected] as const,
      ['C', 'D', editor.createComponentFromSelection] as const
    ].map(([first, second, make]) => {
      select(first, second)
      make()
      return result().name
    })
    expect(made).toEqual(['Group 10', 'Component 5'])
  })

  test('is counted on the page the layer goes on, not the one on screen', () => {
    const { editor, page } = stage([box('Rectangle 1')])
    const other = editor.graph.addPage('Other')
    const holder = editor.graph.createNode('FRAME', other.id, { name: 'Holder' })
    const names = [holder.id, page].map((parentId) => {
      const id = editor.createShape('RECTANGLE', 0, 0, 10, 10, parentId)
      return editor.graph.getNode(id)?.name
    })
    expect(names).toEqual(['Rectangle 1', 'Rectangle 2'])
  })
})
