import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode, type Vector } from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'

import { createSceneGeometry, nodeOrientationMatrix } from '#core/geometry'

const VIEWPORT = { panX: 137.25, panY: -89.75, zoom: 1.75 }
const FLIPS = [
  { flipX: false, flipY: false },
  { flipX: true, flipY: false },
  { flipX: false, flipY: true },
  { flipX: true, flipY: true }
]

/** A turned frame in a turned section: the section takes the horizontal flip, the frame the other. */
function nested({ flipX, flipY }: Pick<SceneNode, 'flipX' | 'flipY'>) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const section = graph.createNode('SECTION', page.id, {
    x: 140,
    y: 140,
    width: 500,
    height: 350,
    rotation: 25,
    flipX
  })
  const frame = graph.createNode('FRAME', section.id, {
    x: 100,
    y: 100,
    width: 220,
    height: 120,
    rotation: -55,
    flipY
  })
  return { graph, page, section, frame }
}

/** The same mapping worked out without matrices: turn about the center, mirror, then move. */
function inParent(layer: SceneNode, { x, y }: Vector): Vector {
  const angle = (layer.rotation * Math.PI) / 180
  const dx = x - layer.width / 2
  const dy = y - layer.height / 2
  const turnedX = dx * Math.cos(angle) - dy * Math.sin(angle)
  const turnedY = dx * Math.sin(angle) + dy * Math.cos(angle)
  return {
    x: layer.x + layer.width / 2 + (layer.flipX ? -turnedX : turnedX),
    y: layer.y + layer.height / 2 + (layer.flipY ? -turnedY : turnedY)
  }
}

function expectNear(actual: Vector | null, { x, y }: Vector) {
  expect(actual?.x).toBeCloseTo(x, 9)
  expect(actual?.y).toBeCloseTo(y, 9)
}

describe('points of a nested layer', () => {
  test.each(FLIPS)('go to the canvas, to the screen and back with %p', (flips) => {
    const { graph, section, frame } = nested(flips)
    const geometry = createSceneGeometry(graph)
    for (const point of [
      { x: 0, y: 0 },
      { x: 220, y: 120 },
      { x: 110, y: -24 }
    ]) {
      const world = inParent(section, inParent(frame, point))
      expectNear(geometry.toWorld(frame, point), world)
      expectNear(geometry.toLocal(frame, world), point)
      const screen = geometry.toScreen(frame, point, VIEWPORT)
      expectNear(screen, {
        x: world.x * VIEWPORT.zoom + VIEWPORT.panX,
        y: world.y * VIEWPORT.zoom + VIEWPORT.panY
      })
      expectNear(geometry.screenToLocal(frame, screen, VIEWPORT), point)
    }
  })

  test('have no way back from a screen zoomed to nothing', () => {
    const { graph, frame } = nested(FLIPS[0])
    const flat = { ...VIEWPORT, zoom: 0 }
    expect(createSceneGeometry(graph).screenToLocal(frame, { x: 0, y: 0 }, flat)).toBeNull()
  })
})

describe('a layer’s own directions', () => {
  test.each(FLIPS)('count the flips around it with %p', ({ flipX, flipY }) => {
    const { graph, frame } = nested({ flipX, flipY })
    const geometry = createSceneGeometry(graph)
    expect(geometry.reflections(frame)).toEqual({ x: flipX ? -1 : 1, y: flipY ? -1 : 1 })
    expect(geometry.rotationDirection(frame)).toBe(flipX === flipY ? 1 : -1)

    const start = geometry.toWorld(frame, { x: 0, y: 0 })
    const step = geometry.toWorld(frame, { x: 3, y: 4 })
    const moved = { x: step.x - start.x, y: step.y - start.y }
    expectNear(geometry.direction(frame, { x: 3, y: 4 }), moved)
  })

  test.each(FLIPS)('are undone for a label, over the same box, with %p', (flips) => {
    const { graph, frame } = nested(flips)
    const geometry = createSceneGeometry(graph)
    const readable = geometry.unreflectedWorldMatrix(frame)
    const [xx, yx, , xy, yy] = readable
    expect(xx * yy - yx * xy).toBeCloseTo(1, 9)
    const center = { x: frame.width / 2, y: frame.height / 2 }
    expectNear(Matrix.mapPoint(readable, center), geometry.toWorld(frame, center))
  })
})

describe('turning a layer', () => {
  test('is previewed on it and all that it holds, without a change to the document', () => {
    const { graph, section, frame } = nested(FLIPS[3])
    const before = createSceneGeometry(graph).worldMatrix(frame)
    const held = createSceneGeometry(graph, { nodeId: section.id, angle: -70 })
    const shown = held.worldMatrix(frame)
    expect(shown).not.toEqual(before)
    expect(held.node(section).rotation).toBe(-70)
    expect(section.rotation).toBe(25)
    expect(createSceneGeometry(graph, null).worldMatrix(frame)).toEqual(before)
    graph.updateNode(section.id, { rotation: -70 })
    expect(createSceneGeometry(graph).worldMatrix(frame)).toEqual(shown)
  })

  test('uses the pivot that drawing uses, whatever the layer', () => {
    const { graph, page } = nested(FLIPS[0])
    for (const type of ['LINE', 'RECTANGLE', 'FRAME'] as const) {
      const place = { x: 100, y: 200, width: 220, height: 40, rotation: 35, flipX: true }
      const node = graph.createNode(type, page.id, place)
      const drawn = Matrix.multiply(Matrix.translated(100, 200), nodeOrientationMatrix(node))
      const world = createSceneGeometry(graph).worldMatrix(node)
      for (const [index, value] of world.entries()) expect(drawn[index]).toBeCloseTo(value, 9)
    }
  })
})
