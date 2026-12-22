import { describe, expect, test } from 'bun:test'

import { box, component, doAndUndo, frame, stage } from '#core-tests/helpers/stage'

describe('guides', () => {
  const drawn = () => {
    const { editor, page, id } = stage([frame('Card'), component('Button'), box('Photo')])
    const owners = { page, card: id('Card') }
    const guides = () =>
      Object.values(owners).map((owner) =>
        editor.graph.getNode(owner)?.guides.map(({ axis, position }) => [axis, position])
      )
    const add = (position: number) => editor.addGuide(page, 'x', position) ?? 'no guide'
    return { editor, id, guides, add, ...owners }
  }

  test('are added, moved, handed to a frame and removed, each a step to undo', () => {
    const { editor, page, card, guides, add } = drawn()
    let guide = ''
    const step = (act: () => unknown) => doAndUndo(editor, guides, act)
    expect(step(() => (guide = add(42)))).toEqual([[['x', 42]], []])
    expect(step(() => editor.moveGuide(page, guide, 84))).toEqual([[['x', 84]], []])
    expect(step(() => editor.transferGuide(guide, { from: page, to: card }, 20))).toEqual([
      [],
      [['x', 20]]
    ])
    expect(step(() => editor.removeGuide(card, guide))).toEqual([[], []])
  })

  test('are kept on pages, frames and main components', () => {
    const { editor, id } = drawn()
    const added = ['Card', 'Button', 'Photo'].map((name) => editor.addGuide(id(name), 'y', 1))
    expect(added.map((guide) => guide !== null)).toEqual([true, true, false])
  })

  test('are left alone by what would not move or find them', () => {
    const { editor, page, card, id, guides, add } = drawn()
    const guide = add(10)
    editor.undo.clear()
    const refused = [
      editor.moveGuide(page, guide, 10),
      editor.moveGuide(page, guide, Number.NaN),
      editor.moveGuide(card, guide, 20),
      editor.removeGuide(card, guide),
      editor.transferGuide(guide, { from: page, to: id('Photo') }, 5),
      editor.transferGuide(guide, { from: card, to: page }, 5)
    ]
    expect(refused).toEqual(refused.map(() => false))
    expect(guides()).toEqual([[['x', 10]], []])
    expect(editor.undo.canUndo).toBe(false)
  })
})
