import { describe, expect, test } from 'bun:test'

import * as Y from 'yjs'

import { SceneGraph, type Fill } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

import { decodeNodeFromYjs, syncEncodedNodeToYMap } from '@/app/collab/node-codec'

/** A layer's place in a room's document, and the same place as another person receives it. */
function sharedLayer() {
  const room = new Y.Doc()
  const layers = room.getMap<Y.Map<unknown>>('layers')
  const written = layers.set('layer', new Y.Map())
  const received = () => {
    const elsewhere = new Y.Doc()
    Y.applyUpdate(elsewhere, Y.encodeStateAsUpdate(room))
    const layer = elsewhere.getMap<Y.Map<unknown>>('layers').get('layer')
    if (!layer) throw new Error('The layer did not arrive')
    return decodeNodeFromYjs(layer)
  }
  return { written, received }
}

function document() {
  const graph = new SceneGraph()
  return { graph, page: graph.getPages()[0].id }
}

describe('a layer sent to a room', () => {
  test('leaves behind the picture of its text, which each person draws', () => {
    const { graph, page } = document()
    const { written, received } = sharedLayer()
    written.set('textPicture', Uint8Array.of(9))
    expect(received().textPicture).toBeNull()

    const title = graph.createNode('TEXT', page, { text: 'Hi', textPicture: Uint8Array.of(4) })
    syncEncodedNodeToYMap(title, written)
    expect(written.has('textPicture')).toBe(false)
    expect(received()).toMatchObject({ text: 'Hi', textPicture: null })
  })

  test('keeps what a copy of a component changes', () => {
    const { graph, page } = document()
    const copy = graph.createNode('INSTANCE', page)
    const instanceOverrides = {
      self: new Map<string, unknown>([['name', 'Card']]),
      descendants: new Map([['title', new Map<string, unknown>([['text', 'Hello']])]])
    }
    graph.setNodeFieldsRaw(copy.id, { instanceOverrides })

    const { written, received } = sharedLayer()
    syncEncodedNodeToYMap(copy, written)
    expect(received().instanceOverrides).toEqual(instanceOverrides)
  })

  test('keeps its outline as it was when sent', () => {
    const { graph, page } = document()
    const commandsBlob = Uint8Array.of(1, 2, 250)
    const shape = graph.createNode('ELLIPSE', page, {
      fillGeometry: [{ windingRule: 'EVENODD', commandsBlob }]
    })
    const { written, received } = sharedLayer()
    syncEncodedNodeToYMap(shape, written)
    commandsBlob.fill(0)

    const outline = [{ windingRule: 'EVENODD', commandsBlob: Uint8Array.of(1, 2, 250) }]
    expect(decodeNodeFromYjs(written).fillGeometry).toMatchObject(outline)
    expect(received()).toMatchObject({ fillGeometry: outline, strokeGeometry: [] })
  })
})

describe('a layer received from a room', () => {
  test('changes nothing of its component when an older Kalka lost what it changes', () => {
    const { written, received } = sharedLayer()
    written.set('instanceOverrides', { self: {}, descendants: {} })
    expect(received().instanceOverrides).toEqual({ self: new Map(), descendants: new Map() })
  })

  test('is known to come from a .fig file even when the rest of its origin is broken', () => {
    const { written, received } = sharedLayer()
    expect(received().source).toEqual(createDefaultSourceMetadata())
    written.set('source', { format: 'fig', fig: { rawNodeFields: 'broken' } })
    expect(received().source).toEqual({ ...createDefaultSourceMetadata(), format: 'fig' })
  })

  test('keeps the parts of its outline that can be drawn', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 }
    const paint = { type: 'SOLID', color: black, opacity: 1, visible: true } satisfies Fill
    const gradient = {
      ...paint,
      type: 'GRADIENT_LINEAR',
      opacity: 0.8,
      gradientStops: [
        { color: black, position: 0 },
        { color: { ...black, r: 1 }, position: 1 }
      ],
      gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    } satisfies Fill
    const broken = [
      null,
      'paint',
      { ...gradient, gradientStops: 'none' },
      { ...paint, type: 'NOISE', noiseSize: 'big' }
    ]
    const drawn = { windingRule: 'EVENODD', commandsBlob: Uint8Array.of(0) }

    const { written, received } = sharedLayer()
    written.set('fillGeometry', [
      { ...drawn, fills: [...broken, gradient, paint] },
      { ...drawn, commandsBlob: 'broken' }
    ])
    written.set('strokeGeometry', 'broken')
    expect(received()).toMatchObject({
      fillGeometry: [{ ...drawn, fills: [gradient, paint] }],
      strokeGeometry: []
    })
  })
})
