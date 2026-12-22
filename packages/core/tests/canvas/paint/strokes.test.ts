import { describe, expect, test } from 'bun:test'

import { BLUE, INK, line, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

import { evenDashes } from '#core/canvas/paint/strokes'

describe('dashes', () => {
  test('an odd pattern runs twice, so every dash has its gap', () => {
    expect(evenDashes()).toEqual([])
    expect(evenDashes([])).toEqual([])
    expect(evenDashes([8, 4])).toEqual([8, 4])
    expect(evenDashes([8])).toEqual([8, 8])
    expect(evenDashes([8, 4, 2])).toEqual([8, 4, 2, 8, 4, 2])
  })

  test('a single number draws dashes and gaps of that length', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 4, { dashPattern: [10] })]
      stage.add('RECTANGLE', { x: 10, y: 50, width: 80, height: 40, fills: [], strokes })
      const drawing = stage.draw()
      expect([15, 35, 55].map((x) => drawing.alpha(x, 50))).toEqual([255, 255, 255])
      expect([25, 45, 65].map((x) => drawing.alpha(x, 50))).toEqual([0, 0, 0])
    })
  })

  test('end with their stroke: a section drawn next is not dashed', async () => {
    await withStage((stage) => {
      const box = { x: 10, width: 80, height: 20 }
      stage.add('RECTANGLE', { ...box, y: 10, strokes: [line(RED, 4, { dashPattern: [10] })] })
      stage.add('SECTION', { ...box, y: 50, fills: [], strokes: [line(BLUE, 4)] })
      const drawing = stage.draw()
      const along = (y: number) =>
        Array.from({ length: 70 }, (_, x) => drawing.alpha(x + 15, y) > 128)
      expect(along(10)).toContain(false)
      expect(along(50)).not.toContain(false)
    })
  })
})

describe('alignment', () => {
  test.each([
    ['INSIDE', [30, 30, 70, 70]],
    ['CENTER', [25, 25, 75, 75]],
    ['OUTSIDE', [20, 20, 80, 80]]
  ] as const)('an %s stroke reaches as far as it should', async (align, box) => {
    await withStage((stage) => {
      const strokes = [line(INK, 10, { align })]
      stage.add('RECTANGLE', { x: 30, y: 30, width: 40, height: 40, fills: [], strokes })
      const drawing = stage.draw()
      expect(drawing.inkBox()).toEqual([...box])
      expect(drawing.alpha(50, 50)).toBe(0)
    })
  })
})

describe('arrow heads', () => {
  const arrow = { x: 10, y: 50, width: 70, height: 0 }

  test('a triangle is filled from its tip back, in the color of the stroke', async () => {
    await withStage((stage) => {
      const strokes = [line(RED, 4, { cap: 'ARROW_EQUILATERAL' })]
      stage.add('LINE', { ...arrow, strokes })
      const drawing = stage.draw()
      // Four times the weight is half the base; the head is the square root of three as long.
      const [, top, right, bottom] = drawing.inkBox()
      expect(right).toBe(80)
      expect([top, bottom]).toEqual([42, 58])
      expect(drawing.at(70, 53)).toEqual([255, 0, 0, 255])
      expect(drawing.alpha(60, 45)).toBe(0)
    })
  })

  test('lines are two open wings, solid on a dashed shaft', async () => {
    await withStage((stage) => {
      const strokes = [line(INK, 4, { cap: 'ARROW_LINES', dashPattern: [2, 60] })]
      stage.add('LINE', { ...arrow, strokes })
      const drawing = stage.draw()
      expect(drawing.alpha(73, 46)).toBe(255)
      expect(drawing.alpha(73, 54)).toBe(255)
      expect(drawing.alpha(68, 50)).toBe(0)
    })
  })

  test('other caps have no head', async () => {
    await withStage((stage) => {
      stage.add('LINE', { ...arrow, strokes: [line(INK, 4, { cap: 'NONE' })] })
      expect(stage.draw().inkBox()).toEqual([10, 48, 80, 52])
    })
  })
})

test('a turned layer is mirrored as it stands on the page', async () => {
  await withStage((stage) => {
    const turned = { x: 20, y: 30, width: 60, height: 40, rotation: 90, flipX: true }
    const frame = stage.add('FRAME', { ...turned, fills: [solid(INK)] })
    // Turning takes the top left corner to the top right; mirroring brings it back.
    stage.add('RECTANGLE', { width: 10, height: 10, fills: [solid(RED)] }, frame.id)
    const drawing = stage.draw()
    expect(drawing.inkBox()).toEqual([30, 20, 70, 80])
    expect(drawing.at(35, 25)).toEqual([255, 0, 0, 255])
    expect(drawing.count(([r]) => r === 255)).toBe(100)
  })
})
