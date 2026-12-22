import { describe, expect, test } from 'bun:test'

import {
  buildStyleOverrideTable,
  decodeVectorNetworkBlob,
  encodeVectorNetworkBlob
} from '#fig/node-change/vector/network'

import type { VectorNetwork, VectorVertex } from '@kalka/scene-graph'

type Corner = [x: number, y: number, style?: Partial<VectorVertex>]

/** Points joined one to the next by straight lines. */
const path = (corners: Corner[], regions: VectorNetwork['regions'] = []): VectorNetwork => ({
  vertices: corners.map(([x, y, style]) => ({ x, y, handleMirroring: 'NONE', ...style })),
  segments: corners.slice(1).map((_, index) => ({
    start: index,
    end: index + 1,
    tangentStart: { x: 0, y: 0 },
    tangentEnd: { x: 0, y: 0 }
  })),
  regions
})

/** What is read of a network after it was written, with the styles of its points or without. */
function reread(network: VectorNetwork, withStyles = true): VectorNetwork {
  if (!withStyles) return decodeVectorNetworkBlob(encodeVectorNetworkBlob(network))
  const { table, styleToId } = buildStyleOverrideTable(network)
  return decodeVectorNetworkBlob(encodeVectorNetworkBlob(network, styleToId), table)
}

const SQUARE: Corner[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10]
]

describe('a path is read as it was written', () => {
  test.each<[string, VectorNetwork]>([
    ['nothing', path([])],
    ['a line', path(SQUARE.slice(0, 2))],
    ['many points, in order', path(Array.from({ length: 20 }, (_, i) => [i * 10, i * 5]))],
    ['a region', path(SQUARE, [{ windingRule: 'EVENODD', loops: [[0, 1, 2]] }])],
    [
      'regions of several loops',
      path(SQUARE, [
        { windingRule: 'NONZERO', loops: [[0, 1], [2]] },
        { windingRule: 'EVENODD', loops: [[0, 2]] }
      ])
    ]
  ])('%s', (_, network) => {
    expect(reread(network)).toEqual(network)
  })

  test('curves, whichever way their handles go', () => {
    const curve = path(SQUARE.slice(0, 2))
    curve.segments[0].tangentStart = { x: -200, y: 300 }
    curve.segments[0].tangentEnd = { x: 150, y: -100 }
    expect(reread(curve)).toEqual(curve)
  })

  test('points with decimals and signs, as precisely as 32 bits allow', () => {
    const [point] = reread(path([[-123.456, -999.999]])).vertices
    expect([point.x, point.y]).toEqual([-123.456, -999.999].map(Math.fround))
  })

  test('the same bytes each time', () => {
    const network = path(SQUARE)
    expect(encodeVectorNetworkBlob(network)).toEqual(encodeVectorNetworkBlob(network))
  })
})

describe('what is set on one point', () => {
  test.each<Partial<VectorVertex>>([
    { strokeCap: 'ARROW_EQUILATERAL' },
    { strokeCap: 'ARROW_LINES', handleMirroring: 'ANGLE' },
    { cornerRadius: 8, strokeJoin: 'ROUND' }
  ])('is read back on that point alone: %p', (style) => {
    const network = path([
      [0, 0],
      [50, 50, style],
      [100, 0],
      [100, 50, { cornerRadius: 4 }]
    ])
    expect(reread(network)).toEqual(network)
  })

  test('can be no radius, which keeps a point of a rounded layer sharp', () => {
    const network = path([
      [0, 0, { cornerRadius: 0 }],
      [100, 0]
    ])
    expect(buildStyleOverrideTable(network).table).toEqual([{ styleID: 1, cornerRadius: 0 }])
    expect(reread(network)).toEqual(network)
  })

  test('is only in the table of styles, not in the path itself', () => {
    const [point] = reread(path([[0, 0, { handleMirroring: 'ANGLE' }]]), false).vertices
    expect(point.handleMirroring).toBe('NONE')
  })
})

test('the low bit of the word of a region is its winding rule, below the id of its style', () => {
  const styled = (word: number) => {
    const blob = encodeVectorNetworkBlob(path([], [{ windingRule: 'NONZERO', loops: [] }]))
    // The three counts, of 4 bytes each, come first; there are no points nor lines.
    new DataView(blob.buffer).setUint32(12, word, true)
    return decodeVectorNetworkBlob(blob).regions[0].windingRule
  }
  // No file from Figma that we have shows the first case, which follows from the second.
  expect(styled(0b110)).toBe('EVENODD')
  expect(styled(0b111)).toBe('NONZERO')
})
