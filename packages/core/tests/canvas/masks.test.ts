import { expect, test } from 'bun:test'

import {
  BLUE,
  GREEN,
  INK,
  RED,
  solid,
  withStage,
  type Stage
} from '#core-tests/helpers/canvas/stage'

import type { SceneNode } from '@kalka/scene-graph'

const box = (x: number, y: number, width: number, height: number): Partial<SceneNode> => ({
  x,
  y,
  width,
  height
})

function frameOn(stage: Stage): string {
  return stage.add('FRAME', { ...box(0, 0, 100, 100), fills: [] }).id
}

test('a mask shows the layers over it only where it is, and leaves those under it alone', async () => {
  await withStage((stage) => {
    const frame = frameOn(stage)
    stage.add('RECTANGLE', { ...box(0, 0, 100, 20), fills: [solid(GREEN)] }, frame)
    stage.add('RECTANGLE', { ...box(0, 0, 40, 100), isMask: true, fills: [solid(INK)] }, frame)
    stage.add('RECTANGLE', { ...box(0, 0, 100, 100), fills: [solid(RED)] }, frame)
    const drawing = stage.draw()
    expect(drawing.at(20, 50)).toEqual([255, 0, 0, 255])
    expect(drawing.at(70, 10)).toEqual([0, 255, 0, 255])
    expect(drawing.alpha(70, 50)).toBe(0)
  })
})

test('masks in a row mask together, until the next one starts over', async () => {
  await withStage((stage) => {
    const frame = frameOn(stage)
    const mask = { isMask: true, fills: [solid(INK)] }
    stage.add('RECTANGLE', { ...box(0, 0, 20, 50), ...mask }, frame)
    stage.add('RECTANGLE', { ...box(40, 0, 20, 50), ...mask }, frame)
    stage.add('RECTANGLE', { ...box(0, 0, 100, 100), fills: [solid(RED)] }, frame)
    stage.add('RECTANGLE', { ...box(0, 50, 100, 20), ...mask }, frame)
    stage.add('RECTANGLE', { ...box(0, 0, 100, 100), fills: [solid(BLUE)] }, frame)
    const drawing = stage.draw()
    expect(drawing.at(10, 20)).toEqual([255, 0, 0, 255])
    expect(drawing.at(50, 20)).toEqual([255, 0, 0, 255])
    expect(drawing.alpha(30, 20)).toBe(0)
    expect(drawing.at(30, 60)).toEqual([0, 0, 255, 255])
    expect(drawing.alpha(30, 90)).toBe(0)
  })
})

test('a luminance mask hides what is under its dark parts', async () => {
  await withStage((stage) => {
    const frame = frameOn(stage)
    const mask = { isMask: true, maskType: 'LUMINANCE' as const }
    const white = { r: 1, g: 1, b: 1, a: 1 }
    stage.add('RECTANGLE', { ...box(0, 0, 50, 100), ...mask, fills: [solid(white)] }, frame)
    stage.add('RECTANGLE', { ...box(50, 0, 50, 100), ...mask, fills: [solid(INK)] }, frame)
    stage.add('RECTANGLE', { ...box(0, 0, 100, 100), fills: [solid(RED)] }, frame)
    const drawing = stage.draw()
    expect(drawing.at(25, 50)).toEqual([255, 0, 0, 255])
    expect(drawing.alpha(75, 50)).toBe(0)
  })
})

test('a mask is not drawn itself', async () => {
  await withStage((stage) => {
    stage.add('RECTANGLE', { ...box(0, 0, 50, 50), isMask: true, fills: [solid(INK)] })
    expect(stage.draw().inkBox(1)).toEqual([])
  })
})
