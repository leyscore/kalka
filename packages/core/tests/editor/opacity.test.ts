import { describe, expect, test } from 'bun:test'

import { box, doAndUndo, stage } from '#core-tests/helpers/stage'

import { opacityFromBuffer } from '@kalka/core/editor'

describe('the opacity of the selection', () => {
  const selected = (...opacities: number[]) => {
    const names = opacities.map((_, i) => `Layer ${i}`)
    const { editor, each, select } = stage(
      opacities.map((opacity, i) => box(`Layer ${i}`, { opacity }))
    )
    select(...names)
    return { editor, seen: () => each('opacity', ...names) }
  }

  test.each([
    [0.5, 0.5],
    [0, 0],
    [1.5, 1],
    [-0.3, 0]
  ])('set to %p is %p for every layer, in one step', (value, result) => {
    const { editor, seen } = selected(0.9, 0.8)
    expect(doAndUndo(editor, seen, () => editor.setOpacity(value))).toEqual([result, result])
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })

  test.each([1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'stays as it is, with nothing to undo, when set to %p',
    (value) => {
      const { editor, seen } = selected(1)
      editor.setOpacity(value)
      expect(seen()).toEqual([1])
      expect(editor.undo.canUndo).toBe(false)
    }
  )

  test('has no effect without a selection', () => {
    const { editor, seen } = selected(1)
    editor.clearSelection()
    editor.setOpacity(0.5)
    expect(seen()).toEqual([1])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('typed digit by digit is one step for each time it is typed', () => {
    const { editor, seen } = selected(1)
    editor.setOpacity(0.2, 'first')
    editor.setOpacity(0.28, 'first')
    editor.setOpacity(0.8, 'second')
    const undone = [1, 2].map(() => {
      editor.undoAction()
      return seen()
    })
    expect(undone).toEqual([[0.28], [1]])
    editor.redoAction()
    expect(seen()).toEqual([0.28])
  })
})

test('typed digits are read as tens, then as a percentage', () => {
  const read = { 0: 1, 2: 0.2, 5: 0.5, 9: 0.9, 28: 0.28, 35: 0.35, 100: 1, 150: 1 }
  for (const [typed, opacity] of Object.entries(read)) {
    expect([typed, opacityFromBuffer(typed)]).toEqual([typed, opacity])
  }
  expect(['00', '05'].map(opacityFromBuffer)).toEqual([0, 0.05])
  const unreadable = ['', 'abc', '12x', '5abc', '3.5', '1e2', '-5', ' 5']
  expect(unreadable.map(opacityFromBuffer)).toEqual(unreadable.map(() => 1))
})
