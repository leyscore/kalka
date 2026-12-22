import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

test('new text leaves the path the old one was drawn on, and keeps its box', () => {
  const graph = new SceneGraph()
  const textPathBox = { x: 0, y: 0, width: 80, height: 80 }
  const { id } = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Around',
    textPathBox,
    textPathData: {
      network: { vertices: [], segments: [], regions: [] },
      normalizedSize: { x: 1, y: 1 },
      tValue: 0,
      forward: true
    },
    derivedTextGlyphs: [{ commandsBlob: new Uint8Array(8), x: 0, y: 0, fontSize: 12, rotation: 1 }]
  })

  graph.updateNode(id, { text: 'Straight' })

  expect(graph.getNode(id)).toMatchObject({
    textPathBox,
    textPathData: null,
    derivedTextGlyphs: null
  })
})
