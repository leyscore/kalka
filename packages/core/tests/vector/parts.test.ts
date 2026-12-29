import { expect, test } from 'bun:test'

import type { VectorNetwork } from '@kalka/scene-graph'

import { closedSegments, extractSubNetwork, findConnectedComponents } from '#core/vector/parts'

import { line, network } from './networks'

/** A filled triangle, a separate line and a lone point. */
const PIECES = network(
  [
    [0, 0],
    [10, 0],
    [0, 10],
    [50, 50],
    [60, 50],
    [90, 90]
  ],
  [line(3, 4), line(0, 1), line(1, 2), line(2, 0)],
  [1, 2, 3]
)

test('separate pieces of a path, lone points included', () => {
  const pieces = findConnectedComponents(PIECES).map((piece) => piece.toSorted((a, b) => a - b))
  expect(pieces).toEqual([[0, 1, 2], [3, 4], [5]])
  expect(findConnectedComponents(network([], []))).toEqual([])
})

test('a piece on its own keeps its segments and fill, renumbered', () => {
  const triangle = extractSubNetwork(PIECES, [2, 0, 1])
  expect(triangle.vertices[0]).toEqual({ x: 0, y: 10 })
  expect(triangle.segments).toEqual([line(1, 2), line(2, 0), line(0, 1)])
  expect(triangle.regions[0].loops).toEqual([[0, 1, 2]])
  expect(extractSubNetwork(PIECES, [0, 1]).regions).toEqual([])
})

test('segments make closed outlines where they go round and pair up at every point', () => {
  const places = (segments: VectorNetwork['segments']) => {
    const vertices = Array.from({ length: 8 }, (_, x) => ({ x, y: 0 }))
    const closed = closedSegments({ vertices, segments })
    return [...segments.keys()].filter((index) => closed.has(segments[index]))
  }
  const triangle = [line(0, 1), line(2, 1), line(2, 0)]
  expect(places(PIECES.segments)).toEqual([1, 2, 3])
  // Joined to a second loop, made of two segments, by a line; then with a tail and a loop on it.
  expect(places([line(2, 3), ...triangle, line(3, 4), line(4, 3)])).toEqual([1, 2, 3, 4, 5])
  expect(places([...triangle, line(5, 0), line(5, 5)])).toEqual([0, 1, 2, 4])
  // Two triangles with a side in common: three segments meet at its ends.
  expect(places([...triangle, line(0, 3), line(3, 1), line(6, 7), line(7, 6)])).toEqual([5, 6])
  expect(places([])).toEqual([])
})
