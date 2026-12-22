import { afterEach, describe, expect, jest, test } from 'bun:test'

import { at, box, doAndUndo, stage } from '#core-tests/helpers/stage'

afterEach(() => {
  jest.useRealTimers()
})

describe('nudging with the arrow keys', () => {
  const two = (look = {}) => {
    const drawn = stage([box('A', { ...at(100, 200), ...look }), box('B', at(300, 400))])
    const { editor, layer, select } = drawn
    select('A')
    const press = (...moves: [number, number][]) => {
      for (const [dx, dy] of moves) editor.nudgeSelected(dx, dy)
    }
    const places = () => ['A', 'B'].map((name) => [layer(name).x, layer(name).y])
    return { ...drawn, press, places }
  }

  test('moves the selection at each press, and undoes the run as one', () => {
    const { editor, press, places } = two()
    press([1, 0])
    expect(places()[0]).toEqual([101, 200])
    press([0, -1], [10, 10])
    editor.flushNudge()
    expect(places()).toEqual([
      [111, 209],
      [300, 400]
    ])
    editor.undoAction()
    expect(places()[0]).toEqual([100, 200])
    expect(editor.undo.canUndo).toBe(false)
    editor.redoAction()
    expect(places()[0]).toEqual([111, 209])
  })

  test('undoes the run right after it, before its pause ends', () => {
    const { editor, press, places } = two()
    press([10, 0], [10, 0])
    editor.undoAction()
    expect(places()[0]).toEqual([100, 200])
    editor.redoAction()
    expect(places()[0]).toEqual([120, 200])
  })

  test('starts another run after a pause', () => {
    jest.useFakeTimers()
    const { editor, press, places } = two()
    press([5, 0])
    jest.advanceTimersByTime(200)
    press([5, 0])
    jest.advanceTimersByTime(400)
    press([0, 5])
    jest.advanceTimersByTime(400)
    editor.undoAction()
    expect(places()[0]).toEqual([110, 200])
    editor.undoAction()
    expect(places()[0]).toEqual([100, 200])
  })

  test('moves several layers in one step', () => {
    const { editor, press, places, select } = two()
    select('A', 'B')
    const moved = doAndUndo(editor, places, () => {
      press([-5, 3])
      editor.flushNudge()
    })
    expect(moved).toEqual([
      [95, 203],
      [295, 403]
    ])
  })

  test('a layer selected during a run is undone with the rest of it', () => {
    const { editor, press, places, select } = two()
    const before = places()
    press([1, 0])
    select('B')
    press([0, 1])
    editor.flushNudge()
    expect(places()).toEqual([
      [101, 200],
      [300, 401]
    ])
    editor.undoAction()
    expect(places()).toEqual(before)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('leaves alone a locked layer, and the page when nothing is selected', () => {
    for (const { editor, press, places, select } of [two({ locked: true }), two()]) {
      if (!editor.graph.getChildren(editor.state.currentPageId)[0].locked) select()
      const before = places()
      press([10, 10])
      editor.flushNudge()
      expect(places()).toEqual(before)
      expect(editor.undo.canUndo).toBe(false)
    }
  })
})
