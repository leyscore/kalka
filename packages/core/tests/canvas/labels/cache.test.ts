import { expect, test } from 'bun:test'

import { SceneGraph, withIcon } from '@kalka/scene-graph'

import { LabelCache } from '#core/canvas/labels/cache'

test('icons on the page go untitled, while frames beside them keep their names', () => {
  const { graph, pageId, frame, cache, read } = labelledPage()
  const titled = () => cache.getAllFrames().map(({ nodeId }) => nodeId)
  const icon = graph.createNode('FRAME', pageId, { width: 24, height: 24 })
  read()
  expect(titled()).toEqual([frame.id, icon.id])

  graph.updateNode(icon.id, { pluginData: withIcon(icon, { name: 'lucide:star' }) })
  read()
  expect(titled()).toEqual([frame.id])
})

test('labels are found in drawing order wherever they are nested', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const section = graph.createNode('SECTION', pageId).id
  const inner = graph.createNode('SECTION', section).id
  const titled = graph.createNode('FRAME', inner).id
  const frame = graph.createNode('FRAME', pageId).id
  const nestedFrame = graph.createNode('FRAME', frame).id
  const set = graph.createNode('COMPONENT_SET', nestedFrame).id
  const variant = graph.createNode('COMPONENT', set).id
  const hidden = graph.createNode('FRAME', pageId, { visible: false }).id
  graph.createNode('COMPONENT_SET', hidden)
  const otherPage = graph.addPage('Other').id
  graph.createNode('COMPONENT', otherPage)

  const cache = new LabelCache()
  cache.update(graph, pageId)

  const found = (kind: 'section' | 'component' | 'frame') => cache.layers(kind, graph)
  expect(found('section')).toEqual([
    { nodeId: section, nested: false },
    { nodeId: inner, nested: true }
  ])
  expect(found('frame').map(({ nodeId }) => nodeId)).toEqual([titled, frame])
  expect(cache.getAllComponentSets().map(({ nodeId }) => nodeId)).toEqual([set])
  expect(found('component').map(({ nodeId }) => nodeId)).toEqual([variant])
})

/** A page 100 wide with a section, a button kept inside it and a titled frame far to the right. */
function labelledPage() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const box = { width: 40, height: 40 }
  const section = graph.createNode('SECTION', pageId, { x: 10, y: 20, width: 80, height: 80 })
  const button = graph.createNode('COMPONENT', section.id, { x: 5, y: 7, ...box })
  const frame = graph.createNode('FRAME', pageId, { x: 500, y: 60, ...box })
  const cache = new LabelCache()
  const read = (page: string | null = pageId) => cache.update(graph, page)
  read()
  /** Every labelled layer in view, with its corner on the page. */
  const seen = (x: number, y: number, w: number, h: number) => {
    const view = { x, y, w, h }
    return [
      ...cache.getSections(graph, view),
      ...cache.getComponents(graph, view),
      ...cache.getFrames(graph, view)
    ].map(({ node, absX, absY }) => [node.id, absX, absY])
  }
  return { graph, pageId, section, button, frame, cache, read, seen }
}

test('a label tells where its layer is on the page, for the layers in view', () => {
  const { section, button, frame, seen, cache, graph } = labelledPage()
  const labels = [
    [section.id, 10, 20],
    [button.id, 15, 27],
    [frame.id, 500, 60]
  ]
  expect(seen(0, 0, 600, 200)).toEqual(labels)
  expect(seen(0, 0, 100, 200)).toEqual(labels.slice(0, 2))
  expect(seen(200, 0, 400, 200)).toEqual(labels.slice(2))
  expect(seen(0, 300, 600, 200)).toEqual([])

  const view = { x: 0, y: 0, w: 100, h: 200 }
  expect(cache.getSections(graph, view)[0].nested).toBe(false)
  expect(cache.getComponents(graph, view)[0].inside).toBe(false)
  expect(cache.layers('frame', graph, view)).toEqual([])
})

