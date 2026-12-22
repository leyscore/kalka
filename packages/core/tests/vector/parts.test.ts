import { expect, test } from 'bun:test'

import { extractSubNetwork, findConnectedComponents } from '#core/vector/parts'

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
