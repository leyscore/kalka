import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import {
  panelPosition,
  panelPositionChange,
  panelRotation,
  panelRotationChange
} from '@kalka/core/geometry'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

// Every number here was read in the properties panel of Figma, desktop version 126, for layers
// made by a script, or after typing in the fields X, Y and rotation of that panel.

type Placed = Pick<SceneNode, 'id'>

function openPanel() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const layer = ({ id }: Placed): SceneNode => {
    const node = graph.getNode(id)
    if (!node) throw new Error(`No layer ${id}`)
    return node
  }
  /** X, Y and the rotation, to three decimals. */
  const read = (placed: Placed): number[] => {
    const node = layer(placed)
    const { x, y } = panelPosition(node, graph)
    return [x, y, panelRotation(node, graph)].map((value) => Number(value.toFixed(3)) + 0)
  }
  const place = <
    Node extends ReturnType<typeof figma.createRectangle> | ReturnType<typeof figma.createFrame>
  >(
    node: Node,
    [x, y, width, height]: [x: number, y: number, width: number, height: number]
  ): Node => {
    node.x = x
    node.y = y
    node.resize(width, height)
    return node
  }
  const card = () => place(figma.createRectangle(), [100, 100, 100, 50])
  return { graph, figma, layer, read, place, card }
}

describe('the panel shows', () => {
  test.each([
    [0, [100, 100, 0]],
    [30, [100, 50, 30]],
    [-30, [75, 100, -30]]
  ])('the corner of the box around a layer turned left by %d°', (rotation, shown) => {
    const { card, read } = openPanel()
    const layer = card()
    layer.rotation = rotation
    expect(read(layer)).toEqual(shown)
  })

  test('half a turn for a layer that is mirrored', () => {
    const { card, read } = openPanel()
    const layer = card()
    layer.relativeTransform = [
      [-1, 0, 200],
      [0, 1, 100]
    ]
    expect(read(layer)).toEqual([100, 100, 180])
  })

  test('the place of a layer in its frame, whatever group it is in', () => {
    const { figma, place, read } = openPanel()
    const frame = place(figma.createFrame(), [500, 40, 300, 300])
    const members = [figma.createRectangle(), figma.createRectangle()]
    for (const member of members) frame.appendChild(member)
    place(members[0], [30, 60, 40, 20])
    Object.assign(members[1], { x: 120, y: 80 })
    const group = figma.group(members, frame)
    expect([read(members[0]), read(group)]).toEqual([
      [30, 60, 0],
      [30, 60, 0]
    ])
  })

  test('its place in the box around a frame that is turned', () => {
    const { figma, place, read } = openPanel()
    const frame = place(figma.createFrame(), [900, 40, 200, 200])
    frame.rotation = 90
    const inside = figma.createRectangle()
    frame.appendChild(inside)
    expect(read(place(inside, [10, 20, 40, 20]))).toEqual([20, 150, 90])
  })
})

test('a rotation typed there turns a layer about its middle, and X or Y move its box', () => {
  const { graph, card, layer, read } = openPanel()
  const typed = card()
  const turn = (degrees: number) => panelRotationChange(layer(typed), graph, degrees)
  const move = (axis: 'x' | 'y') => panelPositionChange(layer(typed), graph, axis, 0)
  const steps: Array<[() => Partial<SceneNode>, number[]]> = [
    [() => turn(30), [94.199, 78.349, 30]],
    [() => move('x'), [0, 78.349, 30]],
    [() => move('y'), [0, 0, 30]],
    [() => turn(-45), [2.768, -6.382, -45]]
  ]
  for (const [change, shown] of steps) {
    graph.updateNode(typed.id, change())
    expect(read(typed)).toEqual(shown)
  }
})
