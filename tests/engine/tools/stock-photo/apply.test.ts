import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'

import { applyPhoto } from '#core/tools/stock-photo/apply'
import type { StockPhotoProvider } from '#core/tools/stock-photo/providers'

import { Workbench } from '#tests/helpers/workbench'

type Type = SceneNode['type']

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const PHOTO = {
  url: `data:image/png;base64,${PNG_SIGNATURE.toBase64()}`,
  width: 1600,
  height: 900,
  photographer: 'Test Photographer',
  sourceId: 'photo-1'
}

/** Asks for a photo on a layer, from a provider that keeps the searches made. */
async function place(bench: Workbench, id: string, orientation?: 'landscape') {
  const searches: Array<Parameters<StockPhotoProvider['search']>> = []
  const provider: StockPhotoProvider = {
    name: 'test',
    search: async (...search) => {
      searches.push(search)
      return [PHOTO]
    }
  }
  const answer = await applyPhoto(bench.figma, provider, { id, query: 'mountain', orientation })
  return { answer, searches }
}

/** Checks that the layer got the photo. */
async function expectPlaced(bench: Workbench, id: string): Promise<void> {
  const { answer, searches } = await place(bench, id)
  expect(answer.error).toBeUndefined()
  expect(searches).toHaveLength(1)
  expect(bench.stored(id).fills[0]).toMatchObject({ type: 'IMAGE', imageScaleMode: 'FILL' })
}

/** Checks that the layer is refused without a search and left as it was, and gives the reason. */
async function expectRefused(bench: Workbench, id: string): Promise<string | undefined> {
  const fills = copyFills(bench.stored(id).fills)
  const { answer, searches } = await place(bench, id)
  expect(searches).toEqual([])
  expect(bench.stored(id).fills).toEqual(fills)
  expect(bench.graph.images.size).toBe(0)
  return answer.error
}

/** A network of straight lines through the points, closed into a region or left open. */
function lines(points: Array<[x: number, y: number]>, closed: boolean): Partial<SceneNode> {
  const flat = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
  const around = points.map((_, index) => index)
  const starts = closed ? around : around.slice(0, -1)
  return {
    vectorNetwork: {
      vertices: points.map(([x, y]) => ({ x, y })),
      segments: starts.map((start) => ({ start, end: (start + 1) % points.length, ...flat })),
      regions: closed ? [{ windingRule: 'NONZERO', loops: [around] }] : []
    }
  }
}

describe('a stock photo', () => {
  test.each<Type>([
    'FRAME',
    'COMPONENT',
    'INSTANCE',
    'RECTANGLE',
    'ROUNDED_RECTANGLE',
    'ELLIPSE',
    'STAR',
    'POLYGON'
  ])('fills an empty %s without moving it', async (type) => {
    const bench = new Workbench()
    const box = { x: 12, y: 24, width: 320, height: 180 }
    const id = bench.add(type, box)
    const { answer, searches } = await place(bench, id, 'landscape')

    expect(answer.error).toBeUndefined()
    expect(answer.photo).toMatchObject({ sourceId: 'photo-1', provider: 'test' })
    const size = { perPage: 3, orientation: 'landscape', targetDim: 320 }
    expect(searches).toEqual([['mountain', size as (typeof searches)[0][1]]])
    expect(bench.stored(id)).toMatchObject({
      ...box,
      fills: [{ type: 'IMAGE', imageScaleMode: 'FILL' }]
    })
    expect(bench.graph.images.size).toBe(1)
  })

  test('fills a drawing with a closed outline', async () => {
    const bench = new Workbench()
    const square = lines(
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100]
      ],
      true
    )
    await expectPlaced(bench, bench.add('VECTOR', { width: 100, height: 100, ...square }))
  })

  test('fills shapes combined into one, which are its children', async () => {
    const bench = new Workbench()
    const combined = bench.add('BOOLEAN_OPERATION', { width: 200, height: 120 })
    for (const type of ['RECTANGLE', 'ELLIPSE'] as const) bench.add(type, {}, combined)
    await expectPlaced(bench, combined)
  })
})

describe('a layer that cannot take a stock photo', () => {
  const RED = {
    type: 'SOLID',
    color: { r: 1, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  } as const

  test('is a drawing with an open outline', async () => {
    const bench = new Workbench()
    const id = bench.add('VECTOR', {
      name: 'Open',
      ...lines(
        [
          [0, 0],
          [100, 100]
        ],
        false
      )
    })
    expect(await expectRefused(bench, id)).toBe(
      '"Open" has no closed vector regions — use closed area geometry'
    )
  })

  test.each<Type>([
    'GROUP',
    'SECTION',
    'COMPONENT_SET',
    'TEXT',
    'LINE',
    'CONNECTOR',
    'SHAPE_WITH_TEXT'
  ])('is a %s', async (type) => {
    const bench = new Workbench()
    const reason = await expectRefused(bench, bench.add(type, { fills: [RED] }))
    expect(reason).toContain(`(${type}) is not a suitable stock photo target`)
  })

  test('is a page', async () => {
    const bench = new Workbench()
    const reason = await expectRefused(bench, bench.graph.getPages()[0].id)
    expect(reason).toContain('(CANVAS) is not a suitable stock photo target')
  })

  test.each<Type>(['FRAME', 'COMPONENT', 'INSTANCE'])('is a %s with content', async (type) => {
    const bench = new Workbench()
    const id = bench.add(type, { name: 'Card', fills: [RED] })
    const child = bench.add('RECTANGLE', {}, id)
    expect(await expectRefused(bench, id)).toBe(
      '"Card" has children — use a leaf image placeholder'
    )
    expect(bench.stored(id).childIds).toEqual([child])
  })
})
