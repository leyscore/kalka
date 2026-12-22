import { describe, expect, test } from 'bun:test'

import {
  getAbsolutePosition,
  getAbsolutePositionFull,
  getAxisAlignedBoundsInParent,
  getAxisAlignedWorldBounds,
  getNodeLocalMatrix,
  getNodeWorldBounds,
  getParentToContainerMatrix,
  getParentWorldMatrix,
  getWorldHandles,
  getWorldMatrix,
  localTransformFromWorld
} from '#scene-graph/coordinate'
import Matrix from '#scene-graph/matrix'

import { SceneGraph, type NodeType, type SceneNode } from '@kalka/scene-graph'

type Place = Partial<Pick<SceneNode, 'rotation' | 'flipX' | 'flipY'>>

function canvas() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  /** Adds a layer with its box as `[x, y, width, height]`. */
  const add = (
    type: NodeType,
    [x, y, width, height]: [x: number, y: number, width: number, height: number],
    place: Place = {},
    parent = page
  ) => graph.createNode(type, parent.id, { x, y, width, height, ...place })
  return { graph, page, add }
}

function expectNumbers(actual: object, expected: Record<string, number>) {
  for (const [key, value] of Object.entries(expected)) {
    expect(Reflect.get(actual, key), key).toBeCloseTo(value, 9)
  }
}

describe('where a layer is on the canvas', () => {
  test('adds up the places of the layers around it', () => {
    const { graph, add } = canvas()
    const outer = add('FRAME', [10, 20, 200, 200])
    const inner = add('FRAME', [30, 40, 100, 100], {}, outer)
    const leaf = add('RECTANGLE', [5, 5, 10, 10], {}, inner)
    expect(getAbsolutePosition(leaf, graph)).toEqual({ x: 45, y: 65 })
    expect(getAxisAlignedWorldBounds(leaf, graph)).toEqual({ x: 45, y: 65, width: 10, height: 10 })
  })

  test('a turn or a flip carries its corner to another one, and leaves its center', () => {
    const { graph, add } = canvas()
    const corners: Array<[Place, x: number, y: number]> = [
      [{}, 100, 200],
      [{ rotation: 90 }, 170, 190],
      [{ rotation: 180 }, 180, 260],
      [{ flipX: true }, 180, 200],
      [{ flipY: true }, 100, 260],
      [{ flipX: true, rotation: 90 }, 110, 190]
    ]
    for (const [place, x, y] of corners) {
      const layer = add('RECTANGLE', [100, 200, 80, 60], place)
      expectNumbers(getAbsolutePositionFull(layer, graph), { x, y, centerX: 140, centerY: 230 })
    }
  })

  test('a line turns about its start', () => {
    const { graph, add } = canvas()
    const line = add('LINE', [100, 200, 80, 0], { rotation: 90 })
    expectNumbers(getAbsolutePosition(line, graph), { x: 100, y: 200 })
    expectNumbers(getNodeWorldBounds(line), { x: 100, y: 200, width: 0, height: 80 })
  })

  test('its upright box covers it once turned, with the frames around it', () => {
    const { graph, add } = canvas()
    const frame = add('FRAME', [100, 100, 200, 200], { rotation: 90 })
    const child = add('RECTANGLE', [20, 30, 40, 20], {}, frame)
    expectNumbers(getAxisAlignedWorldBounds(child, graph), {
      x: 250,
      y: 120,
      width: 20,
      height: 40
    })
    expectNumbers(getAbsolutePositionFull(child, graph), {
      boundX: 250,
      boundY: 120,
      width: 20,
      height: 40,
      rotation: 90
    })
  })

  test('a mirrored layer gives its angle the other way round', () => {
    const { graph, add } = canvas()
    const layer = add('RECTANGLE', [0, 0, 80, 60], { rotation: 30, flipY: true })
    expect(getAbsolutePositionFull(layer, graph).rotation).toBeCloseTo(30, 9)
  })
})

