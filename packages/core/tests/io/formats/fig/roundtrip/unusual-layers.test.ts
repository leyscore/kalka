import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { resolveGeometryPaths } from '@kalka/fig/node-change'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

const POINT = new Uint8Array([0])

// What Figma writes another way than the graph has it, so each could come back as something else.
const LAYERS: Array<[string, SceneNode['type'], Partial<SceneNode>]> = [
  [
    'a border that is set up but not drawn',
    'RECTANGLE',
    { strokeWeight: 5, strokeAlign: 'OUTSIDE' }
  ],
  ['a border left as it comes', 'RECTANGLE', { strokeWeight: 1, strokeAlign: 'INSIDE' }],
  [
    'a shape with a hole',
    'VECTOR',
    {
      fillGeometry: [{ windingRule: 'EVENODD', commandsBlob: POINT }],
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: POINT }]
    }
  ]
]

async function reopened(graph: SceneGraph): Promise<SceneNode[]> {
  const { buffer } = Uint8Array.from(await exportFigFile(graph))
  return [...(await parseFigFile(buffer)).getAllNodes()]
}

test.each(LAYERS)('%s is the same in a saved file', async (name, type, fields) => {
  const graph = new SceneGraph()
  graph.createNode(type, graph.getPages()[0].id, { name, strokes: [], ...fields })

  const layer = (await reopened(graph)).find((node) => node.name === name)

  expect(layer).toMatchObject({ type, strokes: [], ...fields })
})

test('a group in a saved file is still a group, not the frame Figma writes it as', async () => {
  const graph = new SceneGraph()
  const group = graph.createNode('GROUP', graph.getPages()[0].id, { name: 'Pair', width: 100 })
  graph.createNode('RECTANGLE', group.id, { name: 'One', width: 50 })

  const layers = await reopened(graph)

  const pair = layers.find(({ name }) => name === 'Pair')
  expect(pair?.type).toBe('GROUP')
  expect(layers.find(({ name }) => name === 'One')?.parentId).toBe(pair?.id ?? '')
})

test("Figma's odd winding is the even-odd one here", () => {
  const [path] = resolveGeometryPaths([{ windingRule: 'ODD', commandsBlob: 0 }], [POINT])
  expect(path.windingRule).toBe('EVENODD')
})
