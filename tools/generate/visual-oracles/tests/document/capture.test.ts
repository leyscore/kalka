import { expect, test } from 'bun:test'

import { captureDocument, captureLayer, figmaCaptureScript } from '#visual/document/capture'

import { SceneGraph } from '@kalka/scene-graph'
import { colorToFill } from '@kalka/scene-graph/color'

function twoPages() {
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  graph.createNode('FRAME', first.id, { name: 'Only' })
  const second = graph.addPage('Second')
  const frame = graph.createNode('FRAME', second.id, { name: 'Outer', x: 10, y: 20 })
  graph.createNode('TEXT', frame.id, { name: 'Inner', text: 'Hello', x: 5, y: 5 })
  return { graph, frame }
}

test('leads each path with the page, so captures of a document line up', () => {
  const { graph } = twoPages()
  const nodes = captureDocument(graph, new Map())
  expect(nodes.map(({ path, name }) => [path.join(','), name])).toEqual([
    ['0', 'Page 1'],
    ['0,0', 'Only'],
    ['1', 'Second'],
    ['1,0', 'Outer'],
    ['1,0,0', 'Inner']
  ])
  expect(nodes[4]).toMatchObject({ text: 'Hello', x: 15, y: 25 })
  expect(captureDocument(graph, new Map())).toEqual(nodes)
})

test("names an instance's component by its id in the archive", () => {
  const { graph, frame } = twoPages()
  const component = graph.createNode('COMPONENT', frame.id, {})
  const instance = graph.createInstance(component.id, frame.id)
  if (!instance) throw new Error('no instance')
  expect(captureLayer(graph, instance.id, new Map([['7:1', component.id]]))[0].main).toBe('7:1')
  expect(captureLayer(graph, instance.id, new Map())[0].main).toBeNull()
})

test('describes visible paints with their opacity', () => {
  const graph = new SceneGraph()
  const red = colorToFill('#ff0000')
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [
      { ...red, opacity: 0.5 },
      { ...red, visible: false }
    ]
  })
  expect(captureLayer(graph, node.id, new Map())[0].fills).toEqual(['SOLID 255,0,0 50%'])
})

test('the Figma script takes the same capture', async () => {
  const layer = (id: string, children?: unknown[]) => ({
    id,
    type: 'FRAME',
    name: id,
    visible: true,
    absoluteTransform: [
      [1, 0, 3],
      [0, 1, 4]
    ],
    width: 10,
    height: 20,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 0.5 }, { type: 'IMAGE' }],
    strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, visible: false }],
    children
  })
  const root = layer('1:2', [layer('1:3')])
  const figma = { fileKey: 'key', getNodeByIdAsync: async () => root }
  const run = (key: string) =>
    new Function('figma', `return (async () => {${figmaCaptureScript(key, '1:2')}})()`)(figma)

  const node = {
    type: 'FRAME',
    visible: true,
    x: 3,
    y: 4,
    width: 10,
    height: 20,
    text: null,
    main: null,
    fills: ['SOLID 255,0,0 50%', 'IMAGE'],
    strokes: []
  }
  expect(await run('key')).toEqual({
    fileKey: 'key',
    rootId: '1:2',
    nodes: [
      { ...node, name: '1:2', path: [] },
      { ...node, name: '1:3', path: [0] }
    ]
  })
  expect(run('other')).rejects.toThrow('Wrong Figma document')
})
