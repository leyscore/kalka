import { describe, expect, test } from 'bun:test'

import { add, box, color, readFrom, shadow, solid } from '#core-tests/helpers/sketch'
import { pick } from 'es-toolkit/object'
import * as v from 'valibot'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { effectiveFigmaRawNodeFields, parseFigBuffer } from '@kalka/fig'
import { guidToString } from '@kalka/fig/node-change'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { named, reopen, savedRecords } from './reopen'

type RawFields = SceneNode['source']['fig']['rawNodeFields']

const ID = '4:500'

/** The record that the document saves for the layer that a file had with this id. */
async function savedRecord(graph: SceneGraph, id = ID): Promise<NodeChange> {
  const records = await savedRecords(graph)
  const record = records.find(({ guid }) => guid && guidToString(guid) === id)
  if (!record) throw new Error(`Nothing is saved as ${id}`)
  return record
}

/** A layer that a file had with fields of its own. */
function layerOfFile(type: SceneNode['type'], raw: RawFields, fields: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  return { graph, layer: readFrom(graph, add(graph, type, 'Layer', fields), ID, { raw }) }
}

describe('what Kalka does not draw stays in the file', () => {
  test.each<[string, SceneNode['type'], RawFields, Partial<SceneNode>?]>([
    [
      'the finer points of a text',
      'TEXT',
      {
        leadingTrim: 'CAP_HEIGHT',
        textDecorationStyle: 'WAVY',
        textDecorationFillPaints: [
          {
            type: 'PATTERN',
            color: color(1, 0, 0),
            opacity: 1,
            sourceNodeId: { sessionID: 4, localID: 900 }
          }
        ],
        textUnderlineOffset: { value: 2, units: 'PIXELS' },
        textDecorationThickness: { value: 1.5, units: 'PIXELS' },
        toggledOnOTFeatures: ['DLIG'],
        toggledOffOTFeatures: ['LIGA'],
        semanticWeight: 'BOLD',
        semanticItalic: 'ITALIC'
      },
      { text: 'Decorated', textDecoration: 'UNDERLINE' }
    ],
    [
      'the size that Figma gave to a text',
      'TEXT',
      {
        derivedTextData: { layoutSize: { x: 80, y: 20 }, derivedLines: [{ directionality: 'LTR' }] }
      },
      { text: 'Decorated' }
    ],
    [
      'grids, exports and prototypes',
      'FRAME',
      {
        layoutGrids: [
          {
            type: 'MIN',
            axis: 'X',
            visible: true,
            numSections: 12,
            offset: 16,
            sectionSize: 64,
            gutterSize: 24,
            color: color(1, 0, 0, 0.125),
            pattern: 'STRIPES'
          }
        ],
        exportSettings: [
          {
            suffix: '@2x',
            imageType: 'PNG',
            constraint: { type: 'CONTENT_SCALE', value: 2 },
            contentsOnly: true,
            useAbsoluteBounds: false
          }
        ],
        prototypeStartNodeID: { sessionID: 4, localID: 900 },
        transitionInfo: { type: 'DISSOLVE', duration: 0.25 }
      }
    ],
    [
      'an effect that Kalka has not',
      'RECTANGLE',
      {
        effects: [
          {
            type: 'REPEAT',
            visible: true,
            offset: { x: 24, y: 0 },
            radius: 0,
            spread: 0,
            count: 3,
            repeatType: 'LINEAR',
            axis: 'X'
          }
        ]
      },
      { effects: [shadow(2, 4)] }
    ]
  ])('%s', async (_, type, raw, fields) => {
    expect(await savedRecord(layerOfFile(type, raw, fields).graph)).toMatchObject(raw)
  })

  test('the bytes of a vector, which are not written anew from its points', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5])
    const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    const { graph } = layerOfFile(
      'VECTOR',
      {
        vectorData: {
          normalizedSize: { x: 0, y: 0 },
          vectorNetworkBlob: { __kalkaFigmaBlob: bytes }
        }
      },
      {
        vectorNetwork: {
          vertices: [
            { x: 0, y: 0 },
            { x: 100, y: 0 }
          ],
          segments: [{ start: 0, end: 1, ...straight }],
          regions: []
        }
      }
    )
    const { nodeChanges, blobs } = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
    const saved = nodeChanges.find(({ name }) => name === 'Layer')
    expect(saved?.vectorData).toMatchObject({ normalizedSize: { x: 0, y: 0 } })
    const { vectorNetworkBlob } = v.parse(
      v.object({ vectorNetworkBlob: v.number() }),
      saved?.vectorData
    )
    expect(blobs[vectorNetworkBlob]).toEqual(bytes)
  })

  test('the strokes and backgrounds of the document and its pages, and the order of layers', async () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    const root = graph.getNode(graph.rootId) ?? page
    const strokes = { strokeJoin: 'BEVEL', strokeWeight: 0 }
    const background = {
      backgroundColor: color(0.9750000238418579, 0.9750000238418579, 0.9750000238418579),
      backgroundPaints: [solid(0.5, 0.75, 1)]
    }
    readFrom(graph, root, null, { raw: strokes })
    readFrom(graph, page, '4:463', { orderKey: '~"', raw: { ...strokes, ...background } })
    graph.setNodeFieldsRaw(page.id, {
      guides: [
        { id: 'x', axis: 'x', position: 42 },
        { id: 'y', axis: 'y', position: 84 }
      ]
    })
    const orderKeys = { '4:4812': '~~~~~~~~~~1', '4:4813': '~~~~~~~~~~3' }
    for (const [id, orderKey] of Object.entries(orderKeys))
      readFrom(graph, add(graph, 'COMPONENT', id), id, { orderKey })

    expect(await savedRecord(graph, '0:0')).toMatchObject(strokes)
    const canvas = await savedRecord(graph, '4:463')
    expect(canvas).toMatchObject({ ...strokes, ...background })
    expect(canvas.parentIndex?.position).toBe('~"')
    expect(canvas.guides).toEqual([
      { axis: 'X', offset: 42 },
      { axis: 'Y', offset: 84 }
    ])
    // The places of layers may be new ones, in the same order.
    const [first = '', second = ''] = await Promise.all(
      Object.keys(orderKeys).map(async (id) => (await savedRecord(graph, id)).parentIndex?.position)
    )
    expect(first).not.toBe('')
    expect(first < second).toBe(true)
  })
})

