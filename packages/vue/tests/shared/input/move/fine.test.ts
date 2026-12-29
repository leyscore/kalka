import { afterEach, beforeEach, expect, test } from 'bun:test'

import { setStage, strikeStages, type Point, type Sketch } from '#vue-tests/shared/input/stage'

import type { MoveModifiers } from '#vue/shared/input/move'

const screenRatio = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio')

function setScreenRatio(value: number) {
  Object.defineProperty(globalThis, 'devicePixelRatio', { value, configurable: true })
}

beforeEach(() => setScreenRatio(1))
afterEach(() => {
  strikeStages()
  if (screenRatio) Object.defineProperty(globalThis, 'devicePixelRatio', screenRatio)
  else Reflect.deleteProperty(globalThis, 'devicePixelRatio')
})

const at = (x: number, y: number): Sketch => ['VECTOR', [x, y, 30, 30]]

function expectAt([x, y]: Point, place: Point) {
  expect(x).toBeCloseTo(place[0], 6)
  expect(y).toBeCloseTo(place[1], 6)
}

function stageAt(zoom: number, sketches: Record<string, Sketch>) {
  const stage = setStage(sketches)
  stage.editor.state.zoom = zoom
  return {
    ...stage,
    /** Drags by a distance on the canvas that may be too short to start a drag at zoom 1. */
    dragBy: (names: string | string[], by: Point, keys: MoveModifiers = {}) =>
      stage.drag(names, [0, 0], by, {
        ...keys,
        pressed: (move) => {
          move.dragging = true
        }
      })
  }
}

test.each<[string, number, Point, Point, Point]>([
  ['off the grid moves by a fraction', 18.94, [10.4, 20], [0.3, 0.3], [10.7, 20]],
  ['off the grid upright does so there only', 18.94, [10, 20.4], [0.3, 0.3], [10, 20.7]],
  ['on the grid lands on whole pixels', 18.94, [10, 20], [0.3, 0.6], [10, 21]],
  ['a hair off the grid counts as on it', 18.94, [10.004, 20], [0.3, 0], [10, 20]],
  ['a hair short of the grid counts as on it', 18.94, [9.996, 20], [0.3, 0], [10, 20]],
  ['off the grid lands on it from afar', 1, [10.4, 20], [6.25, 0], [17, 20]],
  ['off the grid lands on it just before the grid shows', 7.9, [10.4, 20], [0.3, 0], [11, 20]],
  ['off the grid moves freely once the grid shows', 8, [10.4, 20], [0.3, 0], [10.7, 20]]
])('a layer %s', (_, zoom, from, by, to) => {
  const { dragBy, spot } = stageAt(zoom, { path: at(...from) })
  dragBy('path', by)
  expectAt(spot('path'), to)
})

test('the grid shows earlier on a denser screen, and so do fine moves', () => {
  setScreenRatio(2)
  const { dragBy, spot } = stageAt(4, { path: at(10.4, 20) })
  dragBy('path', [0.3, 0])
  expectAt(spot('path'), [10.7, 20])
})

test('one undo takes a fine move back', () => {
  const { editor, dragBy, spot } = stageAt(18.94, { path: at(10.4, 20) })
  dragBy('path', [0.3, 0.3])
  expectAt(spot('path'), [10.7, 20])
  editor.undoAction()
  expect(spot('path')).toEqual([10.4, 20])
  expect(editor.undo.canUndo).toBe(false)
})

test('several layers are judged by the box around them', () => {
  const offGrid = stageAt(18.94, { first: at(10.4, 20), second: at(50, 60) })
  offGrid.dragBy(['first', 'second'], [0.3, 0])
  expectAt(offGrid.spot('first'), [10.7, 20])
  expectAt(offGrid.spot('second'), [50.3, 60])

  const onGrid = stageAt(18.94, { first: at(10, 20), second: at(50.4, 60) })
  onGrid.dragBy(['first', 'second'], [0.3, 0])
  expectAt(onGrid.spot('first'), [10, 20])
  expectAt(onGrid.spot('second'), [50.4, 60])
})

test('a layer off the grid still catches on another layer', () => {
  const { dragBy, spot } = stageAt(18.94, {
    path: at(10.4, 20),
    wall: ['RECTANGLE', [10.8, 100, 30, 30]]
  })
  dragBy('path', [0.3, 0])
  expectAt(spot('path'), [10.8, 20])
})

test('Control and Shift do what they did', () => {
  const control = stageAt(18.94, { path: at(10.4, 20) })
  control.dragBy('path', [0.3, 0.3], { ctrlKey: true })
  expectAt(control.spot('path'), [10.7, 20.3])

  const shift = stageAt(18.94, { path: at(10.4, 20.4) })
  shift.dragBy('path', [0.3, 0.2], { shiftKey: true })
  expectAt(shift.spot('path'), [10.7, 20.4])
})
