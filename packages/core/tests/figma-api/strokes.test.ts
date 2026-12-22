import { describe, expect, test } from 'bun:test'

import { ExportSession, writeLayer } from '@kalka/fig/node-change'
import type { SceneNode, Stroke } from '@kalka/scene-graph'

import { type Kind, paint, Script, write } from './helpers/script'

const RED = paint(1, 0, 0)
const BLACK = paint(0, 0, 0)

/** The node's stroke weight and alignment, which outlast its strokes. */
const line = (layer: { strokeWeight: unknown; strokeAlign: string }) => [
  layer.strokeWeight,
  layer.strokeAlign
]

// Recorded with the same script in Figma desktop 126: stroke weight and alignment belong to the
// node, so they last without strokes and a stroke added later takes them.
describe('the weight and alignment of strokes', () => {
  test.each<[Kind, Stroke['align']]>([
    ['RECTANGLE', 'INSIDE'],
    ['FRAME', 'INSIDE'],
    ['LINE', 'CENTER'],
    ['VECTOR', 'CENTER'],
    ['TEXT', 'OUTSIDE']
  ])('a new %s aligns strokes %s', (kind, align) => {
    expect(new Script().draw(kind).strokeAlign).toBe(align)
  })

  test('are given to the first stroke when set before it', () => {
    const figma = new Script()
    const thick = figma.draw('RECTANGLE', { strokeWeight: 5 })
    expect(line(thick)).toEqual([5, 'INSIDE'])
    write(thick, 'strokes', [RED])
    expect(line(thick)).toEqual([5, 'INSIDE'])
    expect(line(figma.draw('ELLIPSE', { strokeAlign: 'OUTSIDE', strokes: [RED] }))).toEqual([
      1,
      'OUTSIDE'
    ])
  })

  test('are taken from a stroke that has its own', () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE', { strokes: [{ ...BLACK, weight: 2, align: 'CENTER' }] })
    expect(line(rect)).toEqual([2, 'CENTER'])
    rect.strokeAlign = 'OUTSIDE'
    rect.strokeWeight = 4
    expect(line(rect)).toEqual([4, 'OUTSIDE'])
    expect(figma.stored(rect).strokes[0]).toMatchObject({ weight: 4, align: 'OUTSIDE' })
  })

  test('apply to every stroke and outlast them', () => {
    const rect = new Script().draw('RECTANGLE', { strokes: [RED, BLACK], strokeWeight: 4 })
    expect(rect.strokes.map(({ weight }) => weight)).toEqual([4, 4])
    rect.strokes = []
    expect(rect.strokeWeight).toBe(4)
    write(rect, 'strokes', [RED])
    expect(rect.strokeWeight).toBe(4)
  })

  test('scale with a layer that has no stroke', () => {
    const rect = new Script().draw('RECTANGLE', { strokeWeight: 3, strokeAlign: 'CENTER' })
    rect.rescale(2)
    expect(line(rect)).toEqual([6, 'CENTER'])
  })
})

describe('strokes', () => {
  test('are copied from what a script passes', () => {
    const passed = { ...paint(1, 0, 0), dashPattern: [4, 2] }
    const rect = new Script().draw('RECTANGLE', { strokes: [passed] })
    write(passed.color, 'g', 1)
    passed.dashPattern.push(9)
    expect(rect.strokes[0]).toMatchObject({ color: { r: 1, g: 0, b: 0 }, dashPattern: [4, 2] })
  })

  test('take the caps and joins of their layer', () => {
    const { strokes } = new Script().draw('LINE', {
      strokes: [BLACK],
      strokeCap: 'ROUND',
      strokeJoin: 'BEVEL'
    })
    expect(strokes[0]).toMatchObject({ cap: 'ROUND', join: 'BEVEL' })
  })
})

const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const
const OWN_SIDES = {
  independentStrokeWeights: true,
  borderTopWeight: 1,
  borderRightWeight: 2,
  borderBottomWeight: 3,
  borderLeftWeight: 4
}

/** Whether the sides have weights of their own, then these weights from the top clockwise. */
const sides = (node: SceneNode) => [
  node.independentStrokeWeights,
  ...SIDES.map((side) => node[`border${side}Weight`])
]

describe('a weight for each side', () => {
  const bordered = () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE', { strokes: [{ ...BLACK, weight: 10, align: 'CENTER' }] })
    return { figma, rect, node: figma.stored(rect) }
  }

  test('is off on a new layer', () => {
    expect(sides(bordered().node)).toEqual([false, 0, 0, 0, 0])
  })

  test('is turned on by setting one side, and read from the document', () => {
    const { figma, rect, node } = bordered()
    rect.strokeTopWeight = 5
    expect(sides(node).slice(0, 2)).toEqual([true, 5])
    figma.graph.updateNode(rect.id, { borderBottomWeight: 7 })
    expect(rect.strokeBottomWeight).toBe(7)
  })

  test('leaves the weight of the stroke alone, and can be turned off', () => {
    const { figma, rect, node } = bordered()
    figma.graph.updateNode(rect.id, OWN_SIDES)
    expect(sides(node)).toEqual([true, 1, 2, 3, 4])
    expect(node.strokes[0]).toMatchObject({ weight: 10, align: 'CENTER' })
    figma.graph.updateNode(rect.id, { independentStrokeWeights: false })
    expect(node.independentStrokeWeights).toBe(false)
  })

  test('follows the component in its instances', () => {
    const figma = new Script()
    const component = figma.draw('COMPONENT')
    figma.graph.updateNode(component.id, OWN_SIDES)
    const copy = figma.stored(component.createInstance())
    expect(sides(copy)).toEqual([true, 1, 2, 3, 4])
    figma.graph.updateNode(component.id, { borderTopWeight: 5 })
    figma.graph.syncInstances(component.id)
    expect(sides(copy)).toEqual([true, 5, 2, 3, 4])
  })
})

describe('strokes in a .fig record', () => {
  function record(align: string, changes: Partial<SceneNode> = {}) {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE', { strokes: [{ ...BLACK, align }] })
    figma.graph.updateNode(rect.id, changes)
    const root = { sessionID: 1, localID: 0 }
    return writeLayer(
      new ExportSession(figma.graph, [], { value: 100 }),
      figma.stored(rect),
      root,
      0
    )[0]
  }

  test.each(['CENTER', 'INSIDE', 'OUTSIDE'])('keep the alignment %s', (align) => {
    expect(record(align).strokeAlign).toBe(align)
  })

  test('list the sides only when they have weights of their own', () => {
    expect(record('CENTER')).not.toContainAnyKeys([
      'borderStrokeWeightsIndependent',
      'borderTopWeight'
    ])
    const { independentStrokeWeights, ...weights } = OWN_SIDES
    expect(record('CENTER', OWN_SIDES)).toMatchObject({
      borderStrokeWeightsIndependent: independentStrokeWeights,
      ...weights
    })
  })
})
