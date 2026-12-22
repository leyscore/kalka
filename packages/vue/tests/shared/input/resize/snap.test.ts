import { afterEach, describe, expect, test } from 'bun:test'

import { grab, release } from '#vue-tests/shared/input/resizing'
import {
  setStage,
  strikeStages,
  type Point,
  type Sketch,
  type Stage
} from '#vue-tests/shared/input/stage'

import type { SceneNode } from '@kalka/scene-graph'

import type { HandlePosition } from '#vue/shared/input/types'

afterEach(strikeStages)

const box: Sketch = ['RECTANGLE', [10.25, 20.25, 100, 80]]

/** Which of the preferences are on: to layers, and to the pixel grid. */
function snapTo({ editor }: Stage, ...on: ('objects' | 'pixelGrid')[]) {
  editor.state.snappingPreferences = {
    geometry: true,
    objects: on.includes('objects'),
    pixelGrid: on.includes('pixelGrid')
  }
}

describe('the edges a resize moves', () => {
  test.each([
    ['land on whole pixels', 'se', [6.3, 7.4], { width: 106.75, height: 87.75 }],
    ['leave the opposite ones where they were', 'w', [4.3, 0], { x: 15, width: 95.25 }]
  ] satisfies [string, HandlePosition, Point, Partial<SceneNode>][])(
    '%s',
    (_, handle, by, expected) => {
      const s = setStage({ box })
      snapTo(s, 'pixelGrid')
      release(s, grab(s, 'box', handle), by)
      expect(s.layer('box')).toMatchObject(expected)
    }
  )

  // Figma desktop 126 does so at any zoom.
  test('land on whole pixels however close the view is', () => {
    const s = setStage({ box })
    snapTo(s, 'pixelGrid')
    s.editor.state.zoom = 16
    release(s, grab(s, 'box'), [0.4, 0.4])
    expect(s.layer('box')).toMatchObject({ width: 100.75, height: 80.75 })
  })

  test('stay between pixels without the grid, or while Control is held', () => {
    for (const control of [false, true]) {
      const s = setStage({ box })
      if (control) snapTo(s, 'objects', 'pixelGrid')
      else snapTo(s)
      release(s, grab(s, 'box'), [6.3, 7.4], control)
      expect(s.layer('box')).toMatchObject({ width: 106.3, height: 87.4 })
      expect(s.editor.state.snapGuides).toEqual([])
    }
  })

  test('land on a layer nearby rather than on a pixel', () => {
    const s = setStage({ box, near: ['RECTANGLE', [150.4, 0, 50, 50]] })
    release(s, grab(s, 'box', 'e'), [37.75, 0])
    expect(s.layer('box').width).toBe(140.15)
  })

  test('land on nothing when the layer is turned', () => {
    const [type, place] = box
    const s = setStage({
      box: [type, place, { rotation: 30 }],
      near: ['RECTANGLE', [150, 0, 50, 50]]
    })
    release(s, grab(s, 'box', 'e'), [37.75, 0])
    expect(s.layer('box').width).toBeCloseTo(137.75)
    expect(s.editor.state.snapGuides).toEqual([])
  })
})
