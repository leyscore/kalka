import { afterEach, describe, expect, test } from 'bun:test'

import { grab } from '#vue-tests/shared/input/resizing'
import { setStage, strikeStages, type Stage } from '#vue-tests/shared/input/stage'

import type { ConstraintType } from '@kalka/scene-graph'

import { applyResize } from '#vue/shared/input/resize'

afterEach(strikeStages)

/** Shows the frame twice as wide, without letting go. */
function widen(s: Stage) {
  const drag = grab(s, 'frame', 'e')
  applyResize(drag, drag.start.x + 100, drag.start.y, false, s.editor)
}

describe('in a frame made wider, a layer', () => {
  test.each<[ConstraintType, number, number]>([
    ['MIN', 20, 40],
    ['CENTER', 70, 40],
    ['MAX', 120, 40],
    ['STRETCH', 20, 140],
    ['SCALE', 40, 80]
  ])('constrained by %s goes to %d and is %d wide', (horizontalConstraint, x, width) => {
    const s = setStage({
      frame: [
        'FRAME',
        [0, 0, 100, 100],
        {},
        { box: ['RECTANGLE', [20, 30, 40, 20], { horizontalConstraint }] }
      ]
    })
    widen(s)
    expect(s.layer('box')).toMatchObject({ x, width, y: 30, height: 20 })
  })

  test('is placed by the frame it is in, which its own constraints stretch', () => {
    const s = setStage({
      frame: [
        'FRAME',
        [0, 0, 100, 100],
        {},
        {
          inner: [
            'FRAME',
            [10, 10, 50, 50],
            { horizontalConstraint: 'STRETCH' },
            { box: ['RECTANGLE', [30, 10, 10, 10], { horizontalConstraint: 'MAX' }] }
          ]
        }
      ]
    })
    widen(s)
    expect(s.layer('inner')).toMatchObject({ x: 10, width: 150 })
    expect(s.layer('box')).toMatchObject({ x: 130, width: 10 })
  })

  test('is placed by the frame it is in, which auto layout stretches', () => {
    const s = setStage({
      frame: [
        'FRAME',
        [0, 0, 100, 100],
        { layoutMode: 'HORIZONTAL', primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' },
        {
          inner: [
            'FRAME',
            [0, 0, 100, 100],
            { layoutGrow: 1 },
            { box: ['RECTANGLE', [80, 0, 10, 10], { horizontalConstraint: 'MAX' }] }
          ]
        }
      ]
    })
    widen(s)
    expect(s.layer('inner').width).toBe(200)
    expect(s.layer('box').x).toBe(180)
  })
})
