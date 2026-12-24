import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import type { GeometryPath, VectorNetwork } from '@kalka/scene-graph'

import { regenerateFillGeometry, regionFillGeometry } from '#core/vector/fill-geometry'
import { geometryBlobToPath, vectorNetworkToPath } from '#core/vector/skia'

import { curve, line, network, square } from './networks'
import { drawnPath, recordingCanvasKit as ck } from './skia-double'

const SQUARE_OUTLINE = ['M0,0', 'L10,0', 'L10,10', 'L0,10', 'L0,0', 'Z']
const RED: GeometryPath['fills'] = [paintOf({ r: 1, g: 0, b: 0, a: 1 })]
const STORED: GeometryPath = {
  windingRule: 'NONZERO',
  commandsBlob: new Uint8Array([9]),
  fills: RED
}

function drawn(path: VectorNetwork) {
  return vectorNetworkToPath(ck, path).map(drawnPath)
}

function stored({ commandsBlob, windingRule }: GeometryPath) {
  return drawnPath(geometryBlobToPath(ck, commandsBlob, windingRule)).commands
}

function withoutRegions(path: VectorNetwork): VectorNetwork {
  return { ...path, regions: [] }
}

describe('drawing a path', () => {
  test('closes each filled region and draws the other segments apart', () => {
    const { vertices, segments, regions } = square()
    const path = {
      vertices: [...vertices, { x: 50, y: 50 }, { x: 90, y: 50 }],
      segments: [...segments, line(4, 5)],
      regions: [{ ...regions[0], windingRule: 'EVENODD' as const }]
    }
    expect(drawn(path)).toEqual([
      { commands: SQUARE_OUTLINE, fill: 'EVENODD' },
      { commands: ['M50,50', 'L90,50'], fill: null }
    ])
  })

  test('follows segments whichever way they were drawn', () => {
    const path = network(
      [
        [0, 0],
        [10, 0],
        [20, 5]
      ],
      [curve(1, 0, [-3, 1], [4, 2]), line(1, 2)]
    )
    expect(drawn(path)).toEqual([{ commands: ['M0,0', 'C4,2,7,1,10,0', 'L20,5'], fill: null }])
  })

  test('starts at each loose end, then draws what no run reached', () => {
    const path = network(
      [
        [0, 0],
        [1, 0],
        [5, 5],
        [6, 5]
      ],
      [line(2, 3), line(3, 2), line(0, 1)]
    )
    expect(drawn(path)[0].commands).toEqual(['M0,0', 'L1,0', 'M5,5', 'L6,5', 'M6,5', 'L5,5'])
  })

  test('an open square without a region is drawn round but not closed', () => {
    expect(drawn(withoutRegions(square()))).toEqual([
      { commands: SQUARE_OUTLINE.slice(0, -1), fill: null }
    ])
  })
})

describe('stored outlines', () => {
  test('one per region follows an edit and keeps its own fills', () => {
    const edited = square()
    edited.vertices[2] = { x: 14, y: 12 }
    edited.segments[0] = curve(0, 1, [3, 4], [0, 0])
    edited.regions[0].windingRule = 'EVENODD'
    const [outline] = regenerateFillGeometry(edited, [STORED])
    expect(outline).toMatchObject({ windingRule: 'EVENODD', fills: RED })
    expect(stored(outline)).toEqual(['M0,0', 'C3,4,10,0,10,0', 'L14,12', 'L0,10', 'L0,0', 'Z'])
  })

  test('carry no fills when their count no longer matches the regions', () => {
    const outlines = regenerateFillGeometry(square(), [STORED, STORED])
    expect(outlines).toHaveLength(1)
    expect(outlines[0].fills).toBeUndefined()
    expect(stored(outlines[0])).toEqual(SQUARE_OUTLINE)
  })

  test('of a path without regions are one open outline', () => {
    const open = withoutRegions(square())
    const [kept] = regenerateFillGeometry(open, [STORED])
    expect(kept.fills).toEqual(RED)
    expect(stored(kept)).toEqual(SQUARE_OUTLINE.slice(0, -1))
    const [fresh] = regenerateFillGeometry(open, [STORED, STORED])
    expect(fresh.fills).toBeUndefined()
    expect(regenerateFillGeometry(network([[0, 0]], []), [STORED, STORED])).toEqual([])
  })

  test('are not made up for a layer that had none', () => {
    expect(regenerateFillGeometry(square(), [])).toEqual([])
  })

  test('take the paints of their regions when they have some', () => {
    const { vertices, segments, regions } = square()
    const painted = { vertices, segments, regions: [{ ...regions[0], fills: RED }, regions[0]] }
    const [red, plain] = regionFillGeometry(painted)
    expect(red.fills).toBe(RED)
    expect('fills' in plain).toBe(false)
  })

  test('end at a command that is unknown or cut off', () => {
    const [{ commandsBlob }] = regionFillGeometry(square())
    const unknown = new Uint8Array([...commandsBlob.subarray(0, 9), 7, 0, 0])
    for (const blob of [unknown, commandsBlob.subarray(0, 12)]) {
      expect(drawnPath(geometryBlobToPath(ck, blob, 'EVENODD'))).toEqual({
        commands: ['M0,0'],
        fill: null
      })
    }
  })

  test('may hold quadratic curves, as letters do', () => {
    const numbers = new Uint8Array(new Float32Array([1, 2, 3, 4]).buffer)
    const path = geometryBlobToPath(ck, new Uint8Array([3, ...numbers]), 'NONZERO')
    expect(drawnPath(path)).toEqual({ commands: ['Q1,2,3,4'], fill: 'NONZERO' })
  })
})
