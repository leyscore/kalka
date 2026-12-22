import { describe, expect, test } from 'bun:test'

import { box, component, doAndUndo, stage } from '#core-tests/helpers/stage'

import { computeAllLayouts } from '@kalka/core/layout'
import type { SceneNode } from '@kalka/scene-graph'

test('hiding a layer of an instance closes the gap it leaves, now and after the next sync', async () => {
  const slot = (name: string, height: number) => box(name, { width: 300, height })
  const { editor, page, id } = stage([
    component(
      'Panel',
      {
        layoutMode: 'VERTICAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'FIXED',
        width: 300,
        height: 1
      },
      slot('Top', 40),
      slot('Content', 74),
      slot('Bottom', 40)
    )
  ])
  const instance = editor.graph.createInstance(id('Panel'), page)
  if (!instance) throw new Error('The component has no instance')
  computeAllLayouts(editor.graph, page)
  const [, content, bottom] = editor.graph.getChildren(instance.id)
  const seen = () => [instance.id, bottom.id].map((each) => editor.graph.getNode(each))

  expect(seen()).toMatchObject([{ height: 154 }, { y: 114 }])
  editor.toggleNodeVisibility(content.id)
  expect(seen()).toMatchObject([{ height: 80 }, { y: 40 }])
  await Promise.resolve()
  expect(seen()).toMatchObject([{ height: 80 }, { y: 40 }])
})

describe('from the layers panel, undone in one step as in Figma', () => {
  type Drawn = ReturnType<typeof stage>
  test.each<
    [
      string,
      'name' | 'locked' | 'visible',
      SceneNode['name' | 'locked' | 'visible'][],
      (drawn: Drawn) => void
    ]
  >([
    ['a name', 'name', ['New', 'B'], ({ editor, id }) => editor.renameNode(id('A'), 'New')],
    ['a lock', 'locked', [true, false], ({ editor, id }) => editor.toggleNodeLock(id('A'))],
    [
      'hiding one layer',
      'visible',
      [false, true],
      ({ editor, id }) => editor.toggleNodeVisibility(id('A'))
    ],
    ['hiding the selection', 'visible', [false, false], ({ editor }) => editor.toggleVisibility()]
  ])('%s', (_what, field, changed, act) => {
    const drawn = stage([box('A'), box('B')])
    drawn.select('A', 'B')
    const { editor, each } = drawn
    expect(
      doAndUndo(
        editor,
        () => each(field, 'A', 'B'),
        () => act(drawn)
      )
    ).toEqual(changed)
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })
})
