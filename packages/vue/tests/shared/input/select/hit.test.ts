import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import { resolveHit } from '#vue/shared/input/select/hit'

afterEach(strikeStages)

// The canvas draws the names of frames first, then those of sections, then those of components.
test.each([
  [['frame'], 'frame'],
  [['frame', 'section'], 'section'],
  [['frame', 'section', 'component'], 'component']
])('where the names of %p overlap, a press picks the one in front: %s', (named, front) => {
  const stage = setStage({
    frame: ['FRAME', [0, 0, 100, 100]],
    section: ['SECTION', [0, 0, 100, 100]],
    component: ['COMPONENT', [0, 0, 100, 100]]
  })
  const nameOf = (name: string) => () => (named.includes(name) ? stage.layer(name) : null)
  const hit = resolveHit(0, 0, stage.editor, {
    hitTestInScope: () => null,
    isInsideContainerBounds: () => false,
    hitTestFrameTitle: nameOf('frame'),
    hitTestSectionTitle: nameOf('section'),
    hitTestComponentLabel: nameOf('component')
  })
  expect(hit?.name).toBe(front)
})
