import { afterEach, describe, expect, test } from 'bun:test'

import { panelOf } from '#vue-tests/controls/selection'
import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import type { SceneNode, StrokeCap } from '@kalka/scene-graph'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

import { MIXED } from '#vue/controls/node-props/use'
import {
  createStrokeGeometryActions,
  createStrokeGeometryState,
  DEFAULT_STROKE,
  isStrokeCapValue
} from '#vue/controls/stroke/geometry'

afterEach(strikeStages)

function panel(sketches: Record<string, Sketch>) {
  const s = setStage(sketches)
  const names = Object.keys(sketches)
  const selected = panelOf(s.editor, ...names.map(s.id))
  return {
    editor: s.editor,
    /** Read anew at each call: a graph outside the app tells no panel that it changed. */
    state: () => createStrokeGeometryState(panelOf(s.editor, ...names.map(s.id))),
    actions: createStrokeGeometryActions(s.editor, selected.nodes),
    /** A field of each layer. */
    each: <K extends keyof SceneNode>(field: K) => names.map((name) => s.layer(name)[field])
  }
}

const box = (props: Partial<SceneNode> = {}): Sketch => [
  'RECTANGLE',
  [0, 0, 50, 50],
  { strokes: [{ ...DEFAULT_STROKE }], ...props }
]

/** A line whose two points have ends of their own. */
function path(cap: StrokeCap, ...ends: (StrokeCap | undefined)[]): Sketch {
  const network = parseSVGPath('M0 0H100')
  const vertices = network.vertices.map((vertex, index) => ({
    ...vertex,
    strokeCap: ends.at(index)
  }))
  const props = { strokeCap: cap, vectorNetwork: { ...network, vertices } }
  return ['VECTOR', [0, 0, 100, 0], { strokes: [{ ...DEFAULT_STROKE }], ...props }]
}

describe('the ends and joins of strokes', () => {
  test('can be set once every selected layer has a stroke, and tell where they differ', () => {
    const { state } = panel({ one: box(), other: box({ strokeJoin: 'BEVEL' }) })
    expect(state().advancedActive.value).toBe(true)
    expect([state().cap.value, state().join.value]).toEqual(['NONE', MIXED])
    expect(panel({ one: box(), other: box({ strokes: [] }) }).state().advancedActive.value).toBe(
      false
    )
  })

  test('are set on the layers and on their strokes, one undo at a time', () => {
    const { editor, actions, each } = panel({ one: box(), other: box() })
    actions.setCap('ROUND')
    actions.setJoin('BEVEL')
    expect(each('strokes')).toMatchObject([
      [{ cap: 'ROUND', join: 'BEVEL' }],
      [{ cap: 'ROUND', join: 'BEVEL' }]
    ])
    expect(each('strokeJoin')).toEqual(['BEVEL', 'BEVEL'])
    editor.undoAction()
    expect(each('strokeJoin')).toEqual(['MITER', 'MITER'])
    expect(each('strokeCap')).toEqual(['ROUND', 'ROUND'])
  })

  test('take one miter limit, and one undo gives each layer its own back', () => {
    const { editor, actions, each } = panel({ one: box(), other: box({ strokeMiterLimit: 8 }) })
    actions.updateMiterLimit(12)
    expect(each('strokeMiterLimit')).toEqual([12, 12])
    actions.commitMiterLimit(12)
    editor.undoAction()
    expect(each('strokeMiterLimit')).toEqual([4, 8])
  })
})

describe('the ends of a path whose points have their own', () => {
  test('are mixed only if a point differs from the path', () => {
    const arrow = 'ARROW_EQUILATERAL'
    const capOf = (sketch: Sketch) => panel({ path: sketch }).state().cap.value
    expect(capOf(path('NONE', undefined, arrow))).toBe(MIXED)
    expect(capOf(path(arrow, arrow, arrow))).toBe(arrow)
  })

  test('become the one that is set, until it is undone', () => {
    const { editor, state, actions, each } = panel({ path: path('NONE', undefined, 'ARROW_LINES') })
    const ends = () => each('vectorNetwork')[0]?.vertices.map(({ strokeCap }) => strokeCap)
    actions.setCap('ROUND')
    expect([each('strokeCap'), state().cap.value]).toEqual([['ROUND'], 'ROUND'])
    expect(ends()).toEqual([undefined, undefined])
    editor.undoAction()
    expect(state().cap.value).toBe(MIXED)
    expect(ends()).toEqual([undefined, 'ARROW_LINES'])
  })
})

test('an end is one of those that the picker offers', () => {
  const offered = ['NONE', 'ROUND', 'SQUARE', 'ARROW_LINES', 'ARROW_EQUILATERAL']
  expect(offered.every(isStrokeCapValue)).toBe(true)
  expect(['MITER', ''].some(isStrokeCapValue)).toBe(false)
})
