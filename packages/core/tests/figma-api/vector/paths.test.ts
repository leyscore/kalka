import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import type { FigmaNodeProxy } from '@kalka/core/figma-api'
import { encodePathCommandsBlob } from '@kalka/fig/node-change'

import { place, Script, write } from '../helpers/script'

type Corner = [x: number, y: number]

/** A vector network through the corners, back to the first when closed. */
function through(corners: Corner[], closed = false) {
  const vertices = corners.map(([x, y]) => ({ x, y }))
  const count = closed ? corners.length : corners.length - 1
  const segments = Array.from({ length: count }, (_, start) => ({
    start,
    end: (start + 1) % corners.length
  }))
  return { vertices, segments }
}

/** A triangle whose inside is a region with these other fields. */
const filled = (corners: Corner[], region: object) => ({
  ...through(corners, true),
  regions: [{ windingRule: 'NONZERO' as const, loops: [[0, 1, 2]], ...region }]
})

const TRIANGLE: Corner[] = [
  [0, 0],
  [10, 0],
  [0, 10]
]

const vector = (look = {}) => new Script().draw('VECTOR', look)

const rules = (items: readonly { windingRule?: unknown }[] = []) =>
  items.map(({ windingRule }) => windingRule)

describe('a vector', () => {
  test('starts empty, and only vectors have paths', () => {
    const empty = vector()
    expect(empty.vectorPaths).toEqual([])
    expect(empty.vectorNetwork).toEqual({ vertices: [], segments: [], regions: [] })
    expect(empty.handleMirroring).toBe('NONE')
    const rectangle = new Script().draw('RECTANGLE')
    expect(['vectorPaths', 'vectorNetwork'].filter((field) => field in rectangle)).toEqual([])
  })

  test('shows the outline of an imported layer as SVG paths', () => {
    const figma = new Script()
    const imported = figma.draw('VECTOR')
    const commandsBlob = encodePathCommandsBlob([
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 10, y: 10 },
      { type: 'Z' }
    ])
    figma.graph.updateNode(imported.id, {
      fillGeometry: [{ windingRule: 'EVENODD', commandsBlob }]
    })
    expect(imported.vectorPaths).toEqual([{ windingRule: 'EVENODD', data: 'M0 0L10 -10Z' }])
  })
})

describe('vectorPaths', () => {
  test('fit the layer to the curve, as Figma does, and empty it again', () => {
    const curve = vector({
      vectorPaths: [{ windingRule: 'EVENODD', data: 'M10 20 C20 0 40 40 50 20 Z' }]
    })
    expect(curve.x).toBeCloseTo(10)
    expect(curve.y).toBeCloseTo(14.2265, 3)
    expect(curve.width).toBeCloseTo(40)
    expect(curve.height).toBeCloseTo(11.547, 3)
    expect(rules(curve.vectorPaths)).toEqual(['EVENODD'])
    // The network is in the layer's own space.
    expect(place(curve.vectorNetwork.vertices[0])).toEqual([0, 5.774])

    curve.vectorPaths = []
    expect([curve.width, curve.height]).toEqual([0, 0])
    expect(curve.vectorPaths).toEqual([])
    expect(curve.vectorNetwork.vertices).toEqual([])
  })

  test('keep their winding rules, and which of them are closed and filled', () => {
    const drawing = vector({
      vectorPaths: [
        { windingRule: 'EVENODD', data: 'M 0 0 L 10 0 L 0 10 Z' },
        { windingRule: 'NONZERO', data: 'M 20 20 L 30 30' },
        { windingRule: 'NONE', data: 'M 40 40 L 50 40 L 40 50 Z' }
      ]
    })
    expect(rules(drawing.vectorPaths)).toEqual(['EVENODD', 'NONZERO', 'NONE'])
    expect(drawing.vectorPaths.map(({ data }) => data.endsWith('Z'))).toEqual([true, false, true])
    expect(rules(drawing.vectorNetwork.regions)).toEqual(['EVENODD', 'NONZERO'])
  })

  test('of an open path survive a trip through its network', () => {
    const open = vector({ vectorPaths: [{ windingRule: 'NONZERO', data: 'M 0 0 L 10 10' }] })
    const network = open.vectorNetwork
    open.vectorNetwork = network
    expect(open.vectorPaths).toEqual([{ windingRule: 'NONZERO', data: 'M0 0L10 10' }])
  })
})

