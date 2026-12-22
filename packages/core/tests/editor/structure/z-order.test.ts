import { describe, expect, test } from 'bun:test'

import { box, doAndUndo, stage } from '#core-tests/helpers/stage'

describe('the order of the layers on a page', () => {
  test.each([
    ['BC', 'bringForward', 'ADBC'],
    ['BC', 'sendBackward', 'BCAD'],
    ['AC', 'bringToFront', 'BDAC'],
    ['BD', 'sendToBack', 'BDAC'],
    ['AC', 'bringForward', 'BADC'],
    ['BD', 'sendBackward', 'BADC']
  ] as const)('with %s of A, B, C and D, %s gives %s', (selection, move, order) => {
    const { editor, select, stack } = stage([...'ABCD'].map((name) => box(name)))
    // Selected top first: the layers keep the order they are drawn in.
    select(...[...selection].reverse())
    const read = () => stack().join('')
    expect(doAndUndo(editor, read, () => editor[move]())).toBe(order)
  })

  test.each([
    ['D', 'bringForward'],
    ['CD', 'bringToFront'],
    ['A', 'sendBackward'],
    ['AB', 'sendToBack']
  ] as const)('%s, already there, has nothing to undo after %s', (selection, move) => {
    const { editor, select, stack } = stage([...'ABCD'].map((name) => box(name)))
    select(...selection)
    editor[move]()
    expect(stack().join('')).toBe('ABCD')
    expect(editor.undo.canUndo).toBe(false)
  })
})
