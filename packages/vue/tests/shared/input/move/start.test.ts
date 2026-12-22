import { afterEach, describe, expect, test } from 'bun:test'

import {
  setStage,
  strikeStages,
  type Point,
  type Sketch,
  type Stage
} from '#vue-tests/shared/input/stage'

import { handleMoveMove, handleMoveUp, MOVE_DRAG_START_THRESHOLD_PX } from '#vue/shared/input/move'
import { createSelectionMoveDrag } from '#vue/shared/input/select/move'

afterEach(strikeStages)

const BOX: Sketch = ['RECTANGLE', [10, 20, 100, 80]]

/** Presses on a layer; the pointer then goes `far` on the screen while it goes `by` on the page. */
function press({ editor, id }: Stage, name: string, copy = false) {
  editor.select([id(name)])
  const drag = createSelectionMoveDrag(0, 0, 0, 0, editor, copy)
  if (drag.type !== 'move') throw new Error(`The press started a ${drag.type}`)
  return {
    drag,
    move: (by: Point, { far = 100, ctrlKey = false } = {}) =>
      handleMoveMove(drag, ...by, far, 0, editor, { ctrlKey }),
    release: () => handleMoveUp(drag, editor)
  }
}

function pixelGrid({ editor }: Stage, on: boolean) {
  editor.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: on }
}

test('a layer moves only once the pointer has gone far enough on the screen', () => {
  for (const [further, place] of [
    [-1, { x: 10, y: 20 }],
    [1, { x: 16, y: 27 }]
  ] as const) {
    const s = setStage({ box: BOX })
    const { drag, move, release } = press(s, 'box')
    move([6, 7], { far: MOVE_DRAG_START_THRESHOLD_PX + further })
    release()
    expect(s.layer('box')).toMatchObject(place)
    expect(drag.dragging).toBe(further > 0)
  }
})

test('a layer ends on whole pixels, unless the grid is off or Control is held', () => {
  for (const [grid, ctrlKey, place] of [
    [true, false, { x: 16, y: 28 }],
    [false, false, { x: 16.25, y: 27.75 }],
    [true, true, { x: 16.25, y: 27.75 }]
  ] as const) {
    const s = setStage({ box: BOX })
    pixelGrid(s, grid)
    const { move, release } = press(s, 'box')
    move([6.25, 7.75], { ctrlKey })
    release()
    expect(s.layer('box')).toMatchObject(place)
    expect(s.editor.state.snapGuides).toEqual([])
  }
})

describe('in a turned frame', () => {
  test.each([
    ['without a grid', false],
    ['while Control is held', true]
  ])('a layer follows the pointer along the axes of the frame, %s', (_, ctrlKey) => {
    const s = setStage({
      frame: [
        'FRAME',
        [200, 150, 300, 300],
        { rotation: 30 },
        { box: ['RECTANGLE', [20, 40, 50, 50]] }
      ]
    })
    if (!ctrlKey) pixelGrid(s, false)
    const { drag, move } = press(s, 'box')
    move([74, 43], { ctrlKey })

    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]
    expect(drag.offset.x).toBeCloseTo(74 * cos + 43 * sin, 3)
    expect(drag.offset.y).toBeCloseTo(43 * cos - 74 * sin, 3)
    expect(s.editor.state.snapGuides).toEqual([])
  })
})

test('over an auto layout frame, the drag keeps how far the layer is shown', () => {
  const s = setStage({
    box: ['RECTANGLE', [10.25, 20.25, 20, 20]],
    row: ['FRAME', [100, 100, 200, 100], { layoutMode: 'HORIZONTAL' }]
  })
  const { drag, move } = press(s, 'box')
  move([140.35, 110.45])
  expect(drag.offset).toEqual({ x: expect.closeTo(140.75), y: expect.closeTo(110.75) })
  expect(s.layer('box')).toMatchObject({ x: 151, y: 131 })
})

test('the copy that a press with Option made is gone if nothing moved', () => {
  const s = setStage({ box: BOX })
  const { release } = press(s, 'box', true)
  expect(s.outline()).toBe('box box')
  release()
  expect(s.editor.graph.getChildren(s.page)).toEqual([s.layer('box')])
  expect([...s.editor.state.selectedIds]).toEqual([s.id('box')])
})
