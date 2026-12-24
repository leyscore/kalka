import { expect, test } from 'bun:test'

import { box, frame, stage } from '../helpers/stage'

test('counts all the layers in one, at any depth, and not itself', () => {
  const s = stage(frame('Frame', {}, box('A'), frame('Inner', {}, box('B'))), box('C'))
  const second = s.graph.addPage('Page 2')
  s.draw(second.id, box('D'))

  const count = (id: string) => s.graph.countDescendants(id)
  expect(count(s.page)).toBe(5)
  expect(count(s.id('Frame'))).toBe(3)
  expect(count(s.id('A'))).toBe(0)
  expect(count(second.id)).toBe(1)
  // The two pages count, and the document is the one asked for.
  expect(count(s.graph.rootId)).toBe(8)
  expect(s.graph.nodeCount).toBe(9)
})

test('counts none in an empty page or a missing layer', () => {
  const { graph, page } = stage()
  expect(graph.countDescendants(page)).toBe(0)
  expect(graph.countDescendants('missing')).toBe(0)
})

test('counts 200,000 layers side by side, more than a call takes arguments', () => {
  const s = stage(frame('Wide', {}, box('One of many')))
  const { graph } = s
  const wide = s.id('Wide')
  // One plain copy to spread: spreading a layer locked for tests reads every field's accessor.
  const one = { ...s.layer('One of many') }
  const childIds = Array.from({ length: 200_000 }, (_, index) => `wide:${index}`)
  for (const id of childIds) graph.setNodeRaw({ ...one, id })
  graph.setNodeFieldsRaw(wide, { childIds })
  expect(graph.countDescendants(wide)).toBe(childIds.length)
}, 20_000)