describe('vectorNetwork', () => {
  test('places the layer and keeps the paints of its regions', () => {
    const corners: Corner[] = [
      [10, 20],
      [30, 20],
      [10, 40]
    ]
    const color = { r: 1, g: 0, b: 0, a: 1 }
    const red = paintOf(color)
    const shape = vector({ vectorNetwork: filled(corners, { fills: [red] }) })
    expect(place(shape)).toEqual([10, 20])
    expect(shape.vectorNetwork.regions?.[0]?.fills?.[0]?.color).toEqual(color)
  })

  test('is copied when set, and needs no regions', () => {
    const tangentStart = { x: 2, y: 3 }
    const line = through([
      [5, 6],
      [15, 16]
    ])
    const shape = vector({
      vectorNetwork: { ...line, segments: [{ ...line.segments[0], tangentStart }] }
    })
    tangentStart.x = 99
    expect(shape.vectorNetwork.segments[0]?.tangentStart).toEqual({ x: 2, y: 3 })
    expect(shape.vectorNetwork.regions).toEqual([])
    expect(rules(shape.vectorPaths)).toEqual(['NONE'])
  })

  test('is read frozen, as the paths are, down to its points', () => {
    const { vectorNetwork: network, vectorPaths: paths } = vector({
      vectorNetwork: filled(TRIANGLE, {})
    })
    const [region] = network.regions ?? []
    const [vertex] = network.vertices
    const { tangentStart } = network.segments[0]
    const read = [paths, paths[0], network, network.vertices, vertex, tangentStart, region.loops[0]]
    expect(read.map(Object.isFrozen)).toEqual(read.map(() => true))
  })

  test('can be set through a promise, which rejects a bad one', async () => {
    const shape = vector()
    const line = through([
      [5, 6],
      [15, 16]
    ])
    await shape.setVectorNetworkAsync(line)
    expect(shape.vectorNetwork.vertices).toHaveLength(2)
    const dangling = { vertices: [{ x: 0, y: 0 }], segments: [{ start: 0, end: 2 }] }
    const failure = await shape.setVectorNetworkAsync(dangling).catch(String)
    expect(failure).toContain('end index 2 out of range')
  })
})

describe('what Figma refuses', () => {
  const point = { vertices: [{ x: 0, y: 0 }], segments: [] }

  test.each([
    ['vectorNetwork', null, 'network must be an object'],
    ['vectorNetwork', { ...point, segments: [{ start: 0, end: 2 }] }, 'end index 2 out of range'],
    [
      'vectorNetwork',
      { ...point, regions: [{ windingRule: 'NONZERO', loops: [[]] }] },
      'must contain at least one segment'
    ],
    ['vectorNetwork', filled(TRIANGLE, { fills: 'red' }), 'fills must be an array'],
    ['vectorNetwork', filled(TRIANGLE, { fillStyleId: 42 }), 'fillStyleId must be a string'],
    ['vectorPaths', [{ windingRule: 1, data: 'M 0 0 L 10 0' }], 'windingRule is invalid'],
    ['vectorPaths', [{ windingRule: 'NONZERO', data: 'm 0 0 l 10 0' }], 'Unsupported path command'],
    ['vectorPaths', [{ windingRule: 'NONZERO', data: 'M 0 0 L' }], 'Invalid vector path']
  ])('%s %j: %s', (field, value, reason) => {
    expect(() => write(vector(), field, value)).toThrow(reason)
  })
})

describe('handleMirroring', () => {
  test('is mixed when the points differ, and set on all of them', () => {
    const figma = new Script()
    const shape: FigmaNodeProxy = figma.draw('VECTOR', { handleMirroring: 'ANGLE' })
    expect(shape.handleMirroring).toBe('ANGLE')

    const line = through(TRIANGLE.slice(0, 2))
    const mirrored = ['ANGLE', 'NONE'] as const
    shape.vectorNetwork = {
      ...line,
      vertices: line.vertices.map((at, index) => ({ ...at, handleMirroring: mirrored[index] }))
    }
    expect(Object.is(shape.handleMirroring, figma.mixed)).toBe(true)

    shape.handleMirroring = 'ANGLE_AND_LENGTH'
    expect(shape.handleMirroring).toBe('ANGLE_AND_LENGTH')
    const points = shape.vectorNetwork.vertices.map((vertex) => vertex.handleMirroring)
    expect(points).toEqual(['ANGLE_AND_LENGTH', 'ANGLE_AND_LENGTH'])
  })
})
