import { describe, expect, test } from 'bun:test'

import {
  defaultPageTitle,
  imageDescription,
  imageDescriptionChange,
  MAX_DETAIL,
  pageDetails,
  pageDetailsChange,
  SceneGraph,
  siteDetails,
  siteDetailsChange,
  siteOrigin
} from '@kalka/scene-graph'

const layerOf = (graph: SceneGraph) =>
  graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Home' })

describe('what a design says of itself', () => {
  test('is kept as one line of a bounded length, and an empty detail goes', () => {
    const graph = new SceneGraph()
    const { id } = layerOf(graph)
    const say = (changes: Parameters<typeof pageDetailsChange>[1]) => {
      const screen = graph.getNode(id)
      if (screen) graph.updateNode(id, pageDetailsChange(screen, changes))
      return pageDetails(graph.getNode(id) ?? layerOf(graph))
    }
    expect(say({ title: '  A bike\n shop ' })).toEqual({ title: 'A bike shop' })
    expect(say({ description: 'x'.repeat(2 * MAX_DETAIL) }).description).toHaveLength(MAX_DETAIL)
    expect(say({ title: ' ', description: '' })).toEqual({})
    expect(graph.getNode(id)?.pluginData).toEqual([])
  })

  test('of the whole site is on the document', () => {
    const graph = new SceneGraph()
    graph.updateNode(graph.rootId, siteDetailsChange(graph, { name: 'Acme', language: 'fr' }))
    graph.updateNode(graph.rootId, siteDetailsChange(graph, { language: '' }))
    expect(siteDetails(graph)).toEqual({ name: 'Acme' })
  })

  test('tells an image that only decorates from one nobody described', () => {
    const layer = layerOf(new SceneGraph())
    const described = (words: string | undefined) =>
      imageDescription({ ...layer, ...imageDescriptionChange(layer, words) })
    expect(imageDescription(layer)).toBeUndefined()
    expect(described('')).toBe('')
    expect(described('A red bike')).toBe('A red bike')
    expect(described(undefined)).toBeUndefined()
  })
})

test('a page without a title is called by its screen and its site', () => {
  expect(defaultPageTitle('Home', true, {})).toBe('Home')
  expect(defaultPageTitle('Home', true, { name: 'Acme' })).toBe('Acme')
  expect(defaultPageTitle('Prices', false, { name: 'Acme' })).toBe('Prices | Acme')
})

test('the address of a site is read as people write it', () => {
  expect(siteOrigin('acme.com')).toBe('https://acme.com')
  expect(siteOrigin(' http://Acme.com/shop/ ')).toBe('http://acme.com/shop')
  for (const wrong of [undefined, '', 'acme', 'ftp://acme.com', 'not an address'])
    expect(siteOrigin(wrong)).toBeUndefined()
})
