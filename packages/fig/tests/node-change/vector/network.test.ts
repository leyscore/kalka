import { describe, expect, test } from 'bun:test'

import {
  buildStyleOverrideTable,
  decodeVectorNetworkBlob,
  encodePathCommandsBlob,
  encodeVectorNetworkBlob,
  nodeChangeToProps
} from '#fig/node-change/index'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

type Network = Parameters<typeof encodeVectorNetworkBlob>[0]

const STILL = { x: 0, y: 0 }
/** A straight line from each of these points to the next, by index. */
const lines = (...ends: number[]) =>
  ends.slice(1).map((end, index) => ({
    start: ends[index],
    end,
    tangentStart: { ...STILL },
    tangentEnd: { ...STILL }
  }))
const vector = (fields: object): NodeChange => ({ type: 'VECTOR', ...fields })

describe('the points and lines of a vector', () => {
  test('are read as they were written, with what mirrors their handles', () => {
    const network: Network = {
      vertices: [
        { x: 0, y: 0, handleMirroring: 'ANGLE' },
        { x: 10, y: 0, handleMirroring: 'NONE' }
      ],
      segments: lines(0, 1),
      regions: []
    }
    const { table, styleToId } = buildStyleOverrideTable(network)
    const blob = encodeVectorNetworkBlob(network, styleToId)
    expect(decodeVectorNetworkBlob(blob, table)).toEqual(network)
  })

  test('can end with an arrow, at that end only', () => {
    const network: Network = {
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 0, strokeCap: 'ARROW_EQUILATERAL' }
      ],
      segments: lines(0, 1),
      regions: []
    }
    const { table, styleToId } = buildStyleOverrideTable(network)
    const vectorData = { vectorNetworkBlob: 0, styleOverrideTable: table }
    const arrow = nodeChangeToProps(vector({ vectorData }), [
      encodeVectorNetworkBlob(network, styleToId)
    ])
    expect(arrow.strokeCap).toBe('NONE')
    const caps = arrow.vectorNetwork?.vertices.map(({ strokeCap }) => strokeCap)
    expect(caps).toEqual([undefined, 'ARROW_EQUILATERAL'])
  })

  test('say how their inside is filled, over what is said with the outline', () => {
    const corners = [STILL, { x: 10, y: 0 }, { x: 0, y: 10 }]
    const [first, ...others] = corners
    const outline = encodePathCommandsBlob([
      { type: 'M', ...first },
      ...others.map((point) => ({ type: 'L', ...point })),
      { type: 'Z' }
    ])
    const network = encodeVectorNetworkBlob({
      vertices: corners.map((point) => ({ ...point, handleMirroring: 'NONE' })),
      segments: lines(0, 1, 2, 0),
      regions: [{ windingRule: 'EVENODD', loops: [[0, 1, 2]] }]
    })
    const record = vector({
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }],
      vectorData: { vectorNetworkBlob: 1 }
    })
    const { fillGeometry } = nodeChangeToProps(record, [outline, network])
    expect(fillGeometry?.map(({ windingRule }) => windingRule)).toEqual(['EVENODD'])
  })
})
