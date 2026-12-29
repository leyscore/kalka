import { afterEach, describe, expect, test } from 'bun:test'

import { grab } from '#vue-tests/shared/input/resizing'
import {
  setStage,
  strikeStages,
  type Point,
  type Sketch,
  type Stage
} from '#vue-tests/shared/input/stage'

import { getAbsolutePositionFull } from '@kalka/scene-graph/coordinate'

import { applyResize, commitResizePreview } from '#vue/shared/input/resize'
import type { DragResize, HandlePosition } from '#vue/shared/input/types'

afterEach(strikeStages)

const frame: Sketch = ['FRAME', [100, 100, 200, 100]]

interface Keys {
  option?: boolean
  shift?: boolean
  control?: boolean
}

/** Moves a pressed handle to `by` from the press, with Option held unless told otherwise. */
function pull({ editor }: Stage, drag: DragResize, [dx, dy]: Point, keys: Keys = {}) {
  const { option = true, shift = false, control = false } = keys
  const { x, y } = drag.start
  applyResize(drag, x + dx, y + dy, shift, editor, control, option)
}

function boxOf(s: Stage, name: string) {
  const { x, y, width, height } = s.layer(name)
  return [x, y, width, height]
}

/** The middle of a layer on the canvas. */
function middle(s: Stage, name: string) {
  const { centerX, centerY } = getAbsolutePositionFull(s.layer(name), s.editor.graph)
  return { x: centerX, y: centerY }
}

function expectNear(actual: number[], expected: number[]) {
  expect(actual).toEqual(expected.map((value) => expect.closeTo(value, 6)))
}

describe('with Option, a dragged handle moves the opposite side as far', () => {
  test.each<[HandlePosition, Point, number[]]>([
    ['e', [20, 0], [80, 100, 240, 100]],
    ['w', [-20, 7], [80, 100, 240, 100]],
    ['n', [7, -10], [100, 90, 200, 120]],
    ['s', [0, -10], [100, 110, 200, 80]],
    ['nw', [-10, -5], [90, 95, 220, 110]],
    ['ne', [10, -5], [90, 95, 220, 110]],
    ['sw', [-10, 5], [90, 95, 220, 110]],
    ['se', [10, 5], [90, 95, 220, 110]]
  ])('%s by %p', (handle, by, expected) => {
    const s = setStage({ frame })
    pull(s, grab(s, 'frame', handle), by)
    expect(boxOf(s, 'frame')).toEqual(expected)
  })

  test.each<[HandlePosition, Point, number[]]>([
    ['se', [20, 0], [80, 90, 240, 120]],
    ['nw', [0, -10], [80, 90, 240, 120]],
    ['e', [20, 0], [80, 90, 240, 120]],
    ['n', [0, -10], [80, 90, 240, 120]],
    ['se', [-150, 0], [150, 125, 100, 50]],
    ['se', [-100, 0], [199, 149.5, 2, 1]]
  ])('and Shift keeps the proportions: %s by %p', (handle, by, expected) => {
    const s = setStage({ frame })
    pull(s, grab(s, 'frame', handle), by, { shift: true })
    expect(boxOf(s, 'frame')).toEqual(expected)
  })

  test('from the next move on, when it is pressed or let go of during the drag', () => {
    const s = setStage({ frame })
    const drag = grab(s, 'frame', 'e')
    pull(s, drag, [20, 0], { option: false })
    expect(boxOf(s, 'frame')).toEqual([100, 100, 220, 100])
    pull(s, drag, [20, 0])
    expect(boxOf(s, 'frame')).toEqual([80, 100, 240, 100])
    pull(s, drag, [20, 0], { option: false })
    expect(boxOf(s, 'frame')).toEqual([100, 100, 220, 100])
  })

  test.each<[HandlePosition, Point, number[]]>([
    ['e', [-150, 0], [150, 100, 100, 100]],
    ['e', [-100, 0], [199.5, 100, 1, 100]],
    ['nw', [130, 80], [170, 120, 60, 60]]
  ])('and turns the box over past its center: %s by %p', (handle, by, expected) => {
    const s = setStage({ frame })
    pull(s, grab(s, 'frame', handle), by)
    expect(boxOf(s, 'frame')).toEqual(expected)
  })
})

