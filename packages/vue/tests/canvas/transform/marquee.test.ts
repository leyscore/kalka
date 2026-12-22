import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages, type Point, type Stage } from '#vue-tests/shared/input/stage'

import { handleMarqueeMove } from '#vue/canvas/transform/marquee'

afterEach(strikeStages)

// The frame is 200×100 and turned by a quarter around its middle, so the canvas shows it from
// x 50 to 150 and from y −50 to 150. The dot, near its right end, shows near the bottom.
const turned = () =>
  setStage({
    frame: ['FRAME', [0, 0, 200, 100], { rotation: 90 }, { dot: ['RECTANGLE', [150, 40, 30, 20]] }]
  })

/** Names of the layers a marquee between two corners selects, on the page or inside a layer. */
function caught({ editor, id }: Stage, from: Point, to: Point, inside?: string) {
  editor.clearSelection()
  const [x, y] = from
  const containerId = inside && id(inside)
  handleMarqueeMove(editor, { type: 'marquee', start: { x, y }, containerId }, ...to)
  return editor.getSelectedNodes().map(({ name }) => name)
}

test('a frame has to be inside the marquee as it shows, not as it was before it turned', () => {
  const stage = turned()
  expect(caught(stage, [-10, -10], [210, 110])).toEqual([])
  expect(caught(stage, [40, -60], [160, 160])).toEqual(['frame'])
})

test('in a turned frame, the marquee takes the layers it touches where they show', () => {
  const stage = turned()
  expect(caught(stage, [60, 90], [140, 140], 'frame')).toEqual(['dot'])
  expect(caught(stage, [60, -40], [140, 0], 'frame')).toEqual([])
})
