import { describe, expect, test } from 'bun:test'

import { at, gradient, line, size, solid, type Sketch } from '#dom-css-tests/drawing'
import { exported } from '#dom-css-tests/export/exported'
import type { DesignElement } from '#dom-css/types'

import type { SceneNode } from '@kalka/scene-graph'
import { lineEndNetwork } from '@kalka/scene-graph/arrow-caps'

const GREEN = { ...line(8, solid(0, 0.5, 0)), align: 'CENTER' as const }
const RED_TO_BLUE = {
  ...GREEN,
  ...gradient('GRADIENT_LINEAR', [solid(1, 0, 0).color, solid(0, 0, 1).color])
}

function project(type: SceneNode['type'], fields: Partial<SceneNode>): DesignElement {
  const sketch: Sketch = { type, fields: { ...size(100, 40), fills: [], ...fields }, children: [] }
  return exported(sketch, {
    vectorElement: () => ({ type: 'element', tagName: 'svg', attrs: {}, children: [] })
  }).element
}

describe('a stroke that CSS cannot draw is one of an SVG', () => {
  test.each(['RECTANGLE', 'ELLIPSE', 'LINE'] as const)('as a gradient around a %s', (type) => {
    const shape = project(type, { strokes: [RED_TO_BLUE] })
    expect(shape.tagName).toBe('svg')
    expect(shape.inlineStyle?.outline).toBeUndefined()
  })

  test('as a line with arrows, at both ends or at one, but not a plain line', () => {
    const arrows: Partial<SceneNode>[] = [
      { strokeCap: 'ARROW_LINES' },
      { strokeCap: 'NONE', vectorNetwork: lineEndNetwork(100, 0, { end: 'ARROW_LINES' }) }
    ]
    for (const arrow of arrows)
      expect(project('LINE', { strokes: [GREEN], ...arrow }).tagName).toBe('svg')
    expect(project('LINE', { strokes: [GREEN], strokeCap: 'NONE' }).tagName).not.toBe('svg')
  })

  test('except around a frame, which has the color in the middle of the gradient', () => {
    const { tagName, inlineStyle } = project('FRAME', { strokes: [RED_TO_BLUE] })
    expect(tagName).not.toBe('svg')
    expect(inlineStyle?.outline).toContain('#800080')
  })
})

test('a line turns about where it starts, and any other layer about its center', () => {
  const turned = { strokes: [GREEN], rotation: 30 }
  const origin = (element: DesignElement) => element.inlineStyle?.['transform-origin']
  expect(origin(project('LINE', { ...at(0, 0, 100, 0), ...turned }))).toBe('0px 0px')
  expect(origin(project('RECTANGLE', turned))).toBeUndefined()
})

test('an outline is where its stroke says, whatever the layer says', () => {
  const box = project('RECTANGLE', { strokes: [GREEN], strokeAlign: 'INSIDE' })
  expect(box.inlineStyle?.['outline-offset']).toBe('-4px')
})
