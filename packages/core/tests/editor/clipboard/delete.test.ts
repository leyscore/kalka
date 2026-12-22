import { describe, expect, test } from 'bun:test'

import { box, frame, stage } from '#core-tests/helpers/stage'

import { computeAllLayouts } from '@kalka/core/layout'

describe('deleting', () => {
  test('gives the room to the layers left in an auto layout frame', () => {
    const row = { width: 300, height: 40 }
    const { editor, page, select, layer } = stage([
      frame(
        'Column',
        {
          layoutMode: 'VERTICAL',
          primaryAxisSizing: 'FIXED',
          counterAxisSizing: 'FIXED',
          width: 300,
          height: 300
        },
        box('Header', row),
        box('Body', { width: 300, height: 100, layoutGrow: 1 }),
        box('Tabs', row),
        box('Footer', row)
      )
    ])
    computeAllLayouts(editor.graph, page)
    expect([layer('Body').height, layer('Tabs').y]).toEqual([180, 220])
    select('Footer')
    editor.deleteSelected()
    expect([layer('Body').height, layer('Tabs').y]).toEqual([220, 260])
  })

  test.each(['B D', 'D B', 'A C D', 'B C', 'Inner Card', 'Card Inner'])(
    '%s, undo puts each back between the same layers',
    (names) => {
      const { editor, select, stack } = stage([
        box('A'),
        box('B'),
        frame('Card', {}, box('Before'), box('Inner'), box('After')),
        box('C'),
        box('D')
      ])
      const before = stack()
      select(...names.split(' '))
      editor.deleteSelected()
      expect(stack()).toHaveLength(names.includes('Card') ? 4 : 5 - names.split(' ').length)
      editor.undoAction()
      expect(stack()).toEqual(before)
    }
  )

  test('does nothing to a page or the document, and is no step', () => {
    const { editor, page, stack } = stage([box('A')])
    for (const id of [editor.graph.rootId, page]) {
      editor.select([id])
      editor.deleteSelected()
    }
    expect(stack()).toEqual(['A'])
    expect(editor.graph.getPages().map(({ id }) => id)).toEqual([page])
    expect(editor.undo.canUndo).toBe(false)
  })
})
