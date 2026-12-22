import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

afterEach(strikeStages)

// The layer is 300 wide in a frame of 400, so it touches the frame's edges at x 0 and x 100.
test.each([
  ['its right edge falls short', 97, 100],
  ['its right edge goes past', 103, 100],
  ['its left edge falls short', 3, 0]
])('a layer catches on the edge of its frame when %s, as in Figma', (_, shownAt, landsAt) => {
  const stage = setStage({
    frame: ['FRAME', [0, 0, 400, 300], {}, { box: ['RECTANGLE', [100, 100, 300, 40]] }]
  })
  stage.drag('box', [200, 120], [100 + shownAt, 120])
  expect(stage.layer('box').x).toBe(landsAt)
})
