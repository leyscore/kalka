import { describe, expect, test } from 'bun:test'

import { computeVisualBounds, nodeVisualBounds } from '#scene-graph/geometry'
import { computeSelectionBounds } from '#scene-graph/snap'

import { SceneGraph } from '@kalka/scene-graph'

/** A line drawn straight down from (100, 50), as a line of 80 turned by a quarter. */
function lineDown() {
  const graph = new SceneGraph()
  const line = graph.createNode('LINE', graph.getPages()[0].id, {
    x: 100,
    y: 50,
    width: 80,
    height: 0,
    rotation: 90
  })
  return { graph, line, at: (id: string) => graph.getAbsolutePosition(id) }
}

// A line turns about where it starts, when every other layer turns about its center.
describe('a turned line', () => {
  test('is measured where it is drawn', () => {
    const { line, at } = lineDown()
    for (const box of [computeVisualBounds([line], at), computeSelectionBounds([line])]) {
      expect(box?.x).toBeCloseTo(100, 9)
      expect(box?.y).toBeCloseTo(50, 9)
      expect(box?.height).toBeCloseTo(80, 9)
    }
  })

  test('takes its outline with it', () => {
    const { graph, line, at } = lineDown()
    // A path from the start of the line to 10 past its end.
    const commandsBlob = new Uint8Array(18)
    const path = new DataView(commandsBlob.buffer)
    path.setUint8(0, 1)
    path.setUint8(9, 2)
    path.setFloat32(10, 90, true)
    graph.updateNode(line.id, { fillGeometry: [{ windingRule: 'NONZERO', commandsBlob }] })

    const { minX, minY, maxY } = nodeVisualBounds(line, at)
    expect(minX).toBeCloseTo(100, 9)
    expect(minY).toBeCloseTo(50, 9)
    expect(maxY).toBeCloseTo(140, 9)
  })
})
