import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import type { ConstraintType } from '@kalka/scene-graph'
import { constraintPins, isConstraintEligible, toggleConstraintPin } from '@kalka/vue'

afterEach(strikeStages)

test('constraints are for the layers of a frame that its layout does not place', () => {
  const s = setStage({
    alone: ['RECTANGLE', [0, 0, 50, 50]],
    frame: [
      'FRAME',
      [0, 0, 100, 100],
      {},
      { box: ['RECTANGLE', [0, 0, 50, 50]], group: ['GROUP', [0, 0, 50, 50]] }
    ]
  })
  const { graph } = s.editor
  const eligible = () =>
    ['alone', 'box', 'group'].filter((name) => isConstraintEligible(graph, s.layer(name)))
  expect(eligible()).toEqual(['box'])
  graph.updateNode(s.id('frame'), { layoutMode: 'HORIZONTAL' })
  expect(eligible()).toEqual([])
  graph.updateNode(s.id('box'), { layoutPositioning: 'ABSOLUTE' })
  expect(eligible()).toEqual(['box'])
})

test('a pinned edge pressed again is let go; with Shift, edges add up', () => {
  expect(constraintPins('STRETCH')).toMatchObject({ leading: true, trailing: true })
  const pressLeading: [ConstraintType, boolean, ConstraintType][] = [
    ['MAX', false, 'MIN'],
    ['MAX', true, 'STRETCH'],
    ['STRETCH', true, 'MAX'],
    ['MIN', true, 'CENTER']
  ]
  for (const [before, adds, after] of pressLeading)
    expect(toggleConstraintPin(before, 'leading', adds)).toBe(after)
})
