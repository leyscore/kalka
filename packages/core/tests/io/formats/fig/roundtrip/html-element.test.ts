import { expect, test } from 'bun:test'

import { add } from '#core-tests/helpers/sketch'

import { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

test('a layer keeps its HTML tag and classes in a .fig file, and one without has none', async () => {
  const graph = new SceneGraph()
  add(graph, 'FRAME', 'Nav', { htmlTag: 'nav', htmlClasses: ['site-nav'] })
  add(graph, 'TEXT', 'Title', { text: 'Hi', htmlTag: 'h1' })
  add(graph, 'FRAME', 'Plain')

  const saved = await reopen(graph)
  const element = (name: string) => {
    const { htmlTag, htmlClasses } = named(saved, name)
    return { htmlTag, htmlClasses }
  }
  expect(element('Nav')).toEqual({ htmlTag: 'nav', htmlClasses: ['site-nav'] })
  expect(element('Title').htmlTag).toBe('h1')
  expect(element('Plain')).toEqual({ htmlTag: null, htmlClasses: [] })
})

test('the CSS classes of a document come back from its .fig file', async () => {
  const graph = new SceneGraph()
  const cssClasses = [
    { name: 'btn', kind: 'box' as const, style: { cornerRadius: 999, opacity: 0.9 } },
    { name: 'lead', kind: 'text' as const, style: { fontSize: 20 } }
  ]
  graph.updateNode(graph.rootId, { cssClasses })
  const saved = await reopen(graph)
  expect(saved.getNode(saved.rootId)?.cssClasses).toEqual(cssClasses)
})
