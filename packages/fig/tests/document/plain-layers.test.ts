import { describe, expect, test } from 'bun:test'

import { parseFigBuffer } from '#fig/archive'
import { createArchiveDocumentReader, RECORD_HEADER_FIELDS } from '#fig/document/read'

import { FigReader } from '@kalka/engine'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { packUsualFields, SceneGraph } from '@kalka/scene-graph'

import { figArchiveOf } from '../helpers/fig-fixtures'

const guid = (localID: number) => ({ sessionID: 1, localID })
const inside = (parent: number, position: string) => ({ guid: guid(parent), position })
const size = { x: 10, y: 10 }

/** A page with a plain frame, one that names a shared style, one inside of which a layer does. */
const RECORDS = [
  { guid: guid(0), type: 'DOCUMENT', name: 'Document' },
  { guid: guid(1), type: 'CANVAS', name: 'Page', parentIndex: inside(0, 'a') },
  { guid: guid(2), type: 'FRAME', name: 'Plain', size, parentIndex: inside(1, 'a') },
  {
    guid: guid(3),
    type: 'TEXT',
    name: 'Label',
    size,
    parentIndex: inside(2, 'b'),
    textData: {
      characters: 'Go now',
      characterStyleIDs: [0, 0, 0, 1, 1, 1],
      styleOverrideTable: [{ styleID: 1, fontSize: 20 }]
    }
  },
  { guid: guid(4), type: 'RECTANGLE', name: 'First', size, parentIndex: inside(2, 'a') },
  {
    guid: guid(5),
    type: 'FRAME',
    name: 'Styled',
    size,
    parentIndex: inside(1, 'b'),
    styleIdForFill: { guid: guid(9) }
  },
  { guid: guid(6), type: 'FRAME', name: 'Holds one', size, parentIndex: inside(1, 'c') },
  {
    guid: guid(7),
    type: 'RECTANGLE',
    name: 'Styled',
    size,
    parentIndex: inside(6, 'a'),
    styleIdForFill: { guid: guid(9) }
  },
  { guid: guid(8), type: 'ELLIPSE', name: 'Last', size, parentIndex: inside(1, 'd') }
] as NodeChange[]

const PAGE = '1:1'
const TOP = ['1:2', '1:5', '1:6', '1:8']

async function plainLayers(records: NodeChange[] = RECORDS) {
  const file = await figArchiveOf(records, [])
  const { plainLayers: reader } = createArchiveDocumentReader(new Uint8Array(file).slice().buffer)
  if (!reader) throw new Error('Expected the engine')
  return reader
}

type Reader = Awaited<ReturnType<typeof plainLayers>>

function read(reader: Reader, limit: number, isTaken: (id: string) => boolean = () => false) {
  const { groups, left } = reader.find(PAGE, TOP, limit, isTaken)
  expect(groups.length).toBeLessThan(2)
  if (groups.length === 0) return { taken: [], left }
  const converted = reader.convert('page', groups[0])
  return { ...converted, left: [...left, ...converted.left] }
}

describe('top-level layers that need only their own records', () => {
  test('are read packed, and the others left', async () => {
    const reader = await plainLayers()
    const { packed, taken, left } = read(reader, Infinity)
    expect(taken).toEqual(['1:2', '1:8'])
    expect(left).toEqual(['1:5', '1:6'])
    if (!packed) throw new Error('Expected layers')
    expect(packed.ids).toEqual(['1:2', '1:4', '1:3', '1:8'])

    const graph = new SceneGraph()
    graph.enableNodePacking()
    graph.createNodeWithId('page', 'CANVAS', graph.rootId, { name: 'Page' })
    graph.loadPackedNodes(packed)
    expect(graph.getNode('1:2')).toMatchObject({ parentId: 'page', childIds: ['1:4', '1:3'] })
    expect(graph.getNode('1:3')?.styleRuns).toEqual([
      { start: 3, length: 3, style: { fontSize: 20 } }
    ])
  })

  test('stop at the limit, without saying the rest were left out', async () => {
    const reader = await plainLayers()
    const { taken, left } = read(reader, 3)
    expect([taken, left]).toEqual([['1:2'], []])
  })

  test('come in groups of about a size', async () => {
    const reader = await plainLayers()
    const { groups } = reader.find(PAGE, TOP, Infinity, () => false, 2)
    expect(groups.map(({ ids }) => ids)).toEqual([['1:2', '1:4', '1:3'], ['1:8']])
    expect(groups.map(({ roots }) => [...roots.values()])).toEqual([['1:2'], ['1:8']])
    expect(reader.convert('page', groups[1]).packed?.ids).toEqual(['1:8'])
  })

  test('are left where one of their ids is taken', async () => {
    const reader = await plainLayers()
    const { packed, taken } = read(reader, Infinity, (id) => id === '1:3')
    expect(taken).toEqual(['1:8'])
    expect(packed?.ids).toEqual(['1:8'])
  })

  test('are all left where the page starts its prototype at one', async () => {
    const records = RECORDS.map((record) =>
      record.type === 'CANVAS' ? { ...record, prototypeStartNodeID: guid(2) } : record
    )
    const reader = await plainLayers(records)
    const { packed, left } = read(reader, Infinity)
    expect(packed).toBeUndefined()
    expect(left).toEqual(TOP)
  })

  test('are left where the engine cannot convert one, with all it holds', async () => {
    // A width bound to two numbers and no variable, which no conversion reads.
    const number = { dataType: 'FLOAT', value: { floatValue: 2 } }
    const expression = { expressionFunction: 'MULTIPLY', expressionArguments: [number, number] }
    const refused = {
      ...RECORDS[4],
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'WIDTH',
            variableData: { dataType: 'EXPRESSION', value: { expressionValue: expression } }
          }
        ]
      }
    } as NodeChange
    const file = await figArchiveOf(RECORDS.with(4, refused), [])
    const { records } = parseFigBuffer(new Uint8Array(file).slice().buffer, {
      headers: {
        NodeChange: RECORD_HEADER_FIELDS
      }
    })
    if (!records) throw new Error('Expected records')
    const { schema, message, start } = records
    const reader = FigReader.open({
      schema,
      message,
      blobs: [],
      usual: packUsualFields(['FRAME', 'RECTANGLE', 'ELLIPSE'])
    })
    const places = [
      { start: start(2), parent: -1 },
      { start: start(4), parent: 0 },
      { start: start(8), parent: -1 }
    ]
    const layers = reader?.layers('page', places)
    expect(layers?.failed).toEqual([0])

    const graph = new SceneGraph()
    graph.enableNodePacking()
    graph.createNodeWithId('page', 'CANVAS', graph.rootId, { name: 'Page' })
    if (!layers) throw new Error('Expected the engine')
    graph.loadPackedNodes({
      ids: ['1:8'],
      parentIds: ['page'],
      batch: layers.batch,
      overrides: new Map(),
      objects: new Map()
    })
    expect(graph.getNode('1:8')).toMatchObject({ type: 'ELLIPSE', name: 'Last' })
    reader?.dispose()
  })
})
