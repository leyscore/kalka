import { describe, expect, test } from 'bun:test'

import { deflateSync } from 'fflate'
import { fromUint8Array } from 'js-base64'

import { buildKalkaClipboardHTML, parseKalkaClipboard } from '@kalka/core/clipboard'
import { SceneGraph } from '@kalka/scene-graph'

/** A copy as Kalka writes it, whatever it holds. */
function written(content: string): string {
  const data = fromUint8Array(deflateSync(new TextEncoder().encode(content)))
  return `<!--(kalka)${data}(/kalka)-->`
}

test('a copy holds its layers as they are', () => {
  const graph = new SceneGraph()
  const card = graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Card', x: 5, y: 6 })
  const { id, type, name, x, y } = card
  const copy = parseKalkaClipboard(buildKalkaClipboardHTML([card], graph))
  expect(copy?.nodes).toMatchObject([{ id, type, name, x, y }])
})

describe('a copy is ignored', () => {
  const layer = { id: '0:1', type: 'VECTOR', x: 0, y: 0 }
  const outline = { windingRule: 'NONZERO', commandsBlob: { 0: 1, 1: 300 } }

  test.each<[why: string, layer: object]>([
    ['a coordinate is text', { x: '5' }],
    ['a layer is of no known type', { type: 'WIDGET' }],
    ['a layer inside is broken', { type: 'FRAME', children: [{ id: 7 }] }],
    ['an outline is missing', { fillGeometry: [null] }],
    ['an outline holds more than bytes', { fillGeometry: [outline] }]
  ])('when %s', (_why, broken) => {
    const html = (look: object) =>
      written(JSON.stringify({ format: 'kalka/v1', nodes: [{ ...layer, ...look }] }))
    expect(parseKalkaClipboard(html({}))).not.toBeNull()
    expect(parseKalkaClipboard(html(broken))).toBeNull()
  })

  test.each([
    '{"format": "kalka/v1", "nodes": [',
    '{"format": "kalka/v2", "nodes": []}',
    '{"format": "kalka/v1", "nodes": {}}'
  ])('when it is %s', (content) => {
    expect(parseKalkaClipboard(written(content))).toBeNull()
  })
})
