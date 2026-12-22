import { expect, test } from 'bun:test'

import { writtenHistory } from './history'

test('the steps to undo and redo can be looked at, the next one first', () => {
  const { undo, push, written } = writtenHistory()
  const [first, second] = push('First', 'Second')
  const next = (peek: (depth?: number) => unknown) => [peek(), peek(1), peek(2)]
  const undoable = () => next((depth) => undo.peekUndo(depth))
  const redoable = () => next((depth) => undo.peekRedo(depth))

  expect(undoable()).toEqual([second, first, undefined])
  expect(written).toEqual([])
  undo.undo()
  expect(undoable()).toEqual([first, undefined, undefined])
  undo.undo()
  expect(redoable()).toEqual([first, second, undefined])
  undo.redo()
  expect(redoable()).toEqual([second, undefined, undefined])
})

test('a step is applied, undone, or out of the history once an edit replaced it', () => {
  const { undo, push } = writtenHistory()
  const [first, second] = push('First', 'Second')
  undo.undo()
  expect([first, second].map((step) => undo.stateOf(step))).toEqual(['applied', 'undone'])
  push('Third')
  expect([first, second].map((step) => undo.stateOf(step))).toEqual(['applied', null])
})
