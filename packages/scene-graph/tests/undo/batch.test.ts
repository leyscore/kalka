import { describe, expect, test } from 'bun:test'

import { writtenHistory } from './history'

test('dropping open batches leaves the history as it was, and runs none of their steps', () => {
  let notices = 0
  const { undo, written, push } = writtenHistory({ onChange: () => notices++ })
  push('First', 'Second')
  undo.undo()
  written.length = 0
  const before = notices

  undo.beginBatch('Outer')
  push('Pending')
  undo.beginBatch('Inner')
  push('Pending too')
  undo.discardBatches()
  expect(undo).toMatchObject({ isBatching: false, undoLabel: 'First', redoLabel: 'Second' })
  expect(written).toEqual([])
  expect([before, notices]).toEqual([3, 3])

  // There is no batch left to end.
  undo.commitBatch()
  expect(undo.redo()).toBe('Second')
})

// A color picker keeps its changes in one batch until it is left alone for a moment.
describe('while a picker holds a batch open', () => {
  test('undo ends the batch and undoes it, rather than the step before', () => {
    const { undo, written, push, settle } = writtenHistory()
    push('Earlier')
    undo.beginBatch('Change fill')
    push('Picker')
    const stop = settle()

    expect(undo.undo()).toBe('Change fill')
    expect(written).toEqual(['undo Picker'])
    stop()
    expect(undo.undo()).toBe('Earlier')
  })

  test('its first change can be undone, once something is there to end the batch', () => {
    const { undo, push, settle } = writtenHistory()
    undo.beginBatch('Change fill')
    push('Picker')
    expect(undo.canUndo).toBe(false)
    settle()
    expect(undo.canUndo).toBe(true)
    expect(undo.undo()).toBe('Change fill')
  })

  test('the edit of an agent is a step of its own, between the changes before and after', () => {
    const { undo, push, step, settle } = writtenHistory()
    undo.beginBatch('Change fill')
    push('Picker')
    settle(() => undo.beginBatch('Change fill'))
    undo.pushStep(step('Agent'))
    push('Picker again')

    expect([undo.undo(), undo.undo(), undo.undo()]).toEqual(['Change fill', 'Agent', 'Change fill'])
    expect(undo.canUndo).toBe(false)
  })
})
