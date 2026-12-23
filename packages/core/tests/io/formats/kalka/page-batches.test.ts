import { expect, test } from 'bun:test'

import { readKalkaFolder, writeKalkaFolder, type KalkaFile } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

const ARTBOARDS = 30
const LAYERS_EACH = 80

/** A page of more layers than are written together, with kept markup after some artboards. */
function widePage(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const artboards = Array.from({ length: ARTBOARDS }, (_, index) => {
    const artboard = graph.createNode('FRAME', page.id, { name: `Screen ${index}`, x: index * 500 })
    for (let layer = 0; layer < LAYERS_EACH; layer++)
      graph.createNode('RECTANGLE', artboard.id, { name: `Layer ${layer}`, y: layer * 10 })
    return artboard.id
  })
  graph.updateNode(page.id, {
    keptHTML: [
      { after: null, html: '<!-- first -->' },
      ...artboards.map((after, index) => ({ after, html: `<!-- after ${index} -->` })),
      { after: '9:999', html: '<!-- after a layer that is gone -->' }
    ]
  })
  return graph
}

const asMap = (files: readonly KalkaFile[]) =>
  new Map(files.map((file) => [file.path, file.content]))

test('a page written a few artboards at a time keeps every layer and what stood between them', async () => {
  const graph = widePage()
  const files = asMap(await writeKalkaFolder(graph))
  const path = [...files.keys()].find((name) => name.endsWith('.html')) ?? ''
  const html = new TextDecoder().decode(files.get(path))

  const order = [...html.matchAll(/^ {2}(?:<!-- (.+) -->|<div [^>]*data-kalka-name="(.+?)")/gm)]
  expect(order.map((match) => match[1] ?? match[2])).toEqual([
    'first',
    ...Array.from({ length: ARTBOARDS }, (_, index) => [
      `Screen ${index}`,
      `after ${index}`
    ]).flat(),
    'after a layer that is gone'
  ])

  const read = readKalkaFolder(files)
  expect(read.nodeCount).toBe(graph.nodeCount)
  const again = asMap(await writeKalkaFolder(read))
  expect(new TextDecoder().decode(again.get(path))).toBe(html)
})
