import { expect, test } from 'bun:test'

import { BLUE, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

import type { Fill } from '@kalka/scene-graph'

test('a pattern tiles the layer it names, with its gaps', async () => {
  await withStage((stage) => {
    const { graph } = stage
    const tile = { x: 200, width: 10, height: 10, fills: [solid(RED)] }
    const source = stage.add('RECTANGLE', tile)
    graph.setNodeFieldsRaw(source.id, { source: { ...source.source, id: '12:34' } })
    const pattern: Fill = {
      ...solid(BLUE),
      type: 'PATTERN',
      sourceNodeId: '12:34',
      patternSpacing: { x: 1, y: 1 }
    }
    stage.add('RECTANGLE', { width: 100, height: 100, fills: [pattern] })
    const drawing = stage.draw()
    const red = drawing.count(([r, , , alpha]) => r === 255 && alpha === 255)
    expect(red / 10_000).toBeCloseTo(0.25, 1)
    expect(drawing.count(([, , b, alpha]) => b > 0 && alpha > 0)).toBe(0)
  })
})

test.each(['PATTERN', 'NOISE', 'CUSTOM'] as const)(
  'a %s fill with nothing to draw it from is its plain color',
  async (type) => {
    await withStage((stage) => {
      const color = { r: 0.2, g: 0.4, b: 0.6, a: 0.5 }
      stage.add('RECTANGLE', { width: 50, height: 50, fills: [{ ...solid(color), type }] })
      // The paint's own opacity stands in for the color's alpha.
      expect(stage.draw().at(25, 25)).toEqual([51, 102, 153, 255])
    })
  }
)
