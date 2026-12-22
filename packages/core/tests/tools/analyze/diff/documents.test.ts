import { expect, test } from 'bun:test'

import { diffDocuments } from '@kalka/core/tools'

import { menuDocument } from './helpers'

test('pairs layers by name path between documents that share no ID', () => {
  const [before, after] = [menuDocument(), menuDocument()]
  expect(diffDocuments(before.graph, after.graph)).toEqual({
    pages: [{ name: 'Page 1', status: 'unchanged', diff: null }],
    diff: null,
    changed: false
  })

  after.graph.updateNode(after.logo.id, { height: 40 })
  after.graph.createNode('ELLIPSE', after.page.id, { name: 'Halo' })
  const { pages, diff, changed } = diffDocuments(before.graph, after.graph)
  expect(changed).toBe(true)
  expect(pages).toEqual([{ name: 'Page 1', status: 'changed', diff }])
  expect(diff).toStartWith(`@@ /Page 1/Menu/Logo #${before.logo.id}\n-h={20}\n+h={40}\n`)
  expect(diff).toContain(`@@ /Page 1/Halo added to #${before.page.id} at 1\n`)
  // The logo is two levels below its page.
  expect(diffDocuments(before.graph, after.graph, { depth: 1 }).diff).not.toContain('Logo')
})

test('gives a page only one document has a status and no patch', () => {
  const [before, after] = [menuDocument(), menuDocument()]
  before.graph.addPage('Dropped')
  const fresh = after.graph.addPage('Fresh')
  after.graph.createNode('FRAME', fresh.id, { name: 'Menu' })

  const { pages, diff, changed } = diffDocuments(before.graph, after.graph)
  expect(pages.map(({ name, status }) => [name, status])).toEqual([
    ['Page 1', 'unchanged'],
    ['Dropped', 'removed'],
    ['Fresh', 'added']
  ])
  expect({ diff, changed }).toEqual({ diff: null, changed: true })
  const only = diffDocuments(before.graph, after.graph, { page: 'Fresh' })
  expect(only.pages.map(({ name }) => name)).toEqual(['Fresh'])
})