describe('handles of a layer', () => {
  test('go around its box, or around the one given', () => {
    const { graph, add } = canvas()
    const layer = add('TEXT', [100, 200, 500, 400])
    expect(getWorldHandles(layer, graph)).toEqual({
      nw: { x: 100, y: 200 },
      n: { x: 350, y: 200 },
      ne: { x: 600, y: 200 },
      e: { x: 600, y: 400 },
      se: { x: 600, y: 600 },
      s: { x: 350, y: 600 },
      sw: { x: 100, y: 600 },
      w: { x: 100, y: 400 }
    })
    const letters = { x: 20, y: 30, width: 400, height: 300 }
    const { nw, e, se } = getWorldHandles(layer, graph, letters)
    expect([nw, e, se]).toEqual([
      { x: 120, y: 230 },
      { x: 520, y: 380 },
      { x: 520, y: 530 }
    ])
  })
})

describe('box around layers in the axes of a parent', () => {
  test('follows a turned parent, and the page when asked for it', () => {
    const { graph, page, add } = canvas()
    const frame = add('FRAME', [100, 200, 300, 300])
    const layers = [
      add('RECTANGLE', [10, 20, 30, 30], {}, frame),
      add('RECTANGLE', [60, 70, 20, 20], {}, frame)
    ]
    const box = { x: 10, y: 20, width: 70, height: 70 }
    expect(getAxisAlignedBoundsInParent(layers, frame.id, graph)).toEqual(box)
    expect(getAxisAlignedBoundsInParent(layers, page.id, graph)).toEqual({ ...box, x: 110, y: 220 })
    graph.updateNode(frame.id, { rotation: 90 })
    expectNumbers(getAxisAlignedBoundsInParent(layers, frame.id, graph), box)
  })

  test('covers a turned layer in a mirrored parent, and is empty without layers', () => {
    const { graph, add } = canvas()
    const frame = add('FRAME', [0, 0, 200, 100], { flipX: true })
    const layer = add('RECTANGLE', [50, 25, 100, 50], { rotation: 90 }, frame)
    const box = getAxisAlignedBoundsInParent([layer], frame.id, graph)
    expectNumbers(box, { x: 75, y: 0, width: 50, height: 100 })
    const empty = { x: 0, y: 0, width: 0, height: 0 }
    expect(getAxisAlignedBoundsInParent([], frame.id, graph)).toEqual(empty)
  })
})

describe('moving a layer to another parent', () => {
  const places: Place[] = [
    { rotation: 40 },
    { rotation: -100, flipX: true },
    { rotation: 15, flipY: true },
    { flipX: true, flipY: true }
  ]

  test.each(places)('it is drawn the same with %p', (place) => {
    const { graph, add } = canvas()
    const layer = add('RECTANGLE', [30, 40, 50, 60], place)
    const frame = add('FRAME', [100, -20, 300, 200], { rotation: 65, flipY: true })
    const world = getWorldMatrix(layer, graph)
    const parentWorld = getParentWorldMatrix(frame, graph)
    const moved = localTransformFromWorld(layer, world, parentWorld)
    expect(moved?.flipX).toBe(place.flipX ?? false)
    const drawn = Matrix.multiply(parentWorld, getNodeLocalMatrix({ ...layer, ...moved }))
    for (const [index, value] of world.entries()) expect(drawn[index]).toBeCloseTo(value, 9)
  })

  test('nothing draws it the same in a parent flattened to a line', () => {
    const { graph, add } = canvas()
    const layer = add('RECTANGLE', [30, 40, 50, 60])
    const flat = Matrix.scaled(1, 0)
    expect(localTransformFromWorld(layer, getWorldMatrix(layer, graph), flat)).toBeNull()
  })
})

test('groups and booleans add to the way to the container, a frame ends it', () => {
  const { graph, add } = canvas()
  const frame = add('FRAME', [500, 500, 100, 100])
  const group = add('GROUP', [10, 20, 50, 50], {}, frame)
  const boolean = add('BOOLEAN_OPERATION', [1, 2, 10, 10], {}, group)
  const layer = add('RECTANGLE', [0, 0, 10, 10], {}, boolean)
  expect(getParentToContainerMatrix(layer, graph)).toEqual(Matrix.translated(11, 22))
  expect(getParentToContainerMatrix(group, graph)).toEqual(Matrix.identity())
})