test('a layer that only touches the view is in it', () => {
  const { section, seen } = labelledPage()
  const first = (...view: Parameters<typeof seen>) => seen(...view)[0]?.[0] === section.id
  // The section covers 10 to 90 across and 20 to 100 down.
  expect(first(0, 20, 10, 5)).toBe(true)
  expect(first(0, 20, 9, 5)).toBe(false)
  expect(first(90, 20, 5, 5)).toBe(true)
  expect(first(91, 20, 5, 5)).toBe(false)
  expect(first(20, 0, 5, 20)).toBe(true)
  expect(first(20, 0, 5, 19)).toBe(false)
  expect(first(20, 100, 5, 5)).toBe(true)
  expect(first(20, 101, 5, 5)).toBe(false)
})

test('a component inside a component is not named', () => {
  const { graph, button, cache, read } = labelledPage()
  graph.createNode('COMPONENT', button.id)
  read()
  expect(cache.layers('component', graph).map(({ nodeId }) => nodeId)).toEqual([button.id])
})

test('labels follow the page: layers added, moved, hidden, retyped or gone', () => {
  const { graph, pageId, section, button, frame, read, seen } = labelledPage()
  const ids = () => {
    read()
    return seen(-1e4, -1e4, 2e4, 2e4).map(([id]) => id)
  }
  const added = graph.createNode('SECTION', pageId, { x: 200 })
  expect(ids()).toEqual([section.id, added.id, button.id, frame.id])

  graph.updateNode(added.id, { x: 300 })
  expect(seen(290, 0, 20, 20)).toEqual([[added.id, 300, 0]])

  graph.updateNode(frame.id, { type: 'COMPONENT' })
  expect(ids()).toEqual([section.id, added.id, button.id, frame.id])
  // A hidden section takes the button inside it away.
  graph.updateNode(section.id, { visible: false })
  expect(ids()).toEqual([added.id, frame.id])
  graph.deleteNode(added.id)
  expect(ids()).toEqual([frame.id])
})

test('each page has its own labels, and without a page they come from all of them', () => {
  const { graph, section, button, frame, read, seen } = labelledPage()
  const other = graph.addPage('Second')
  const title = graph.createNode('SECTION', other.id, { x: 50 })
  const ids = () => seen(-1e4, -1e4, 2e4, 2e4).map(([id]) => id)
  read(other.id)
  expect(ids()).toEqual([title.id])
  read(null)
  expect(ids()).toEqual([section.id, title.id, button.id, frame.id])
  read(graph.addPage('Empty').id)
  expect(ids()).toEqual([])
})

test('labels last read stay once disposed, and go once invalidated', () => {
  const { graph, pageId, cache, seen } = labelledPage()
  cache.dispose()
  graph.createNode('SECTION', pageId)
  expect(seen(-1e4, -1e4, 2e4, 2e4)).toHaveLength(3)
  cache.invalidate()
  expect(seen(-1e4, -1e4, 2e4, 2e4)).toEqual([])
})

test('a label follows its layer, what holds it and a turn being previewed', () => {
  const { graph, section, button, frame, seen } = labelledPage()
  const all = () => seen(-1e4, -1e4, 2e4, 2e4)
  expect(all()[1]).toEqual([button.id, 15, 27])

  graph.updateNode(section.id, { x: 110 })
  expect(all()[1]).toEqual([button.id, 115, 27])
  graph.updateNodePreview(frame.id, { x: 700 })
  expect(all()[2]).toEqual([frame.id, 700, 60])
  expect(seen(500, 0, 100, 200)).toEqual([])

  graph.reparentNode(button.id, frame.id)
  graph.updateNode(frame.id, { y: 160 })
  const { x, y } = graph.getAbsolutePosition(button.id)
  expect(all()).toContainEqual([button.id, x, y])
})
