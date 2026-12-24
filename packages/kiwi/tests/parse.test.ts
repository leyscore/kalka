import { afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { deflateSync } from 'fflate'

import { setEngineEnabled } from '@kalka/engine'

import { figmaSchema, type FigPageManifestEntry } from '../src/fig'
import {
  createNodeChange,
  nodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '../src/fig/codec'
import { buildFigKiwi } from '../src/fig/container'
import { extractFigPageManifest } from '../src/fig/page-manifest'
import { decodeFigKiwiCanvas, deduplicateNodeChangePluginData } from '../src/fig/parse'

const DOCUMENT: NodeChange = { guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT' }

function page(localID: number, position: string, more?: Partial<NodeChange>): NodeChange {
  const parentIndex = { guid: { sessionID: 0, localID: 0 }, position }
  const guid = { sessionID: 0, localID }
  return { guid, type: 'CANVAS', name: `Page ${localID}`, parentIndex, ...more }
}

const layer = createNodeChange({
  sessionID: 1,
  localID: 5,
  parentSessionID: 0,
  parentLocalID: 1,
  type: 'RECTANGLE',
  name: 'Layer',
  x: 0,
  y: 0,
  width: 1,
  height: 1
})

const RECORDS = [
  page(1, 'b'),
  layer,
  DOCUMENT,
  page(2, 'a', { internalOnly: true }),
  page(3, 'c', { phase: 'REMOVED' }),
  page(4, 'd', { parentIndex: { guid: { sessionID: 9, localID: 9 }, position: 'd' } }),
  page(6, 'B', { name: undefined })
]

const PAGES: FigPageManifestEntry[] = [
  { sourceId: '0:6', name: 'Page', position: 'B', internalOnly: false },
  { sourceId: '0:2', name: 'Page 2', position: 'a', internalOnly: true },
  { sourceId: '0:1', name: 'Page 1', position: 'b', internalOnly: false }
]

const encoded = (records: NodeChange[]) =>
  encodeMessage(nodeChangesMessage(records, { sessionID: 1 }))
const canvas = (records: NodeChange[]) =>
  buildFigKiwi(deflateSync(getSchemaBytes()), encoded(records))

beforeAll(initCodec)
afterEach(() => setEngineEnabled(true))

describe('the pages of a file', () => {
  test.each([
    ['the engine', true],
    ['JavaScript alone', false]
  ])('are the document’s own, in order, read by %s', (_by, engine) => {
    setEngineEnabled(engine)

    expect(extractFigPageManifest(figmaSchema, encoded(RECORDS))).toEqual(PAGES)
  })

  test('are any there are when no document is among the records', () => {
    const records = RECORDS.filter((record) => record !== DOCUMENT)

    expect(extractFigPageManifest(figmaSchema, encoded(records)).map(({ name }) => name)).toEqual([
      'Page',
      'Page 2',
      'Page 1',
      'Page 4'
    ])
  })

  test('are none in a schema without Figma’s records', () => {
    expect(extractFigPageManifest({ package: null, definitions: [] }, encoded(RECORDS))).toEqual([])
  })
})

describe('a canvas', () => {
  test('tells its pages, then gives its records', () => {
    const told: FigPageManifestEntry[][] = []

    const { nodeChanges, blobs } = decodeFigKiwiCanvas(canvas(RECORDS), {
      onPages: (pages) => told.push(pages)
    })

    expect(told).toEqual([PAGES])
    expect(nodeChanges).toHaveLength(RECORDS.length)
    expect(nodeChanges[1]).toEqual(layer)
    expect(blobs).toEqual([])
  })

  test('opens even when its listener fails', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    const fail = () => {
      throw new Error('no room for tabs')
    }

    expect(decodeFigKiwiCanvas(canvas(RECORDS), { onPages: fail }).nodeChanges).toHaveLength(
      RECORDS.length
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  test('is refused when it is no container or has no records', () => {
    expect(() => decodeFigKiwiCanvas(Uint8Array.of(1, 2))).toThrow('Invalid fig-kiwi container')
    expect(() => decodeFigKiwiCanvas(canvas([]))).toThrow('No nodes found')
  })
})

test('plugin entries go only when every part of them repeats', () => {
  const entry = { pluginID: 'p', key: 'k', value: '1' }
  const relaunch = { pluginID: 'p', command: 'c', message: 'm', isDeleted: false }
  const record: NodeChange = {
    pluginData: [entry, { ...entry }, { ...entry, value: '2' }, { ...entry, key: 'j' }],
    pluginRelaunchData: [relaunch, { ...relaunch, isDeleted: true }, { ...relaunch }]
  }
  const distinct: NodeChange = { pluginData: [entry, { ...entry, value: '2' }] }
  const { pluginData } = distinct

  deduplicateNodeChangePluginData([record, distinct, {}])

  expect(record.pluginData).toEqual([entry, { ...entry, value: '2' }, { ...entry, key: 'j' }])
  expect(record.pluginRelaunchData).toEqual([relaunch, { ...relaunch, isDeleted: true }])
  expect(distinct.pluginData).toBe(pluginData)
})