describe('what was edited is saved in place of what the file had', () => {
  test('its size and paint', async () => {
    const graph = new SceneGraph()
    const layer = add(graph, 'RECTANGLE', 'Layer', {
      ...box(10, 20, 100, 50),
      fills: [solid(0, 0, 1)]
    })
    readFrom(graph, layer, ID, {
      size: { x: 80, y: 40 },
      transform: { m00: 1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 2 },
      raw: { fillPaints: [solid(1, 0, 0)] }
    })
    const edit = { x: 30, width: 120, fills: [solid(0, 1, 0)] }
    graph.updateNode(layer.id, edit)
    expect(named(await reopen(graph), 'Layer')).toMatchObject(edit)
  })

  test('limits of its size that it has no more', async () => {
    const { graph, layer } = layerOfFile('FRAME', {
      minSize: { value: { x: 120, y: 80 } },
      maxSize: { value: { x: 500, y: Number.POSITIVE_INFINITY } }
    })
    const { minSize, maxSize } = await savedRecord(graph)
    expect([minSize, maxSize]).toEqual([undefined, undefined])
    expect(Object.keys(layer.source.fig.rawNodeFields)).toEqual(['minSize', 'maxSize'])
  })

  test('the axes of its font', async () => {
    const { graph, layer } = layerOfFile(
      'TEXT',
      { fontVariations: [{ axisName: 'wght', value: 900 }] },
      { text: 'Axis', fontVariations: [{ axis: 'wght', value: 400 }] }
    )
    graph.updateNode(layer.id, { fontVariations: [{ axis: 'wght', value: 650 }] })
    // A tag is the four letters of the axis as one number.
    const wght = Buffer.from('wght').readUInt32BE()
    expect((await savedRecord(graph)).fontVariations).toEqual([
      { axisTag: wght, axisName: 'wght', value: 650 }
    ])
  })

  const geometry = [{ windingRule: 'NONZERO', commands: [] }]
  test.each<[string, RawFields, Partial<SceneNode>, stale: string]>([
    [
      'a fill',
      {
        fillPaints: [{ type: 'SOLID' }],
        layoutGrids: [{ type: 'MIN', axis: 'X', visible: true }],
        exportSettings: [{ suffix: '@2x' }],
        prototypeInteractions: [{ trigger: 'ON_CLICK' }]
      },
      { fills: [solid(0.25, 0.5, 0.75)] },
      'fillPaints'
    ],
    ['an effect', { effects: [{ type: 'NOISE' }] }, { effects: [shadow(4, 8)] }, 'effects'],
    [
      'the weight of each side',
      { fillGeometry: geometry, strokeGeometry: geometry },
      {
        independentStrokeWeights: true,
        borderTopWeight: 2,
        borderRightWeight: 4,
        borderBottomWeight: 6,
        borderLeftWeight: 8
      },
      'strokeGeometry'
    ],
    [
      'an axis of the font',
      { fontVariations: [{ axisName: 'wght', value: 900 }] },
      { fontVariations: [{ axis: 'wght', value: 650 }] },
      'fontVariations'
    ]
  ])('%s, and nothing else that the file had', (_, raw, edit, stale) => {
    const { graph, layer } = layerOfFile('FRAME', raw)
    graph.updateNode(layer.id, edit)
    const others = Object.keys(raw).filter((field) => field !== stale)
    expect(effectiveFigmaRawNodeFields(layer)).toEqual(pick(raw, others))
    // The layer still knows what the file had, for when the edit is undone.
    expect(layer.source.fig.rawNodeFields).toEqual(raw)
  })
})

describe('the id of a layer in the file', () => {
  async function savedIds(graph: SceneGraph) {
    const bytes = await exportFigFile(graph)
    const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
    const idOf = (name: string) => {
      const guid = nodeChanges.find((change) => change.name === name)?.guid
      if (!guid) throw new Error(`${name} is saved without an id`)
      return guidToString(guid)
    }
    return { bytes, idOf }
  }

  test.each([
    ['this document was opened again', true],
    ['this document was saved once', false]
  ])('stays when another layer comes before it, after %s', async (_, opens) => {
    const graph = new SceneGraph()
    add(graph, 'FRAME', 'Card')
    const { bytes, idOf } = await savedIds(graph)
    const later = opens ? await parseFigFile(bytes.slice().buffer) : graph
    const first = add(later, 'RECTANGLE', 'First')
    later.reorderChild(first.id, later.getPages()[0].id, 0)

    const { idOf: laterIdOf } = await savedIds(later)
    expect(laterIdOf('Card')).toBe(idOf('Card'))
    expect(laterIdOf('First')).not.toBe(idOf('Card'))
  })

  test('is the one that it was opened with, even if a new layer has that id here', async () => {
    let next = 0
    const graph = new SceneGraph(() => `9:${++next}`)
    const created = add(graph, 'FRAME', 'Created')
    readFrom(graph, add(graph, 'FRAME', 'Opened'), created.id)
    const { idOf } = await savedIds(graph)
    expect(idOf('Opened')).toBe(created.id)
    expect(idOf('Created')).not.toBe(created.id)
  })
})