describe('the edge dragged with Option', () => {
  const near = (x: number): Sketch => ['RECTANGLE', [x, 100, 50, 50]]

  test('lands on a layer, which the opposite edge mirrors, unless Control is held', () => {
    const s = setStage({ frame, near: near(323) })
    const drag = grab(s, 'frame', 'e')
    pull(s, drag, [20, 0])
    expect(boxOf(s, 'frame')).toEqual([77, 100, 246, 100])
    expect(s.editor.state.snapGuides).toContainEqual(
      expect.objectContaining({ axis: 'x', position: 323 })
    )
    pull(s, drag, [20, 0], { control: true })
    expect(boxOf(s, 'frame')).toEqual([80, 100, 240, 100])
    expect(s.editor.state.snapGuides).toEqual([])
  })

  test('is still the one that lands once past the center', () => {
    const s = setStage({ frame, near: near(97) })
    pull(s, grab(s, 'frame', 'e'), [-150, 0])
    expect(boxOf(s, 'frame')).toEqual([147, 100, 106, 100])
  })

  test('lands on whole pixels', () => {
    const s = setStage({ box: ['RECTANGLE', [10.25, 20, 100, 80]] })
    pull(s, grab(s, 'box', 'e'), [6.3, 0])
    expect(boxOf(s, 'box')).toEqual([3.5, 20, 113.5, 80])
  })

  test('is the one under the pointer in a layer turned upside down or mirrored', () => {
    for (const props of [{ rotation: 180 }, { flipX: true }]) {
      const s = setStage({ box: ['FRAME', [100, 100, 200, 100], props], near: near(27) })
      pull(s, grab(s, 'box', 'e'), [-20, 0])
      expectNear(boxOf(s, 'box'), [77, 100, 246, 100])
      strikeStages()
    }
  })
})

describe('a turned layer grows along its own axes with Option', () => {
  test.each<[number, HandlePosition, Point, number[]]>([
    [90, 'e', [0, 20], [80, 100, 240, 100]],
    [90, 'e', [20, 0], [100, 100, 200, 100]],
    [90, 's', [-10, 0], [100, 90, 200, 120]],
    [180, 'e', [-20, 0], [80, 100, 240, 100]],
    [180, 'nw', [10, 5], [90, 95, 220, 110]],
    [-90, 'se', [5, -10], [90, 95, 220, 110]],
    [30, 'e', [20 * Math.cos(Math.PI / 6), 10], [80, 100, 240, 100]]
  ])('%d°, %s by %p', (rotation, handle, by, expected) => {
    const s = setStage({ box: ['FRAME', [100, 100, 200, 100], { rotation }] })
    const before = middle(s, 'box')
    pull(s, grab(s, 'box', handle), by)
    expectNear(boxOf(s, 'box'), expected)
    expectNear(Object.values(middle(s, 'box')), Object.values(before))
  })

  test('also when the frame it is in is turned', () => {
    const s = setStage({
      page: ['FRAME', [0, 0, 600, 600], { rotation: 90 }, { box: frame }]
    })
    pull(s, grab(s, 'box', 'e'), [0, 20])
    expectNear(boxOf(s, 'box'), [80, 100, 240, 100])
  })
})

describe('a line grows from its middle with Option', () => {
  test.each<[number, HandlePosition, Point]>([
    [0, 'ne', [20, 0]],
    [0, 'nw', [-20, 0]],
    [0, 'e', [20, 0]],
    [90, 'ne', [0, 20]],
    [90, 'nw', [0, -20]],
    [180, 'ne', [-20, 0]],
    [45, 'e', [20 * Math.SQRT1_2, 20 * Math.SQRT1_2]]
  ])('turned %d°, %s by %p', (rotation, handle, by) => {
    // The layer beside it would catch an edge that has a height.
    const s = setStage({
      line: ['LINE', [100, 100, 200, 0], { rotation }],
      beside: ['RECTANGLE', [400, 103, 50, 50]]
    })
    const before = middle(s, 'line')
    pull(s, grab(s, 'line', handle), by)
    expectNear(boxOf(s, 'line').slice(2), [240, 0])
    expectNear(Object.values(middle(s, 'line')), Object.values(before))
  })
})

test('layers inside follow their constraints, and one undo restores the box', () => {
  const s = setStage({
    frame: [
      'FRAME',
      [100, 100, 200, 100],
      {},
      {
        right: ['RECTANGLE', [150, 10, 40, 20], { horizontalConstraint: 'MAX' }],
        wide: ['RECTANGLE', [10, 50, 180, 20], { horizontalConstraint: 'STRETCH' }]
      }
    ]
  })
  const drag = grab(s, 'frame', 'e')
  pull(s, drag, [20, 0])
  commitResizePreview(drag, s.editor)
  expect(boxOf(s, 'frame')).toEqual([80, 100, 240, 100])
  expect(boxOf(s, 'right')).toEqual([190, 10, 40, 20])
  expect(boxOf(s, 'wide')).toEqual([10, 50, 220, 20])

  s.editor.undoAction()
  expect(boxOf(s, 'frame')).toEqual([100, 100, 200, 100])
  expect(boxOf(s, 'right')).toEqual([150, 10, 40, 20])
  expect(boxOf(s, 'wide')).toEqual([10, 50, 180, 20])
  expect(s.editor.undo.canUndo).toBe(false)
})
