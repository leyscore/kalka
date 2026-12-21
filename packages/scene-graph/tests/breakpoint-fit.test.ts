import { describe, expect, test } from 'bun:test'

import { fitBreakpoint, SceneGraph } from '@kalka/scene-graph'

function page(width: number) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const root = graph.createNode('FRAME', pageId, {
    name: 'Home',
    width,
    height: 900,
    layoutMode: 'VERTICAL',
    paddingLeft: 80,
    paddingRight: 80,
    itemSpacing: 96
  })
  const nav = graph.createNode('FRAME', root.id, {
    name: 'Nav',
    width: width - 160,
    height: 64,
    layoutMode: 'HORIZONTAL'
  })
  graph.createNode('FRAME', nav.id, { name: 'Logo', width: 100, height: 32 })
  const links = graph.createNode('FRAME', nav.id, {
    name: 'Links',
    width: 260,
    height: 32,
    layoutMode: 'HORIZONTAL'
  })
  for (const text of ['Home', 'Pricing', 'Blog'])
    graph.createNode('TEXT', links.id, { text, width: 60, height: 20, fontSize: 14 })
  graph.createNode('FRAME', nav.id, { name: 'Button', width: 120, height: 40 })
  const heading = graph.createNode('TEXT', root.id, {
    text: 'Your files, everywhere',
    width: 900,
    height: 80,
    fontSize: 64
  })
  const cards = graph.createNode('FRAME', root.id, {
    name: 'Cards',
    width: width - 160,
    height: 300,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 24
  })
  for (const name of ['Free', 'Pro', 'Team'])
    graph.createNode('FRAME', cards.id, { name, width: 400, height: 300, layoutGrow: 1 })
  return { graph, root, nav, links, heading, cards }
}

/** No layout engine here: the sizes the test sets stand for the laid-out ones. */
const noLayout = () => undefined

describe('fitBreakpoint', () => {
  test('a phone scales type and padding down, drops the link row and stacks cards', () => {
    const { graph, root, links, heading, cards } = page(390)
    fitBreakpoint(graph, root.id, noLayout)
    expect(graph.getNode(heading.id)?.fontSize).toBe(40)
    expect(graph.getNode(root.id)?.paddingLeft).toBe(24)
    expect(graph.getNode(root.id)?.itemSpacing).toBe(32)
    expect(graph.getNode(links.id)?.visible).toBe(false)
    expect(graph.getNode(cards.id)?.layoutMode).toBe('VERTICAL')
    for (const card of graph.getChildren(cards.id)) expect(card.layoutAlignSelf).toBe('STRETCH')
  })

  test('a tablet keeps its links and wraps a row that does not fit', () => {
    const { graph, root, links, heading, cards } = page(810)
    graph.updateNode(cards.id, { width: 650 })
    for (const card of graph.getChildren(cards.id)) graph.updateNode(card.id, { layoutGrow: 0 })
    fitBreakpoint(graph, root.id, noLayout)
    expect(graph.getNode(heading.id)?.fontSize).toBe(51)
    expect(graph.getNode(links.id)?.visible).toBe(true)
    expect(graph.getNode(cards.id)?.layoutWrap).toBe('WRAP')
  })

  test('a layer wider than its column fills it', () => {
    const { graph, root, heading } = page(390)
    fitBreakpoint(graph, root.id, noLayout)
    expect(graph.getNode(heading.id)?.layoutAlignSelf).toBe('STRETCH')
  })
})
