import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import type { SceneNode } from '@kalka/scene-graph'

import { axisSizing, axisSizingChanges, sizingChoices } from '#vue/controls/layout/sizing'

afterEach(strikeStages)

/** What the panel says of a frame in a parent laid out this way. */
function sizing(layoutMode: SceneNode['layoutMode'], props: Partial<SceneNode> = {}) {
  const s = setStage({
    parent: [
      'FRAME',
      [0, 0, 300, 200],
      { layoutMode },
      { frame: ['FRAME', [0, 0, 100, 100], props] }
    ]
  })
  const subject = [s.editor.graph, s.layer('frame')] as const
  return {
    choices: sizingChoices(...subject),
    now: [axisSizing(...subject, 'width'), axisSizing(...subject, 'height')],
    set: (axis: 'width' | 'height', to: 'FIXED' | 'HUG' | 'FILL') =>
      axisSizingChanges(...subject, axis, to)
  }
}

test('a frame can fill a parent with auto layout, and hug with auto layout of its own', () => {
  expect(sizing('NONE').choices).toEqual(['FIXED'])
  expect(sizing('HORIZONTAL').choices).toEqual(['FIXED', 'FILL'])
  expect(sizing('HORIZONTAL', { layoutMode: 'VERTICAL' }).choices).toEqual(['FIXED', 'HUG', 'FILL'])
})

describe('a frame that fills its parent', () => {
  test('grows along it and stretches across it', () => {
    const { set } = sizing('HORIZONTAL')
    expect(set('width', 'FILL')).toEqual({ layoutGrow: 1 })
    expect(set('height', 'FILL')).toEqual({ layoutAlignSelf: 'STRETCH' })
  })

  test('grows to the width of a grid cell and stretches to its height', () => {
    const { now, set } = sizing('GRID', { layoutAlignSelf: 'STRETCH' })
    expect(now).toEqual(['FIXED', 'FILL'])
    expect(set('width', 'FILL')).toEqual({ layoutGrow: 1 })
  })

  test('stops filling it once it hugs', () => {
    const { set } = sizing('VERTICAL', { layoutMode: 'HORIZONTAL', layoutAlignSelf: 'STRETCH' })
    expect(set('width', 'HUG')).toEqual({ layoutAlignSelf: 'AUTO', primaryAxisSizing: 'HUG' })
  })
})

test('fixing one side leaves how the other is sized', () => {
  const { now, set } = sizing('HORIZONTAL', {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    layoutGrow: 1
  })
  expect(now).toEqual(['FILL', 'HUG'])
  expect(set('width', 'FIXED')).toEqual({ layoutGrow: 0 })
  expect(set('height', 'FIXED')).toEqual({ primaryAxisSizing: 'FIXED' })
})
