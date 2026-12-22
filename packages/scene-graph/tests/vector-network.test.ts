import { describe, expect, test } from 'bun:test'

import {
  mergeVectorNetworks,
  normalizeVectorNetwork,
  transformVectorNetwork,
  validateVectorNetwork,
  vectorNetworksEqual
} from '#scene-graph/vector-network'

import { filled, openPath, segment } from './networks'

const TRIANGLE = filled(openPath([0, 0], [10, 0], [10, 10]))

describe('merging networks', () => {
  test('numbers the second one after the first, and shares nothing with them', () => {
    const before = structuredClone(TRIANGLE)
    const merged = mergeVectorNetworks([TRIANGLE, TRIANGLE])
    expect(merged.vertices).toEqual([...before.vertices, ...before.vertices])
    expect(merged.segments.slice(3)).toEqual([segment(3, 4), segment(4, 5), segment(5, 3)])
    expect(merged.regions.map(({ loops }) => loops)).toEqual([[[0, 1, 2]], [[3, 4, 5]]])

    merged.vertices[0].x = 50
    merged.segments[0].tangentStart.x = 50
    merged.regions[0].loops[0][0] = 50
    expect(TRIANGLE).toEqual(before)
  })

  test('of nothing is an empty one', () => {
    expect(mergeVectorNetworks([])).toEqual({ vertices: [], segments: [], regions: [] })
  })
})

test('a transform moves points, and only turns and scales handles', () => {
  const curve = {
    vertices: [
      { x: 1, y: 2, handleMirroring: 'ANGLE' as const },
      { x: 5, y: 5 }
    ],
    segments: [segment(0, 1, { x: 1, y: 0 }, { x: 0, y: -1 })],
    regions: []
  }
  // A quarter turn, twice as large, then ten to the right.
  const moved = transformVectorNetwork([0, -2, 10, 2, 0, 0, 0, 0, 1], curve)
  expect(moved.vertices).toEqual([
    { x: 6, y: 2, handleMirroring: 'ANGLE' },
    { x: 0, y: 10 }
  ])
  expect(moved.segments).toEqual([segment(0, 1, { x: 0, y: 2 }, { x: 2, y: 0 })])
})

test('networks are equal when each of their parts is', () => {
  expect(vectorNetworksEqual(TRIANGLE, structuredClone(TRIANGLE))).toBe(true)
  expect(vectorNetworksEqual(TRIANGLE, { ...TRIANGLE, regions: [] })).toBe(false)
  expect(vectorNetworksEqual(TRIANGLE, openPath([0, 0], [10, 0], [10, 10]))).toBe(false)
})

test('what an agent left out is filled in, and what it gave is kept', () => {
  const handle = { x: 3, y: 4 }
  const network = normalizeVectorNetwork({
    vertices: TRIANGLE.vertices,
    segments: [
      { start: 0, end: 1 },
      { start: 1, end: 2, tangentStart: handle }
    ]
  })
  expect(network.segments).toEqual([segment(0, 1), segment(1, 2, handle)])
  expect(network.regions).toEqual([])
  expect(normalizeVectorNetwork(TRIANGLE)).toEqual(TRIANGLE)
})

describe('checking a network from outside', () => {
  const { vertices, segments } = TRIANGLE

  /** The problems of the triangle when it is filled by these loops. */
  function withLoops(...loops: unknown[]) {
    return validateVectorNetwork({
      vertices,
      segments,
      regions: [{ windingRule: 'EVENODD', loops }]
    })
  }

  test('finds nothing wrong with one that leaves out handles and regions', () => {
    expect(validateVectorNetwork(TRIANGLE)).toEqual([])
    expect(validateVectorNetwork({ vertices, segments: [{ start: 0, end: 1 }] })).toEqual([])
  })

  test.each([
    [null, 'network must be an object'],
    ['a path', 'network must be an object'],
    [{ segments }, 'vertices must be an array'],
    [{ vertices }, 'segments must be an array'],
    [{ vertices, segments, regions: {} }, 'regions must be an array when provided']
  ])('%p is no network', (value, problem) => {
    expect(validateVectorNetwork(value)).toEqual([problem])
  })

  test('names every point and segment that is wrong', () => {
    const problems = validateVectorNetwork({
      vertices: [
        { x: 0, y: 0 },
        { x: 'a', y: 0 },
        { x: 0, y: Infinity }
      ],
      segments: [
        null,
        { start: 0.5, end: 1 },
        { start: -1, end: 3 },
        { start: 0, end: 1, tangentEnd: { x: 1 } }
      ]
    })
    expect(problems).toEqual([
      'vertex[1]: x and y must be finite numbers',
      'vertex[2]: x and y must be finite numbers',
      'segment[0] must be an object',
      'segment[1]: start and end must be integers',
      'segment[2]: start index -1 out of range',
      'segment[2]: end index 3 out of range',
      'segment[3]: tangentEnd must contain finite x and y numbers'
    ])
  })

  test('follows each loop, whichever way its segments run', () => {
    expect(withLoops([0, 1, 2])).toEqual([])
    expect(withLoops([2, 1, 0])).toEqual([])
    expect(withLoops([0])).toEqual([])
  })

  test('tells what is wrong with a loop', () => {
    expect(withLoops('all', [], [0, 7, -1], [1, 1])).toEqual([
      'region[0].loop[0] must be an array',
      'region[0].loop[1] must contain at least one segment',
      'region[0].loop[2]: segment index 7 out of range',
      'region[0].loop[2]: segment index -1 out of range',
      'region[0].loop[3] must not repeat segments'
    ])
  })

  test('refuses a loop that jumps, and regions without loops or a rule', () => {
    const { regions: _, ...open } = openPath([0, 0], [10, 0], [20, 0], [30, 0])
    const regions = [
      { windingRule: 'NONZERO', loops: [[0, 2]] },
      { windingRule: 'NONZERO', loops: [] },
      { windingRule: 'BOTH', loops: [[0, 1, 2]] },
      { windingRule: 'NONZERO' }
    ]
    expect(validateVectorNetwork({ ...open, regions })).toEqual([
      'region[0].loop[0] segments must form a continuous chain',
      'region[1]: loops must contain at least one loop',
      'region[2]: windingRule must be NONZERO or EVENODD',
      'region[3]: loops must be an array'
    ])
  })
})
