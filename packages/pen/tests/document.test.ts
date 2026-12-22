import { expect, test } from 'bun:test'

import type { NodeType } from '@kalka/scene-graph'

import { repoPath } from '#tests/helpers/paths'

import { parsePenFile, readPenFile, type PenNode } from '../src'
import { importNodes, layer } from './import'

const fixture = (name: string) => Bun.file(repoPath(`tests/fixtures/${name}.pen`)).text()

test('a design with themes and variables keeps its tree, its names and its modes', async () => {
  const graph = parsePenFile(await fixture('pencil_simple'))
  const layers = [...graph.getAllNodes()]
  const [collection] = graph.variableCollections.values()

  expect(collection.modes.map(({ name }) => name)).toEqual(['Light', 'Dark'])
  expect(collection.variableIds).toHaveLength(graph.variables.size)
  expect(layers.filter(({ type }) => type === 'TEXT')).toHaveLength(20)
  expect(layers.filter(({ type }) => type === 'VECTOR')).toHaveLength(4)
  expect(graph.getPages()).toHaveLength(1)
})

test('a file reads as its text does', async () => {
  const text = await fixture('pencil_button')

  const graph = await readPenFile(new File([text], 'button.pen'))

  const button = layer(graph, 'T3Um0')
  expect(button).toMatchObject({ type: 'COMPONENT', name: 'Button/Large/Default', itemSpacing: 6 })
  expect(button.childIds).toEqual(parsePenFile(text).getNode('T3Um0')?.childIds ?? [])
  expect(layer(graph, 'NWqkO').vectorNetwork?.vertices.length).toBeGreaterThan(2)
})

test.each([
  ['frame', 'FRAME'],
  ['rectangle', 'RECTANGLE'],
  ['ellipse', 'ELLIPSE'],
  ['text', 'TEXT'],
  ['icon_font', 'TEXT'],
  ['path', 'VECTOR'],
  ['ref', 'INSTANCE'],
  ['something_new', 'FRAME']
] satisfies Array<[string, NodeType]>)(
  'a node of type %s becomes a layer of type %s',
  (type, expected) => {
    expect(layer(importNodes([{ id: 'node', type }]), 'node').type).toBe(expected)
  }
)

test('the page is named after the first node, and prompts are left out', () => {
  const nodes: PenNode[] = [
    { id: 'home', type: 'frame', name: 'Home' },
    { id: 'ask', type: 'prompt', content: 'Make it pop' }
  ]
  const graph = importNodes(nodes)

  const [page] = graph.getPages(true)
  expect(page.name).toBe('Home')
  expect(page.childIds).toEqual(['home'])
  expect(
    importNodes([])
      .getPages()
      .map(({ name }) => name)
  ).toEqual(['Page 1'])
})

test.each(['[]', 'null', '{"version":"1"}', '{"children":{}}'])('%s is no document', (json) => {
  expect(() => parsePenFile(json)).toThrow('Not a .pen document')
})
