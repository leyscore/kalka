import { afterEach, describe, expect, test } from 'bun:test'

import { panelOf } from '#vue-tests/controls/selection'
import { setStage, strikeStages } from '#vue-tests/shared/input/stage'
import { ref } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import { createAppearanceActions } from '#vue/controls/appearance/actions'
import { createAppearanceState } from '#vue/controls/appearance/state'

afterEach(strikeStages)

const CORNERS = [
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius'
] as const

/** The same for each corner, except those named. */
const corners = <T>(all: T, others: Partial<Record<(typeof CORNERS)[number], T>> = {}) => ({
  ...Object.fromEntries(CORNERS.map((corner) => [corner, all])),
  ...others
})

/** The panel of selected boxes with these fields. */
function panel(...boxes: Partial<SceneNode>[]) {
  const named = boxes.map((props, index) => [`box ${index}`, props] as const)
  const s = setStage(
    Object.fromEntries(named.map(([name, props]) => [name, ['RECTANGLE', [0, 0, 50, 50], props]]))
  )
  const names = named.map(([name]) => name)
  const options = {
    ...panelOf(s.editor, ...names.map(s.id)),
    expandedCornerNodeId: ref<string | null>(null)
  }
  return {
    editor: s.editor,
    state: createAppearanceState(options),
    actions: createAppearanceActions(options),
    boxes: () => names.map(s.layer)
  }
}

describe('the four corners of a box', () => {
  test.each<[string, boolean, Partial<SceneNode>[]]>([
    ['they are the same', false, [{}]],
    ['the layer says each has its own', true, [{ independentCorners: true }]],
    ['they differ, whatever the layer says', true, [{ topLeftRadius: 4, topRightRadius: 12 }]],
    [
      'one variable sets them all',
      false,
      [{ independentCorners: true, boundVariables: corners('radius') }]
    ],
    [
      'one has another variable',
      true,
      [{ independentCorners: true, boundVariables: corners('radius', { topRightRadius: 'other' }) }]
    ],
    ['several layers are selected', false, [{ independentCorners: true }, {}]]
  ])('when %s, have fields of their own: %p', (_, shown, boxes) => {
    expect(panel(...boxes).state.showIndependentCorners.value).toBe(shown)
  })

  const bound = {
    independentCorners: true,
    ...corners(12),
    cornerRadius: 0,
    boundVariables: corners('radius')
  }

  test('in one field, show the radius and the variable they share', () => {
    const { state } = panel(bound)
    expect(state.cornerRadiusValue.value).toBe(12)
    expect(state.cornerRadiusBindingPaths.value).toEqual([...CORNERS])
  })

  test('are shown apart and together again without a change to the layer', () => {
    const { editor, state, actions, boxes } = panel(bound)
    for (const shown of [true, false]) {
      actions.toggleIndependentCorners()
      expect(state.showIndependentCorners.value).toBe(shown)
      expect(boxes()).toMatchObject([{ boundVariables: corners('radius') }])
    }
    expect(editor.undo.canUndo).toBe(false)
  })

  test('change one at a time, and back', () => {
    const { editor, actions, boxes } = panel({ independentCorners: true, topLeftRadius: 8 })
    actions.updateCornerProp('topLeftRadius', 20)
    actions.commitCornerProp('topLeftRadius', 20, 8)
    expect(boxes()).toMatchObject([{ topLeftRadius: 20 }])
    editor.undoAction()
    expect(boxes()).toMatchObject([{ topLeftRadius: 8 }])
  })
})

describe('the smoothing of corners', () => {
  test('is shown as a whole percentage', () => {
    expect(panel({ cornerSmoothing: 0.735 }).state.cornerSmoothingPercent.value).toBe(74)
  })

  test('stops at all of it, and one undo gives each layer its own back', () => {
    const { editor, actions, boxes } = panel({ cornerSmoothing: 0.2 }, { cornerSmoothing: 0.8 })
    const smoothing = () => boxes().map((box) => box.cornerSmoothing)
    actions.updateCornerProp('cornerSmoothing', 1.4)
    expect(smoothing()).toEqual([1, 1])
    actions.commitCornerProp('cornerSmoothing', 1, 0)
    editor.undoAction()
    expect(smoothing()).toEqual([0.2, 0.8])
  })
})
