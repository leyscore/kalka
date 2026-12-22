import { describe, expect, test } from 'bun:test'

import { box, place, rows, Script } from '../helpers/script'

// Recorded with the same scripts in Figma desktop 126: the plugin API turns a node
// counterclockwise about its top-left corner, and x and y are that corner in the parent.

const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]

function turned(rotation: number) {
  return new Script().draw('RECTANGLE', { at: [100, 100], size: [100, 50], rotation })
}

describe('rotation', () => {
  test.each([
    [30, 0.866, 0.5],
    [-45, 0.707, -0.707]
  ])('%p° turns about the top-left corner', (rotation, along, across) => {
    const rect = turned(rotation)
    expect([...place(rect), rect.rotation]).toEqual([100, 100, rotation])
    expect(rows(rect.relativeTransform)).toEqual([
      [along, across, 100],
      [-across, along, 100]
    ])
  })

  test('grows the bounding box, and stays within half a turn', () => {
    expect(box(turned(30).absoluteBoundingBox)).toEqual([100, 50, 111.603, 93.301])
    expect(turned(200).rotation).toBeCloseTo(-160)
  })

  test('keeps the corner when the node moves and resizes', () => {
    const rect = turned(30)
    rect.x = 0
    expect(place(rect)).toEqual([0, 100])
    rect.resize(200, 50)
    expect(place(rect)).toEqual([0, 100])
    expect(box(rect.absoluteBoundingBox)).toEqual([0, 0, 198.205, 143.301])
  })

  test('turns a line about its start', () => {
    const line = new Script().draw('LINE', { rotation: 90 })
    expect(line.relativeTransform).toEqual([
      [0, 1, 0],
      [-1, 0, 0]
    ])
    expect(box(line.absoluteBoundingBox)).toEqual([0, -100, 0, 100])
  })
})

describe('relativeTransform', () => {
  test('sets the corner and the rotation', () => {
    const rect = new Script().draw('RECTANGLE', {
      relativeTransform: [
        [cos, sin, 10],
        [-sin, cos, 20]
      ]
    })
    expect(place(rect)).toEqual([10, 20])
    expect(rect.rotation).toBeCloseTo(30)
  })

  test('reads the reflection kept from a .fig file, whose translation is x and y', () => {
    const figma = new Script()
    const node = figma.draw('VECTOR')
    const { source } = figma.stored(node)
    const rawTransform = { m00: 1, m01: 0, m02: 5, m10: 0, m11: -1, m12: 16 }
    figma.graph.updateNode(node.id, {
      x: 5,
      y: 8,
      width: 14,
      height: 8,
      rotation: -180,
      flipX: true,
      source: { ...source, format: 'fig', id: '94:5463', fig: { ...source.fig, rawTransform } }
    })
    const reflected = [
      [1, 0, 5],
      [0, -1, 16]
    ]
    expect([node.x, node.y, node.rotation]).toEqual([5, 16, -0])
    expect([node.relativeTransform, node.absoluteTransform] as unknown[]).toEqual([
      reflected,
      reflected
    ])
  })
})

describe('a layer in a frame', () => {
  const framed = () => {
    const figma = new Script()
    return { figma, frame: figma.draw('FRAME', { at: [500, 40] }) }
  }

  test('adds its place to the frame’s on the page', () => {
    const { figma, frame } = framed()
    const child = figma.draw('RECTANGLE', { inside: frame, at: [10, 20], size: [50, 30] })
    expect(box(child.absoluteBoundingBox)).toEqual([510, 60, 50, 30])
    child.rotation = 90
    expect(child.relativeTransform).toEqual([
      [0, 1, 10],
      [-1, 0, 20]
    ])
    expect(child.absoluteTransform).toEqual([
      [0, 1, 510],
      [-1, 0, 60]
    ])
  })

  test('keeps x, y and rotation when it changes parents', () => {
    const { figma, frame } = framed()
    const rect = figma.draw('RECTANGLE', { at: [10, 20] })
    frame.appendChild(rect)
    expect(place(rect)).toEqual([10, 20])
    expect(rows(rect.absoluteTransform)).toEqual([
      [1, 0, 510],
      [0, 1, 60]
    ])

    rect.rotation = 15
    figma.draw('FRAME', { at: [800, 0], size: [200, 200], rotation: 90 }).appendChild(rect)
    const kept = () => [...place(rect), Math.round(rect.rotation)]
    expect(kept()).toEqual([10, 20, 15])
    expect(rows(rect.absoluteTransform)).toEqual([
      [-0.259, 0.966, 820],
      [-0.966, -0.259, -10]
    ])
    figma.currentPage.appendChild(rect)
    expect(kept()).toEqual([10, 20, 15])
  })

  test('keeps x and y with insertChild too', () => {
    const { figma, frame } = framed()
    figma.draw('ELLIPSE', { inside: frame })
    const rect = figma.draw('RECTANGLE', { at: [30, 40] })
    frame.insertChild(0, rect)
    expect([...place(rect), frame.children.indexOf(rect)]).toEqual([30, 40, 0])
  })
})
