import { afterEach, describe, expect, test } from 'bun:test'

import type { Tool } from '@kalka/core/editor'

import { handleDrawMove, startShapeDraw } from '#vue/shared/input/draw'
import type { DragState } from '#vue/shared/input/types'

import { setStage, strikeStages, type Point, type Sketch, type Stage } from './stage'

// What Figma desktop 126 makes of the same strokes drawn with a mouse.

afterEach(strikeStages)

/** Draws with a tool from one point to another, or clicks when there is only one. */
function draw({ editor }: Stage, tool: Tool, from: Point, to?: Point, shiftKey = false) {
  const started: DragState[] = []
  editor.setTool(tool)
  startShapeDraw(...from, editor, (drag) => {
    if (drag) started.push(drag)
  })
  const [drag] = started
  if (drag?.type !== 'draw') throw new Error(`${tool} started no drawing`)
  if (to) handleDrawMove(drag, ...to, shiftKey)
  drag.commit()
  const drawn = editor.graph.getNode(drag.nodeId)
  if (!drawn) throw new Error(`${tool} left nothing`)
  return drawn
}

const dot = (x: number, y: number, side = 40, props = {}): Sketch => [
  'RECTANGLE',
  [x, y, side, side],
  props
]

describe('what is drawn goes into', () => {
  test('the frame where the stroke starts, even if it ends outside', () => {
    const stage = setStage({ frame: ['FRAME', [100, 100, 200, 200]] })
    const drawn = draw(stage, 'RECTANGLE', [250, 250], [400, 400])
    expect(drawn.parentId).toBe(stage.id('frame'))
    expect(drawn).toMatchObject({ x: 150, y: 150, width: 150, height: 150 })
  })

  test('the end of an auto layout, wherever the stroke is in it', () => {
    const stage = setStage({
      row: [
        'FRAME',
        [0, 0, 300, 100],
        { layoutMode: 'HORIZONTAL', itemSpacing: 10, paddingLeft: 10, paddingTop: 10 },
        { first: dot(0, 0, 60) }
      ]
    })
    const drawn = draw(stage, 'RECTANGLE', [150, 20], [190, 60])
    expect(stage.layer('row').childIds).toEqual([stage.id('first'), drawn.id])
    expect(drawn).toMatchObject({ x: 80, y: 10 })
  })

  test.each<[string, Sketch]>([
    ['a group', ['GROUP', [0, 0, 200, 200]]],
    ['a locked frame', ['FRAME', [0, 0, 200, 200], { locked: true }]]
  ])('the page rather than %s', (_, under) => {
    const stage = setStage({ under })
    expect(draw(stage, 'RECTANGLE', [50, 50], [80, 80]).parentId).toBe(stage.page)
  })

  test('a turned frame, along its own axes', () => {
    const stage = setStage({ frame: ['FRAME', [0, 0, 200, 200], { rotation: 90 }] })
    const drawn = draw(stage, 'RECTANGLE', [100, 100], [150, 150])
    expect(drawn.parentId).toBe(stage.id('frame'))
    expect(drawn.width).toBeCloseTo(50)
    expect(drawn.height).toBeCloseTo(50)
  })
})

describe('what is drawn around layers', () => {
  test('takes them in when it is a frame, but for locked ones, sections and those that stick out', () => {
    const stage = setStage({
      below: dot(20, 20),
      sticksOut: dot(120, 120, 60),
      above: dot(80, 20),
      locked: dot(60, 20, 40, { locked: true }),
      section: ['SECTION', [20, 80, 30, 30]]
    })
    const before = stage.outline()
    const frame = draw(stage, 'FRAME', [-20, -20], [150, 150])
    expect(stage.outline(frame.id)).toBe('below above')
    expect(stage.outline()).toBe(`sticksOut locked section ${frame.name}(below above)`)
    expect(stage.spot('below')).toEqual([20, 20])

    stage.editor.undoAction()
    expect(stage.outline()).toBe(before)
  })

  test('leaves them alone when it is a rectangle, or a frame made by a click', () => {
    const stage = setStage({ layer: dot(10, 10, 10) })
    draw(stage, 'RECTANGLE', [-20, -20], [150, 150])
    draw(stage, 'FRAME', [0, 0])
    expect(stage.layer('layer').parentId).toBe(stage.page)
  })
})

describe('a line', () => {
  test('goes from the press to the pointer, and has no height', () => {
    const line = draw(setStage(), 'LINE', [60, 80], [300, 160])
    expect(line).toMatchObject({ type: 'LINE', x: 60, y: 80, height: 0 })
    expect(line.width).toBeCloseTo(Math.hypot(240, 80))
    expect(Math.tan((line.rotation * Math.PI) / 180)).toBeCloseTo(80 / 240)
    expect(line.strokes).toMatchObject([{ weight: 1, color: { r: 0, g: 0, b: 0, a: 1 } }])
  })

  test.each<[Point, number]>([
    [[100, 30], 0],
    [[100, 80], 45]
  ])('with Shift, drawn to %p, turns by %d°', (to, rotation) => {
    expect(draw(setStage(), 'LINE', [0, 0], to, true).rotation).toBe(rotation)
  })

  test('is 100 long and level after a click', () => {
    expect(draw(setStage(), 'LINE', [10, 10])).toMatchObject({ width: 100, height: 0, rotation: 0 })
  })
})
