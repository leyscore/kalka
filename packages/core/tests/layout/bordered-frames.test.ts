import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { SceneGraph, type SceneNode, type Stroke } from '@kalka/core'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'

const stroke = (weight: number, visible = true): Stroke => ({
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible,
  weight,
  align: 'INSIDE'
})
const inLayout = { strokesIncludedInLayout: true }

/** Frames that place their layers freely inside a border, one way or another of saying it. */
const FRAMES: Record<string, Partial<SceneNode>> = {
  'a stroke in the layout': { strokes: [stroke(3)], ...inLayout },
  'a stroke of half a pixel': { strokes: [stroke(1.5)], ...inLayout },
  'one side': {
    strokes: [stroke(4)],
    ...inLayout,
    independentStrokeWeights: true,
    borderLeftWeight: 4
  },
  'a stroke outside the layout': { strokes: [stroke(3)] },
  'its own CSS beside a stroke': { strokes: [stroke(1)], style: { border: '1px solid red' } },
  'its own CSS side by side': {
    strokes: [stroke(1)],
    style: {
      'border-top-width': '2px',
      'border-left-width': '1px',
      'border-top-style': 'solid',
      'border-left-style': 'solid'
    }
  },
  'its own CSS under a thicker side': {
    strokes: [stroke(3)],
    ...inLayout,
    independentStrokeWeights: true,
    borderTopWeight: 3,
    borderLeftWeight: 9,
    style: { border: '3px solid red' }
  },
  'its own CSS and no stroke': { style: { border: '2px dashed currentcolor' } },
  'its own CSS in a unit': { style: { border: '0.1em solid red' } },
  'its own CSS that hides it': { strokes: [stroke(3)], ...inLayout, style: { border: 'none' } }
}

function draw(fields: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, { name: 'Card', width: 300, height: 200 })
  graph.updateNode(frame.id, fields)
  graph.createNode('RECTANGLE', frame.id, { name: 'Dot', x: 29, y: 31, width: 20, height: 20 })
  return graph
}

function dotAfterLayouts(graph: SceneGraph) {
  const page = graph.getPages()[0]
  const card = expectDefined(graph.getChildren(page.id)[0])
  const places: number[][] = []
  for (let pass = 0; pass < 4; pass++) {
    // An edit makes the frame laid out again.
    graph.updateNode(card.id, { opacity: 1 - pass / 10 })
    computeAllLayouts(graph, page.id)
    const [dot] = graph.getChildren(card.id)
    places.push([dot.x, dot.y])
  }
  return places
}

describe('a layer in a frame with a border', () => {
  for (const [name, fields] of Object.entries(FRAMES)) {
    test(`stays in its place each time it is laid out: ${name}`, () => {
      expect(dotAfterLayouts(draw(fields))).toEqual(Array.from({ length: 4 }, () => [29, 31]))
    })

    test(`stays in its place in a .fig opened again: ${name}`, async () => {
      const graph = draw(fields)
      dotAfterLayouts(graph)
      const saved = await exportFigFile(graph)
      const opened = await parseFigFile(new Uint8Array(saved).buffer)
      expect(dotAfterLayouts(opened)).toEqual(Array.from({ length: 4 }, () => [29, 31]))
    })
  }
})
